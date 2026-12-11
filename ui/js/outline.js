// Editor del outline: dibuja el documento, maneja edición, teclado, zoom, selección y arrastre.
import { api } from './api.js';
import { icons } from './icons.js';
import { render, mdHeading, plain, extractTags, esc, fileKind, tagSymClass, todoPrefix } from './markup.js';
import { watchMermaid } from './mermaid.js';
import { watchAnnotations } from './annoverlay.js';
import { h, place, showMenu, closeMenus, toast, lightbox, modal, promptDialog } from './ui.js';
import { openDatePicker, closeDatePicker, isDatePickerOpen } from './datepicker.js';
import { uid } from './store.js';
import { openPdf } from './pdf.js';
import { openMap } from './map.js';
import { openEpub, isEpub } from './epub.js';
import { showHistory, toggleTemplate, isTemplate, templateItems, insertTemplate } from './features.js';
import { t as tr, locale } from './i18n.js';
import { openChronology, setBookDate } from './chrono.js';
import { shownKey } from './keys.js';
import { allRelations } from './relations.js';
import { copyMirror, pasteMirror, canPasteMirror, showMirrorPlaces, unlinkMirror } from './mirror.js';
import { ex, isLocked, blocked, toggleLock, toggleSpoiler, makeGroup, ungroup, expandGroups, groupMembers, groupOf, groupMenu, drawGroups, docLocked, setDocLock, protectItem, openItem, closeItem, removeItemPassword } from './protect.js';

const isMac = navigator.platform.includes('Mac');
const mod = (e) => (isMac ? e.metaKey : e.ctrlKey);
// documentos grandes: ítems que se dibujan de una (el resto, en tandas)
const FIRST_BATCH = 600;

// ---------------- Texto y cursor en contenteditable ----------------

/** Si el texto es un único bloque ```lenguaje (cerrado o no), devuelve { lang, code }. */
function exClass(n) {
  const e = ex(n);
  return (e.sp ? ' is-spoiler' : '') + (e.lock ? ' is-locked' : '') + (e.sec ? ' is-sealed' : '') + (e.g ? ' is-grouped' : '');
}

function parseFence(text) {
  const m = /^```([^\n`]*)\n([\s\S]*?)\n?```$/.exec(text) || /^```([^\n`]*)\n((?:(?!```)[\s\S])*)$/.exec(text);
  return m ? { lang: m[1].trim(), code: m[2] } : null;
}
const fenceText = (lang, code) => '```' + lang + '\n' + code + '\n```';

function getText(el) {
  let out = '';
  const walk = (node, isFirst) => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) out += c.data;
      // el último <br> del editor es solo de relleno (no dibuja una línea propia)
      else if (c.nodeName === 'BR') { if (c !== el.lastChild) out += '\n'; }
      else {
        if ((c.nodeName === 'DIV' || c.nodeName === 'P') && out.length && !out.endsWith('\n')) out += '\n';
        walk(c);
      }
    }
  };
  walk(el, true);
  return out;
}

function offsetOf(el, node, offset) {
  let count = 0;
  let found = null;
  const walk = (n) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (found !== null) return;
      if (c === node) { found = count + (c.nodeType === 3 ? offset : 0); return; }
      if (c.nodeType === 3) count += c.data.length;
      else if (c.nodeName === 'BR') count += 1;
      else walk(c);
    }
  };
  if (node === el) {
    // offset = índice de hijo
    let i = 0;
    for (let c = el.firstChild; c && i < offset; c = c.nextSibling, i++) count += c.nodeType === 3 ? c.data.length : (c.nodeName === 'BR' ? 1 : (c.textContent || '').length);
    return count;
  }
  walk(el);
  return found ?? count;
}

function getCaret(el) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !el.contains(sel.anchorNode)) return { start: 0, end: 0, collapsed: true };
  const a = offsetOf(el, sel.anchorNode, sel.anchorOffset);
  const f = offsetOf(el, sel.focusNode, sel.focusOffset);
  return { start: Math.min(a, f), end: Math.max(a, f), collapsed: a === f };
}

function setCaret(el, start, end = start) {
  const len = getText(el).length;
  start = Math.max(0, Math.min(start, len));
  end = Math.max(0, Math.min(end, len));
  const find = (target) => {
    let count = 0;
    let res = null;
    const walk = (n) => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (res) return;
        if (c.nodeType === 3) {
          if (count + c.data.length >= target) { res = [c, target - count]; return; }
          count += c.data.length;
        } else if (c.nodeName === 'BR') {
          if (count + 1 > target) { res = [n, Array.prototype.indexOf.call(n.childNodes, c)]; return; }
          count += 1;
        } else walk(c);
      }
    };
    walk(el);
    return res || [el, el.childNodes.length];
  };
  const [sn, so] = find(start);
  const [en, eo] = find(end);
  const r = document.createRange();
  r.setStart(sn, so);
  r.setEnd(en, eo);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

function caretRect() {
  const sel = window.getSelection();
  if (!sel.rangeCount) return null;
  const r = sel.getRangeAt(0).cloneRange();
  r.collapse(true);
  let rect = r.getClientRects()[0];
  if (!rect) {
    // cursor en línea vacía: insertar un marcador temporal
    const span = document.createElement('span');
    span.textContent = '​';
    r.insertNode(span);
    rect = span.getBoundingClientRect();
    const parent = span.parentNode;
    span.remove();
    parent && parent.normalize && parent.normalize();
  }
  return rect;
}

function caretFromPoint(x, y) {
  if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
  }
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  return null;
}

function lineHeightOf(el) {
  const lh = parseFloat(getComputedStyle(el).lineHeight);
  return isNaN(lh) ? 20 : lh;
}

function isOnFirstLine(el) {
  const r = caretRect();
  if (!r) return true;
  const er = el.getBoundingClientRect();
  return r.top - er.top < lineHeightOf(el) * 0.8;
}

function isOnLastLine(el) {
  const r = caretRect();
  if (!r) return true;
  const er = el.getBoundingClientRect();
  return er.bottom - r.bottom < lineHeightOf(el) * 0.8;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1]);
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
}

/** Convierte texto con sangría/viñetas en árbol de ítems. */
export function parseIndentedText(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim() !== '');
  // Si el texto usa viñetas (- * 1.), las líneas indentadas sin viñeta son notas del ítem anterior
  // (así se exporta). Si no hay viñetas, la indentación marca la jerarquía.
  const bulleted = lines.some(l => /^\s*([-*+•]|\d+[.)])\s+/.test(l));
  const flat = [];
  for (const raw of lines) {
    const ex = raw.replace(/\t/g, '    ');
    const indent = ex.length - ex.trimStart().length;
    let t = ex.trimStart();
    let isItem = false;
    const m = /^([-*+•]|\d+[.)])\s+/.exec(t);
    if (m) { t = t.slice(m[0].length); isItem = true; }
    if (bulleted && !isItem && flat.length && indent > flat[flat.length - 1].indent) {
      const last = flat[flat.length - 1].item;
      last.note = last.note ? last.note + '\n' + t : t;
      continue;
    }
    const item = { content: t, note: '', checked: false, checkbox: false, color: 0, heading: 0, collapsed: false, numbered: false, children: [] };
    const cb = /^\[( |x|X)\]\s+/.exec(t);
    if (cb) { item.content = t.slice(cb[0].length); item.checkbox = true; item.checked = cb[1] !== ' '; }
    flat.push({ indent, item });
  }
  const roots = [];
  const stack = [];
  for (const f of flat) {
    while (stack.length && stack[stack.length - 1].indent >= f.indent) stack.pop();
    if (stack.length) stack[stack.length - 1].item.children.push(f.item);
    else roots.push(f.item);
    stack.push(f);
  }
  return roots;
}

function treeToText(store, ids, depth = 0) {
  let out = '';
  for (const id of ids) {
    const n = store.get(id);
    const box = n.checkbox ? (n.checked ? '[x] ' : '[ ] ') : '';
    out += '    '.repeat(depth) + '- ' + box + n.content.replace(/\n/g, '\n' + '    '.repeat(depth) + '  ') + '\n';
    if (n.note) out += n.note.split('\n').map(l => '    '.repeat(depth) + '  ' + l).join('\n') + '\n';
    out += treeToText(store, store.children(id), depth + 1);
  }
  return out;
}

let internalClipboard = null; // { text, trees }

// =====================================================================

export class Outline {
  constructor(app) {
    this.app = app;
    this.container = document.querySelector('.DocumentContainer');
    this.docEl = document.querySelector('.Document');
    this.breadcrumbEl = document.querySelector('.DocumentBreadcrumb');
    this.toolsEl = document.querySelector('.DocumentTools');
    this.searchBar = document.querySelector('.DocumentSearchBar');
    this.searchInput = this.searchBar.querySelector('.DocumentSearchBar-input');
    // Espacio extra al final solo si el documento ya no entra en la ventana (así no hay scroll sin motivo)
    const fitBottom = () => {
      const root = this.docEl.querySelector('.Document-rootNode');
      if (!root) return;
      root.style.paddingBottom = '0px';
      const need = this.container.scrollHeight > this.container.clientHeight + 1;
      root.style.paddingBottom = need ? '40vh' : '0px';
    };
    new ResizeObserver(() => { fitBottom(); this.scheduleThread(); }).observe(this.docEl);
    this.initFormatBar();
    watchMermaid(this.docEl);
    watchAnnotations(this.docEl, this.app);
    new MutationObserver((recs) => { if (recs.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && !n.classList.contains('Backlinks') && !n.classList.contains('GroupLayer') && !n.classList.contains('GroupBracket')))) this.backlinksSoon(); })
      .observe(this.docEl, { childList: true, subtree: true });
    window.addEventListener('resize', fitBottom);
    this.store = null;
    this.zoomId = null;
    this.editing = null;      // { id, field, el, self }
    this.selection = [];      // ids seleccionados (modo selección)
    this.selAnchor = null;
    this.selFocus = null;
    this.filter = '';
    this.nodeEls = new Map(); // id -> .Node element
    this.ac = null;           // autocompletado activo
    this.history = [];        // navegación de zoom (para volver)
    this.bindEvents();
    this.buildTools();
  }

  get rootId() { return this.zoomId || (this.store && this.store.id); }

  // ---------------- Carga ----------------

  setStore(store, zoomId = null) {
    this.exitEdit();
    this.clearSelection();
    this.store = store;
    this.zoomId = zoomId && store.get(zoomId) ? zoomId : null;
    this.filter = '';
    this.searchInput.value = '';
    this.searchBar.classList.add('u-hidden');
    this.history = [];
    this.renderAll();
    this.container.scrollTop = 0;
  }

  // ---------------- Dibujo ----------------

  buildTools() {
    const search = h('div', { class: 'DocumentTools-icon', html: icons.search, title: tr('Buscar en el documento (Ctrl+F)') });
    search.addEventListener('click', () => this.openSearch());
    this.toolsEl.append(search);
  }

  /** Menú de la palabra TODO / IDEA / PENDIENTE: darla por resuelta o pasarla a tarea con checkbox. */
  todoMenu(id, rect) {
    const s = this.store, n = s.get(id);
    if (!n) return;
    const strip = () => {
      const [h, body] = mdHeading(n.content || '');
      const t = todoPrefix(body);
      return t ? (n.content || '').slice(0, (n.content || '').length - body.length) + t.rest : n.content;
    };
    showMenu([
      { label: tr('Listo (quitar la palabra)'), icon: 'check', action: () => this.op(() => s.update(id, { content: strip() })) },
      { label: tr('Convertir en tarea'), icon: 'checkbox', action: () => this.op(() => s.update(id, { content: strip(), checkbox: true, checked: false })) },
    ], rect);
  }

  imageCtx() { return { imageUrl: (id) => api.imageUrl(id) }; }
  /** Para el texto del ítem: además reconoce TODO / IDEA / PENDIENTE al principio. */
  contentCtx() { return { ...this.imageCtx(), todo: true }; }

  renderAll({ keepScroll = true } = {}) {
    if (!this.store) return;
    const st = this.container.scrollTop;
    const ed = this.editing ? { id: this.editing.id, field: this.editing.field, caret: getCaret(this.editing.el) } : null;
    // el modelo ya tiene el texto (onInput / op lo sincronizan): no volver a copiarlo desde el DOM,
    // porque una operación pudo haberlo cambiado (por ejemplo Enter en el medio del texto)
    if (this.editing) this.exitEdit({ silent: true, save: false });
    this.nodeEls.clear();
    this.docEl.innerHTML = '';
    this.docEl.classList.toggle('hide-checked', !this.app.settings.showChecked);
    this.renderBreadcrumb();

    const root = h('div', { class: 'Document-rootNode' });
    root.append(this.buildTitle());
    const kids = h('div', { class: 'Node-children Document-children', role: 'tree', 'aria-label': tr('Ítems del documento'), style: { marginLeft: '0', paddingLeft: '0', borderLeft: '0' } });
    const visible = this.filter ? this.filterSet() : null;
    this.visibleSet = visible;
    this.docEl.classList.toggle('is-filtering', !!visible);
    // Documentos grandes: se dibuja ya lo que entra en pantalla (y un poco más) y el resto en
    // tandas cuando el navegador está libre. Cualquier cosa que necesite un ítem que falta
    // termina el dibujo antes (elOf / selfOf / renderChanges), así nada cambia para el usuario.
    this.pending = null;
    this.built = 0;
    const top = this.store.children(this.rootId).filter(id => !visible || visible.has(id));
    let i = 0;
    const want = keepScroll ? st + (this.container.clientHeight || 900) * 2 : 0;
    root.append(kids);
    this.docEl.append(root);
    for (; i < top.length; i++) {
      kids.append(this.buildNode(top[i]));
      if (this.built >= FIRST_BATCH && (i % 20 === 19) && (!want || this.docEl.scrollHeight > want)) { i++; break; }
    }
    if (i < top.length) {
      this.pending = { ids: top.slice(i), box: kids, token: (this.renderToken = (this.renderToken || 0) + 1), st: keepScroll ? st : null };
      this.fillSoon();
    }
    if (!this.store.children(this.rootId).length) {
      const add = h('div', { class: 'Document-addButton', text: '+', title: tr('Agregar ítem') });
      add.addEventListener('click', () => this.addFirstChild());
      root.append(add);
    }
    this.scheduleThread();
    if (keepScroll) this.container.scrollTop = st;
    if (ed) this.edit(ed.id, ed.field, ed.caret.start, ed.caret.end);
    this.applySelectionClasses();
    this.app.updateStats();
    this.app.updateTitle();
  }

  renderBreadcrumb() {
    const bc = this.breadcrumbEl;
    bc.innerHTML = '';
    if (!this.zoomId) return;
    const doc = this.store.doc;
    const mk = (label, id) => {
      const a = h('a', { text: label });
      a.addEventListener('click', () => this.zoom(id));
      return a;
    };
    bc.append(mk(doc.title || tr('Sin título'), null));
    for (const a of this.store.ancestors(this.zoomId)) {
      bc.append(h('span', { class: 'sep', text: '›' }));
      const t = plain(this.store.get(a).content).trim() || '…';
      bc.append(mk(t.length > 40 ? t.slice(0, 40) + '…' : t, a));
    }
    // Si no entra, se esconden los del medio detrás de "…" (quedan el documento y los padres más cercanos)
    const links = [...bc.querySelectorAll('a')];
    if (bc.scrollWidth > bc.clientWidth + 1 && links.length > 2) {
      const ids = [null, ...this.store.ancestors(this.zoomId)];
      const more = h('a', { text: '…', title: tr('Niveles ocultos') });
      links[1].before(more, h('span', { class: 'sep', text: '›' }));
      let i = 1;
      while (bc.scrollWidth > bc.clientWidth + 1 && i < links.length - 1) {
        const sep = links[i].nextSibling;
        links[i].remove(); if (sep && sep.classList && sep.classList.contains('sep')) sep.remove();
        more.onclick = ((id) => () => this.zoom(id))(ids[i]);
        i++;
      }
      if (i === 1) { more.nextSibling.remove(); more.remove(); }
    }
  }

  buildTitle() {
    const id = this.rootId;
    const isDoc = id === this.store.id;
    const n = isDoc ? null : this.store.get(id);
    const self = h('div', { class: 'Node-self Document-titleSelf', 'data-id': id });
    const cc = h('div', { class: 'Node-contentContainer Document-title', style: { marginLeft: '0' } });
    const content = h('div', { class: 'Node-content' });
    const rendered = h('div', { class: 'Node-renderedContent' });
    const raw = isDoc ? this.store.doc.title : n.content;
    if (isDoc) rendered.textContent = raw;
    else rendered.innerHTML = render(mdHeading(raw)[1], this.contentCtx());
    if (!raw) rendered.innerHTML = `<span style="color:var(--faint)">${isDoc ? tr('Sin título') : ''}</span>`;
    cc.append(content, rendered);
    self.append(cc);
    if (!isDoc) {
      const noteC = h('div', { class: 'Node-noteContainer Document-titleNote' + (n.note ? '' : ' is-empty') },
        h('div', { class: 'Node-note' }),
        h('div', { class: 'Node-renderedNote', html: render(n.note, this.imageCtx()) }));
      self.append(noteC);
      if (n.checked) cc.style.textDecoration = 'line-through';
    }
    const wrap = h('div', { class: 'Node is-title', 'data-id': id });
    wrap.append(self);
    this.nodeEls.set(id, wrap);
    return wrap;
  }

  numberFor(id) {
    const p = this.store.parentOf(id);
    const pn = this.store.get(p);
    if (!pn || !pn.numbered) return null;
    return this.store.children(p).indexOf(id) + 1;
  }

  buildNode(id) {
    const s = this.store;
    const n = s.get(id);
    const kids = s.children(id);
    const filtering = !!this.visibleSet;
    const collapsed = n.collapsed && !filtering;
    const [mdLevel, text] = mdHeading(n.content);
    const level = n.heading || mdLevel;

    const outer = h('div', { class: 'Node' + (kids.length ? ' has-children' : '') + (collapsed && kids.length ? ' is-collapsed' : '') + (n.checked ? ' is-checked' : ''), 'data-id': id,
      role: 'treeitem', 'aria-expanded': kids.length ? String(!collapsed) : null, 'aria-checked': n.checkbox ? String(!!n.checked) : null });
    const self = h('div', { class: 'Node-self' + (level ? ` is-heading${level}` : '') + (isTemplate(this.app, id) ? ' is-template' : '') + (this.app.isBookmarked(id) ? ' is-bookmarked' : '') + (n.mirror ? ' is-mirror' : '') + (n.extra ? exClass(n) : '') });

    // botones y casilla: copias de un molde (más rápido que armar el SVG en cada ítem)
    const proto = this.proto || (this.proto = {
      controls: h('div', { class: 'Node-controls' },
        h('span', { class: 'Node-controlButton', 'data-action': 'menu', html: icons.menu, title: tr('Opciones'), 'aria-label': tr('Opciones (Shift+F10)'), role: 'button' }),
        h('span', { class: 'Node-controlButton', 'data-action': 'zoom', html: icons.zoomIn, title: tr('Zoom'), 'aria-label': tr('Zoom'), role: 'button' })),
      check: h('div', { class: 'Node-checkbox' }, h('span', { 'data-action': 'check', html: icons.check })),
    });
    const num = this.numberFor(id);
    // el título con las fechas se arma al pasar el mouse (bulletTitle)
    const bullet = h('a', { class: 'Node-bullet' + (num ? ' is-numbered' : ''), 'data-action': 'bullet', 'aria-hidden': 'true' });
    if (num) bullet.append(h('span', { text: num + '.' }));
    self.append(proto.controls.cloneNode(true), bullet);
    if (n.checkbox) self.append(proto.check.cloneNode(true));

    const cc = h('div', { class: 'Node-contentContainer' + (n.color ? ` has-color mod-color-label-${n.color}` : '') });
    const content = h('div', { class: 'Node-content' });
    const rendered = h('div', { class: 'Node-renderedContent' });
    const e = n.extra ? ex(n) : null;
    if (e && e.sec) rendered.innerHTML = `<span class="node-sealed" data-action="unseal">${icons.key}<span>${esc(tr('Protegido con contraseña · clic para abrir'))}</span></span>`;
    else rendered.innerHTML = (render(text, this.contentCtx()) || '') + (e && e.open ? `<span class="node-sealOpen" data-action="seal" title="${esc(tr('Volver a proteger con la contraseña'))}">${icons.unlock}<span>${esc(tr('Cerrar'))}</span></span>` : '') + (e && e.lock ? `<span class="node-lockIcon" title="${esc(tr('Bloqueado'))}">${icons.lock}</span>` : '');
    if (this.filter) this.markHits(rendered);
    const noteC = h('div', { class: 'Node-noteContainer' + (n.note ? '' : ' is-empty') },
      h('div', { class: 'Node-note' }),
      h('div', { class: 'Node-renderedNote', html: e && e.sec ? '' : render(n.note, this.imageCtx()) }));
    cc.append(content, rendered, noteC);
    self.append(cc);
    outer.append(self);

    const childrenEl = h('div', { class: 'Node-children', role: 'group' });
    if (kids.length && !collapsed) {
      for (const k of kids) {
        if (filtering && !this.visibleSet.has(k)) continue;
        childrenEl.append(this.buildNode(k));
      }
    }
    outer.append(childrenEl);
    this.nodeEls.set(id, outer);
    this.built++;
    return outer;
  }

  /** Título del bullet (fechas de creación y edición), al pasar el mouse. */
  bulletTitle(bullet) {
    const nodeEl = bullet.closest('.Node');
    const n = nodeEl && this.store && this.store.get(nodeEl.dataset.id);
    if (!n) return;
    const f = this.dateFmt || (this.dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }));
    const fmt = (t) => t ? f.format(new Date(t)) : '?';
    bullet.title = (n.mirror ? tr('Espejo') + ' · ' : '') + tr("Creado: {0} · Editado: {1}", fmt(n.created), fmt(n.modified));
  }

  /** Dibuja en tandas los ítems que faltan (documentos grandes). */
  fillSoon() {
    const p = this.pending;
    if (!p) return;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 12 }), 16));
    idle((dl) => {
      if (this.pending !== p) return;
      const t0 = performance.now();
      while (p.ids.length && (performance.now() - t0 < 14 || (dl && dl.timeRemaining && dl.timeRemaining() > 2))) this.fillOne(p);
      if (!p.ids.length) this.finishFill(p); else this.fillSoon();
    });
  }

  fillOne(p) {
    const id = p.ids.shift();
    if (this.store.get(id) && !this.nodeEls.has(id) && this.store.parentOf(id) === this.rootId) p.box.append(this.buildNode(id));
  }

  finishFill(p) {
    if (this.pending !== p) return;
    this.pending = null;
    if (p.st != null && this.container.scrollTop < p.st) this.container.scrollTop = p.st;
    this.applySelectionClasses();
  }

  /** Termina ya el dibujo en tandas (cuando algo necesita un ítem que todavía no está). */
  completeRender() {
    const p = this.pending;
    if (!p) return;
    while (p.ids.length) this.fillOne(p);
    this.finishFill(p);
  }

  /** Elemento de un ítem (termina el dibujo en tandas si todavía no está). */
  elOf(id) {
    let el = this.nodeEls.get(id);
    if (!el && this.pending) { this.completeRender(); el = this.nodeEls.get(id); }
    return el;
  }

  /** Vuelve a dibujar un ítem (y su subárbol) en el lugar. */
  rerenderNode(id) {
    const old = this.elOf(id);
    if (!old || old.classList.contains('is-title')) return this.renderAll();
    const ed = this.editing && (this.editing.id === id || old.contains(this.editing.el)) ? { id: this.editing.id, field: this.editing.field, caret: getCaret(this.editing.el) } : null;
    if (ed) this.exitEdit({ silent: true });
    // limpiar referencias del subárbol viejo
    old.querySelectorAll('.Node').forEach(el => this.nodeEls.delete(el.dataset.id));
    const fresh = this.buildNode(id);
    old.replaceWith(fresh);
    if (ed) this.edit(ed.id, ed.field, ed.caret.start, ed.caret.end);
    this.applySelectionClasses();
    this.scheduleThread();
    this.app.updateStatsSoon();
  }

  // ---------------- Valores ----------------

  value(id, field) {
    if (id === this.store.id) return field === 'content' ? this.store.doc.title : '';
    const n = this.store.get(id);
    return n ? n[field] : '';
  }

  setValue(id, field, v) {
    if (id === this.store.id) {
      if (field !== 'content') return;
      v = v.replace(/\n/g, ' ');
      this.store.doc.title = v;
      this.app.renameDoc(this.store.doc, v, { fromTitle: true });
      return;
    }
    this.store.update(id, { [field]: v });
  }

  // ---------------- Edición ----------------

  selfOf(id) {
    const el = this.elOf(id);
    return el ? el.querySelector(':scope > .Node-self') : null;
  }

  /** Entra en modo edición en un ítem. caret: número, 'end', o {x,y} (punto en pantalla). */
  edit(id, field = 'content', caret = 'end', caretEnd) {
    const self = this.selfOf(id);
    if (!self) return false;
    if (this.store && (id === this.store.id ? docLocked(this.app, this.store.doc) : isLocked(this, id))) {
      // bloqueado: se puede leer y seleccionar, pero no escribir
      if (this.editing && this.editing.id !== id) this.exitEdit();
      if (!this.editing) { blocked(this, [id]); this.setSelection(id, id); }
      return false;
    }
    if (this.editing && this.editing.id === id && this.editing.field === field) {
      this.placeCaret(caret, caretEnd);
      return true;
    }
    this.exitEdit();
    this.clearSelection();
    if (id === this.store.id && field === 'note') field = 'content';
    const el = self.querySelector(field === 'note' ? '.Node-note' : '.Node-content');
    self.classList.add(field === 'note' ? 'is-editingNote' : 'is-editing');
    let value = this.value(id, field);
    // Un ítem que es solo un bloque ```lenguaje se edita como editor de código (sin las ```).
    const fence = field === 'content' && id !== this.rootId ? parseFence(value) : null;
    if (fence) {
      value = fence.code;
      self.classList.add('is-codeEditing');
      const cc = self.querySelector('.Node-contentContainer');
      cc.dataset.lang = fence.lang || tr('código');
      const chip = h('button', { class: 'CodeLang', type: 'button', title: tr('Cambiar el lenguaje del bloque'), text: (fence.lang || tr('Texto plano')) + ' ▾' });
      chip.addEventListener('mousedown', (e) => e.preventDefault());
      chip.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        this.openCodeLangMenu(chip, this.editing && this.editing.code ? this.editing.code.lang : '', (l) => {
          const ed = this.editing;
          if (!ed || !ed.code) return;
          ed.code.lang = l;
          chip.textContent = (l || tr('Texto plano')) + ' ▾';
          cc.dataset.lang = l || tr('código');
          this.onInput();
          ed.el.focus({ preventScroll: true });
        });
      });
      cc.append(chip);
      if (typeof caret === 'number') { caret = Math.min(caret, value.length); if (caretEnd != null) caretEnd = Math.min(caretEnd, value.length); }
    }
    this.setEditorText(el, value);
    el.contentEditable = 'plaintext-only';
    if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.spellcheck = this.app.settings.spellcheck !== false;
    this.editing = { id, field, el, self, code: fence ? { lang: fence.lang } : null };
    // historial: cómo estaba el ítem al empezar a editarlo (se conserva si la vista se redibuja)
    this.editStart ||= new Map();
    if (!this.editStart.has(id) && this.store.get(id)) { const n = this.store.get(id); this.editStart.set(id, { content: n.content, note: n.note }); }
    if (this.app.settings.paneOpen && this.app.settings.pane === 'index') this.app.renderIndexSoon();
    el.focus({ preventScroll: true });
    this.placeCaret(caret, caretEnd);
    // WebView2 solo revisa la ortografía de lo que se escribe: al volver a un ítem, apagar y prender
    // el corrector hace que revise todo el texto y vuelva a subrayar los errores
    if (el.spellcheck) { el.spellcheck = false; requestAnimationFrame(() => { if (this.editing && this.editing.el === el) el.spellcheck = true; }); }
    this.scrollIntoView(el);
    this.app.updateStatsSoon();
    this.scheduleThread();
    return true;
  }

  // ---------------- Hilo de bullets ----------------

  /** Ítem activo para el hilo: el que se edita o el único seleccionado. */
  threadTarget() {
    if (this.app.settings.threading === false || !this.store) return null;
    if (this.editing) return this.editing.id !== this.rootId && this.editing.id !== this.store.id ? this.editing.id : null;
    return this.selection && this.selection.length === 1 ? this.selection[0] : null;
  }

  scheduleThread() {
    if (this.threadRaf) return;
    this.threadRaf = requestAnimationFrame(() => { this.threadRaf = null; this.drawThread(); drawGroups(this); });
  }

  drawGroupsSoon() { this.scheduleThread(); }

  /** Muestra u oculta de una vez todos los spoilers del documento. */
  toggleSpoilersShown() {
    const on = !this.docEl.classList.contains('is-spoilersShown');
    this.docEl.classList.toggle('is-spoilersShown', on);
    toast(on ? tr('Spoilers visibles en este documento') : tr('Spoilers ocultos'));
  }

  /** Dibuja la línea que baja desde cada ancestro hasta el ítem activo (bullet threading). */
  drawThread() {
    this.docEl.querySelectorAll('.Node-self.is-threaded').forEach(e => e.classList.remove('is-threaded'));
    const id = this.threadTarget();
    const svg = this.threadSvg;
    if (!id || !this.store.get(id) || !this.nodeEls.has(id)) { if (svg) svg.remove(); return; }
    const path = this.store.ancestors(id).filter(a => a !== this.rootId && this.nodeEls.has(a));
    path.push(id);
    const base = this.docEl.getBoundingClientRect();
    const pts = [];
    // Ajustar a píxeles físicos (sirve con zoom o escala de Windows de 125%, 150%...)
    const dpr = window.devicePixelRatio || 1;
    const sw = Math.max(1, Math.round(1.6 * dpr));
    const snap = (v) => (Math.floor(v * dpr) + (sw % 2) / 2) / dpr;
    for (const a of path) {
      const self = this.selfOf(a);
      const b = self && self.querySelector('.Node-bullet');
      if (!b) continue;
      self.classList.add('is-threaded');
      const r = b.getBoundingClientRect();
      // coordenadas enteras: así la línea tiene el mismo grosor en todos lados
      pts.push({ x: snap(r.left + r.width / 2) - base.left, y: snap(r.top + r.height / 2) - base.top });
    }
    if (pts.length < 2) { if (svg) svg.remove(); return; }
    let d = '';
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const R = Math.max(0, Math.min(8, b.x - a.x - 4, b.y - a.y));
      d += `M${a.x} ${a.y} V${b.y - R} Q${a.x} ${b.y} ${a.x + R} ${b.y} H${b.x - 3} `;
    }
    if (!svg) {
      this.threadSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.threadSvg.setAttribute('class', 'ThreadLayer');
      this.threadSvg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
    }
    const el = this.threadSvg;
    el.firstChild.setAttribute('d', d);
    el.firstChild.style.strokeWidth = (sw / dpr) + 'px';
    el.setAttribute('width', this.docEl.scrollWidth);
    el.setAttribute('height', this.docEl.scrollHeight);
    if (el.parentNode !== this.docEl) this.docEl.prepend(el);
  }

  /** Pone texto en el editor; si termina en salto de línea agrega un <br> para que se vea la línea vacía. */
  setEditorText(el, text) {
    el.textContent = text;
    if (text.endsWith('\n')) el.append(document.createElement('br'));
  }

  placeCaret(caret, caretEnd) {
    const el = this.editing.el;
    if (caret && typeof caret === 'object') {
      const p = caretFromPoint(caret.x, caret.y);
      if (p && el.contains(p.node)) setCaret(el, offsetOf(el, p.node, p.offset));
      else setCaret(el, caret.y < el.getBoundingClientRect().top + 5 ? 0 : getText(el).length);
    } else if (caret === 'end' || caret == null) setCaret(el, getText(el).length);
    else setCaret(el, caret, caretEnd ?? caret);
  }

  scrollIntoView(el) {
    const r = el.getBoundingClientRect();
    const cr = this.container.getBoundingClientRect();
    if (r.bottom > cr.bottom - 30) this.container.scrollTop += r.bottom - cr.bottom + 60;
    else if (r.top < cr.top + 10) this.container.scrollTop -= cr.top - r.top + 60;
  }

  /** Texto del ítem que se está editando (en el editor de código se le agregan las ```). */
  editorText(ed = this.editing) {
    const t = getText(ed.el);
    return ed.code ? fenceText(ed.code.lang, t) : t;
  }

  exitEdit({ silent = false, save = true } = {}) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    // el último ítem donde estuvo el cursor (los lectores escriben ahí la cita si quedó vacío)
    if (ed.field === 'content') this.lastEdited = { id: ed.id, doc: this.store.id };
    this.closeAutocomplete();
    this.hideFormatBar();
    if (this.app.pdfPanel) this.app.pdfPanel.refreshSoon();
    if (save) {
      let text = getText(ed.el);
      // un ítem no termina ni empieza con líneas vacías (restos de saltos de línea colados)
      if (ed.code) text = fenceText(ed.code.lang, text.replace(/\n+$/, ''));
      else if (ed.field === 'content') text = text.replace(/^\n+|\n+$/g, '');
      if (text !== this.value(ed.id, ed.field)) this.setValue(ed.id, ed.field, text);
    }
    ed.el.contentEditable = 'false';
    ed.el.removeAttribute('contenteditable');
    ed.self.classList.remove('is-editing', 'is-editingNote', 'is-codeEditing');
    ed.self.querySelectorAll('.CodeLang').forEach(c => c.remove());
    this.closeCodeLangMenu();
    this.scheduleThread();
    if (silent) return;
    this.saveVersion(ed.id);
    this.refreshRendered(ed.id);
    this.store.breakTyping();
  }

  /** Al terminar de editar un ítem, guarda en su historial cómo estaba antes. */
  saveVersion(id) {
    const start = this.editStart && this.editStart.get(id);
    if (!start) return;
    this.editStart.delete(id);
    const n = this.store.get(id);
    if (!n || (n.content === start.content && n.note === start.note)) return;
    api.addVersion(id, this.store.id, start.content, start.note).catch(e => console.warn('historial:', e));
  }

  /**
   * Ctrl+S: guarda en el historial el ítem que estás editando (o el seleccionado) tal como está ahora.
   * Antes guarda cómo estaba al empezar a editarlo, así el historial queda en orden.
   */
  async saveVersionNow() {
    const id = this.editing ? this.editing.id : (this.selection && this.selection.length === 1 ? this.selection[0] : null);
    const n = id && id !== this.store.id && this.store.get(id);
    if (!n) return null;
    const start = this.editStart && this.editStart.get(id);
    if (start && (n.content !== start.content || n.note !== start.note)) {
      await api.addVersion(id, this.store.id, start.content, start.note).catch(() => {});
    }
    if (this.editing && this.editing.id === id) this.editStart.set(id, { content: n.content, note: n.note });
    else if (this.editStart) this.editStart.delete(id);
    return api.addVersion(id, this.store.id, n.content, n.note, true).then(() => true, () => false);
  }

  /** Actualiza solo el contenido dibujado de un ítem (sin reconstruir). */
  refreshRendered(id) {
    const self = this.selfOf(id);
    if (!self) return;
    if (id === this.rootId) {
      const wrap = this.nodeEls.get(id);
      const fresh = this.buildTitle();
      wrap.replaceWith(fresh);
      if (id !== this.store.id) this.renderBreadcrumb();
      return;
    }
    const n = this.store.get(id);
    if (!n) return;
    const [mdLevel, text] = mdHeading(n.content);
    const level = n.heading || mdLevel;
    self.className = 'Node-self' + (level ? ` is-heading${level}` : '') + (self.classList.contains('is-menuOpen') ? ' is-menuOpen' : '');
    const rendered = self.querySelector('.Node-renderedContent');
    rendered.innerHTML = render(text, this.contentCtx());
    if (this.filter) this.markHits(rendered);
    const noteC = self.querySelector('.Node-noteContainer');
    noteC.classList.toggle('is-empty', !n.note);
    noteC.querySelector('.Node-renderedNote').innerHTML = render(n.note, this.imageCtx());
  }

  onInput() {
    const ed = this.editing;
    if (!ed) return;
    // normalizar si el navegador metió <br> o <div>
    if (ed.el.querySelector('div,p,span,b,i') || [...ed.el.querySelectorAll('br')].some(b => b !== ed.el.lastChild)) {
      const c = getCaret(ed.el);
      this.setEditorText(ed.el, getText(ed.el));
      setCaret(ed.el, c.start);
    }
    let text = this.editorText(ed);
    // "[] " o "[ ] " al principio: el ítem pasa a tener checkbox
    if (ed.field === 'content' && !ed.code && ed.id !== this.store.id && /^\[ ?\] /.test(text) && !this.store.get(ed.id).checkbox) {
      const cut = text.indexOf('] ') + 2;
      const c = getCaret(ed.el).start;
      text = text.slice(cut);
      this.setEditorText(ed.el, text);
      setCaret(ed.el, Math.max(0, c - cut));
      this.store.checkpoint('op', null, this.focusInfo());
      this.store.update(ed.id, { content: text, checkbox: true, checked: false });
      this.rerenderNode(ed.id);
      return;
    }
    if (ed.id !== this.store.id) this.store.checkpoint('typing', ed.id, this.focusInfo());
    // guardar el estado previo en el checkpoint ya ocurrió; ahora aplicar
    this.setValue(ed.id, ed.field, text);
    if (ed.field === 'note') ed.self.querySelector('.Node-noteContainer').classList.toggle('is-empty', false);
    this.updateAutocomplete();
    this.scheduleThread();
    this.app.updateStatsSoon();
  }

  focusInfo() {
    if (!this.editing) return null;
    return { id: this.editing.id, field: this.editing.field, caret: getCaret(this.editing.el).start };
  }

  /** Lista ordenada de ítems visibles (incluye el título). */
  /** Ítems visibles en orden, calculados desde el modelo (sin medir el DOM: rápido con miles de ítems). */
  visibleIds() {
    const s = this.store, out = [];
    if (!s) return out;
    const vis = this.visibleSet;
    const hideChecked = !this.app.settings.showChecked;
    const walk = (pid) => {
      for (const id of s.children(pid)) {
        const n = s.get(id);
        if (vis && !vis.has(id)) continue;
        if (hideChecked && n.checked) continue;
        out.push(id);
        if (s.hasChildren(id) && (vis || !n.collapsed)) walk(id);
      }
    };
    walk(this.rootId);
    return out;
  }

  prevVisible(id) { const v = this.visibleIds(); const i = v.indexOf(id); return i > 0 ? v[i - 1] : null; }
  nextVisible(id) { const v = this.visibleIds(); const i = v.indexOf(id); return i >= 0 && i < v.length - 1 ? v[i + 1] : null; }

  // ---------------- Operaciones sobre ítems ----------------

  op(fn, { render = true } = {}) {
    // Punto de restauración antes de la operación
    if (this.editing) {
      const t = this.editorText();
      if (t !== this.value(this.editing.id, this.editing.field)) this.setValue(this.editing.id, this.editing.field, t);
    }
    this.store.checkpoint('op', null, this.focusInfo());
    this.store.takeChanges();
    const res = fn();
    if (render) this.renderChanges(this.store.takeChanges());
    if (this.app.pdfPanel) this.app.pdfPanel.refreshSoon();
    return res;
  }

  /** Redibuja solo los ítems y las listas de hijos que cambiaron (rápido en documentos grandes). */
  renderChanges(ch) {
    this.completeRender();
    const s = this.store;
    if (ch.full || this.filter || !this.docEl.firstChild || ch.nodes.has(this.rootId) || ch.nodes.has(s.id)
        || (this.rootId !== s.id && !s.get(this.rootId)) || !s.children(this.rootId).length
        || !this.docEl.querySelector('.Document-children') || this.docEl.querySelector('.Document-addButton')) return this.renderAll();
    const st = this.container.scrollTop;
    const ed = this.editing ? { id: this.editing.id, field: this.editing.field, caret: getCaret(this.editing.el) } : null;
    if (this.editing) this.exitEdit({ silent: true, save: false });
    const forget = (el) => { this.nodeEls.delete(el.dataset.id); el.querySelectorAll('.Node').forEach(x => this.nodeEls.delete(x.dataset.id)); };
    const rebuild = new Set();
    for (const pid of ch.parents) {
      if (!s.get(pid) && pid !== s.id) continue;
      if (pid !== this.rootId && !this.nodeEls.has(pid)) continue;     // fuera de la vista
      if (pid !== this.rootId) {
        const el = this.nodeEls.get(pid);
        const n = s.get(pid);
        const hadKids = el.classList.contains('has-children');
        // cambió el bullet (con/sin hijos), está colapsado o numerado: se rehace el ítem entero
        if (hadKids !== s.hasChildren(pid) || n.collapsed || n.numbered) { rebuild.add(pid); continue; }
      }
      const box = pid === this.rootId ? this.docEl.querySelector('.Document-children')
        : this.nodeEls.get(pid).querySelector(':scope > .Node-children');
      const want = s.children(pid).map(id => this.nodeEls.get(id) || this.buildNode(id));
      const keep = new Set(want);
      for (const el of [...box.children]) if (!keep.has(el)) { if (!s.get(el.dataset.id)) forget(el); el.remove(); }
      want.forEach((el, i) => { if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null); });
    }
    // ítems que quedaron fuera de la vista (por ejemplo, movidos a un padre colapsado)
    for (const pid of ch.parents) for (const id of s.children(pid)) { const el = this.nodeEls.get(id); if (el && !el.isConnected) forget(el); }
    for (const id of ch.nodes) if (s.get(id) && this.nodeEls.has(id)) rebuild.add(id);
    // un ítem rehecho ya incluye a sus descendientes
    for (const id of rebuild) {
      if ([...s.ancestors(id)].some(a => rebuild.has(a))) continue;
      const old = this.nodeEls.get(id);
      if (!old || !old.isConnected) continue;
      forget(old);
      old.replaceWith(this.buildNode(id));
    }
    this.scheduleThread();
    this.container.scrollTop = st;
    if (ed && this.selfOf(ed.id)) this.edit(ed.id, ed.field, ed.caret.start, ed.caret.end);
    this.applySelectionClasses();
    this.app.updateStatsSoon();
    this.app.updateTitle();
  }

  addFirstChild() {
    const n = this.op(() => this.store.create(this.rootId, 0));
    this.edit(n.id, 'content', 0);
  }

  splitAtCaret() {
    const ed = this.editing;
    const id = ed.id;
    const text = getText(ed.el);
    const { start, end } = getCaret(ed.el);
    if (ed.field === 'note') return;
    if (id === this.rootId) {
      // Enter en el título: ir al primer hijo (si está vacío) o crear uno
      const first = this.store.children(this.rootId)[0];
      if (first && this.store.get(first).content === '' && !this.store.hasChildren(first)) { this.edit(first, 'content', 0); return; }
      const n = this.op(() => this.store.create(this.rootId, 0));
      this.edit(n.id, 'content', 0);
      return;
    }
    const s = this.store;
    const node = s.get(id);
    const parent = node.parent_id;
    const idx = s.indexOf(id);
    if (start === 0 && end === 0 && text.length > 0) {
      // cursor al principio: ítem vacío arriba
      this.op(() => s.create(parent, idx, { checkbox: node.checkbox }));
      this.edit(id, 'content', 0);
      return;
    }
    const before = text.slice(0, start);
    const after = text.slice(end);
    const newId = this.op(() => {
      s.update(id, { content: before });
      const expandedKids = s.hasChildren(id) && !node.collapsed;
      const n = expandedKids
        ? s.create(id, 0, { content: after, checkbox: node.checkbox && false })
        : s.create(parent, idx + 1, { content: after, checkbox: node.checkbox, heading: 0 });
      return n.id;
    });
    this.edit(newId, 'content', 0);
  }

  indent(ids = null) {
    const s = this.store;
    const list = expandGroups(s, ids || (this.editing ? [this.editing.id] : []));
    const tops = this.topLevel(list).filter(id => id !== this.rootId);
    if (!tops.length || blocked(this, tops)) return;
    const first = tops[0];
    const idx = s.indexOf(first);
    if (idx <= 0) return;
    const newParent = s.children(s.parentOf(first))[idx - 1];
    const focus = this.focusInfo();
    this.op(() => {
      const np = s.get(newParent);
      if (np.collapsed) s.update(newParent, { collapsed: false });
      for (const id of tops) s.move(id, newParent, s.children(newParent).length);
    });
    this.restoreFocus(focus, tops);
  }

  outdent(ids = null) {
    const s = this.store;
    const list = expandGroups(s, ids || (this.editing ? [this.editing.id] : []));
    const tops = this.topLevel(list).filter(id => id !== this.rootId);
    if (!tops.length || blocked(this, tops)) return;
    const parent = s.parentOf(tops[0]);
    if (parent === this.rootId) return;
    const grand = s.parentOf(parent);
    const focus = this.focusInfo();
    this.op(() => {
      let at = s.indexOf(parent) + 1;
      for (const id of tops) { s.move(id, grand, at); at++; }
    });
    this.restoreFocus(focus, tops);
  }

  restoreFocus(focus, selIds) {
    if (focus) this.edit(focus.id, focus.field, focus.caret);
    else if (selIds && selIds.length) this.setSelection(selIds[0], selIds[selIds.length - 1]);
  }

  /** De una lista, deja solo los que no son descendientes de otro de la lista (en orden visible). */
  topLevel(ids) {
    const set = new Set(ids);
    const tops = ids.filter(id => {
      let p = this.store.parentOf(id);
      while (p && p !== this.store.id) { if (set.has(p)) return false; p = this.store.parentOf(p); }
      return true;
    });
    if (tops.length < 2) return tops;
    const order = new Map(this.visibleIds().map((id, i) => [id, i]));
    return tops.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  }

  swap(dir) {
    const s = this.store;
    const ids = this.topLevel(expandGroups(s, this.selection.length ? this.topLevel(this.selection) : (this.editing ? [this.editing.id] : [])));
    if (!ids.length || ids.includes(this.rootId) || blocked(this, ids)) return;
    const parent = s.parentOf(ids[0]);
    if (ids.some(id => s.parentOf(id) !== parent)) return;
    const sib = s.children(parent);
    const first = sib.indexOf(ids[0]);
    const last = sib.indexOf(ids[ids.length - 1]);
    const focus = this.focusInfo();
    if (dir < 0 && first === 0) {
      // subir: pasar a ser hijo del hermano anterior del padre (comportamiento de Dynalist)
      return;
    }
    if (dir > 0 && last === sib.length - 1) return;
    this.op(() => {
      // un grupo vecino se salta entero
      if (dir < 0) { for (const o of groupMembers(s, sib[first - 1])) s.move(o, parent, s.indexOf(ids[ids.length - 1]) + 1); }
      else { for (const o of groupMembers(s, sib[last + 1])) s.move(o, parent, s.indexOf(ids[0])); }
    });
    if (this.selection.length) { this.applySelectionClasses(); }
    else this.restoreFocus(focus);
  }

  deleteItems(ids) {
    const s = this.store;
    const tops = this.topLevel(expandGroups(s, ids)).filter(id => id !== this.rootId);
    if (!tops.length || blocked(this, tops)) return;
    const order = this.visibleIds();
    const firstIdx = order.indexOf(tops[0]);
    let target = null;
    for (let i = firstIdx - 1; i >= 0; i--) { if (!tops.some(t => order[i] === t || s.isDescendant(order[i], t))) { target = order[i]; break; } }
    this.clearSelection();
    this.op(() => tops.forEach(id => s.remove(id)));
    if (!s.children(this.rootId).length) { this.addFirstChild(); return; }
    if (target) this.edit(target, 'content', 'end');
  }

  mergeWithPrevious() {
    const s = this.store;
    const id = this.editing.id;
    if (id === this.rootId) return;
    const text = getText(this.editing.el);
    const prev = this.prevVisible(id);
    if (!prev) return;
    const parent = s.parentOf(id);
    const hasKids = s.hasChildren(id);
    if (prev === this.rootId) {
      if (text === '' && !hasKids && s.children(this.rootId).length > 1) {
        this.op(() => s.remove(id));
        this.edit(prev, 'content', 'end');
      }
      return;
    }
    if (hasKids && prev !== parent) {
      if (text === '' ) return;
      return; // no se puede unir: el ítem tiene hijos
    }
    const prevNode = s.get(prev);
    const joinAt = prevNode.content.length;
    this.op(() => {
      s.update(prev, { content: prevNode.content + text });
      // los hijos pasan al ítem anterior
      const kids = [...s.children(id)];
      const at = prev === parent ? s.indexOf(id) : s.children(prev).length;
      kids.forEach((k, i) => s.move(k, prev, at + i));
      s.remove(id);
    });
    this.edit(prev, 'content', joinAt);
  }

  mergeNext() {
    const s = this.store;
    const id = this.editing.id;
    const next = this.nextVisible(id);
    if (!next || next === this.rootId) return;
    if (s.hasChildren(next) && s.parentOf(next) !== id) return;
    const text = getText(this.editing.el);
    const nn = s.get(next);
    if (!nn) return;
    if (id === this.rootId) return;
    this.op(() => {
      s.update(id, { content: text + nn.content });
      const kids = [...s.children(next)];
      const at = s.parentOf(next) === id ? s.indexOf(next) : s.children(id).length;
      kids.forEach((k, i) => s.move(k, id, at + i));
      s.remove(next);
    });
    this.edit(id, 'content', text.length);
  }

  toggleCollapse(id, value = null) {
    const s = this.store;
    if (!id || id === this.rootId || !s.hasChildren(id)) return;
    const n = s.get(id);
    const v = value === null ? !n.collapsed : value;
    if (v === n.collapsed) return;
    const focus = this.focusInfo();
    this.store.checkpoint('op', null, focus);
    s.update(id, { collapsed: v });
    this.rerenderNode(id);
  }

  /** Expandir/colapsar todo el subárbol. */
  setCollapsedDeep(rootId, collapsed, maxLevel = Infinity) {
    const s = this.store;
    const walk = (id, level) => {
      for (const k of s.children(id)) {
        if (s.hasChildren(k)) s.update(k, { collapsed: collapsed ? true : level >= maxLevel });
        walk(k, level + 1);
      }
    };
    this.op(() => {
      if (rootId !== this.rootId && s.hasChildren(rootId)) s.update(rootId, { collapsed });
      walk(rootId, 1);
    });
  }

  toggleCollapseAll() {
    const s = this.store;
    let anyOpen = false;
    for (const id of s.walk(this.rootId)) if (s.hasChildren(id) && !s.get(id).collapsed) { anyOpen = true; break; }
    const focus = this.focusInfo();
    this.setCollapsedDeep(this.rootId, anyOpen);
    if (focus && this.selfOf(focus.id)) this.edit(focus.id, focus.field, focus.caret);
  }

  zoom(id, { focus = true, push = true } = {}) {
    if (id === this.store.id) id = null;
    if (push && this.zoomId !== id) this.history.push(this.zoomId);
    this.exitEdit();
    this.clearSelection();
    this.zoomId = id;
    this.renderAll({ keepScroll: false });
    this.container.scrollTop = 0;
    this.app.rememberZoom(this.store.id, id);
    if (focus) {
      const kids = this.store.children(this.rootId);
      if (kids.length) this.edit(kids[0], 'content', 'end');
      else if (id) this.addFirstChild();
    }
  }

  zoomOut() {
    if (!this.zoomId) return;
    const cur = this.zoomId;
    const p = this.store.parentOf(cur);
    this.zoom(p === this.store.id ? null : p, { focus: false });
    this.edit(cur, 'content', 'end');
  }

  zoomSibling(dir) {
    if (!this.zoomId) return;
    const s = this.store;
    const sib = s.children(s.parentOf(this.zoomId));
    const i = sib.indexOf(this.zoomId) + dir;
    if (i >= 0 && i < sib.length) this.zoom(sib[i]);
  }

  toggleChecked(ids) {
    const s = this.store;
    ids = ids.filter(id => id !== this.store.id);
    if (!ids.length || blocked(this, ids)) return;
    const target = !ids.every(id => s.get(id).checked);
    const focus = this.focusInfo();
    this.store.checkpoint('op', null, focus);
    ids.forEach(id => s.update(id, { checked: target }));
    ids.forEach(id => this.rerenderNode(id));
    if (target && !this.app.settings.showChecked && focus) {
      const next = this.nextVisible(focus.id) || this.prevVisible(focus.id);
      this.exitEdit();
      if (next) this.edit(next, 'content', 'end');
    }
  }

  toggleCheckbox(ids) {
    const s = this.store;
    ids = ids.filter(id => id !== this.store.id);
    if (!ids.length || blocked(this, ids)) return;
    const target = !ids.every(id => s.get(id).checkbox);
    this.store.checkpoint('op', null, this.focusInfo());
    ids.forEach(id => s.update(id, { checkbox: target }));
    ids.forEach(id => this.rerenderNode(id));
  }

  setField(ids, field, valueFn) {
    const s = this.store;
    ids = ids.filter(id => id !== this.store.id);
    if (!ids.length || blocked(this, ids)) return;
    this.store.checkpoint('op', null, this.focusInfo());
    ids.forEach(id => s.update(id, { [field]: valueFn(s.get(id)) }));
    ids.forEach(id => this.rerenderNode(id));
  }

  cycleHeading(ids) { this.setField(ids, 'heading', n => (n.heading + 1) % 4); }
  cycleColor(ids) { this.setField(ids, 'color', n => (n.color + 1) % 7); }
  toggleNumbered(id) {
    if (!id) return;
    if (id === this.store.id) return;
    this.setField([id], 'numbered', n => !n.numbered);
  }

  currentIds() {
    if (this.selection.length) return this.selection.slice();
    if (this.editing) return [this.editing.id];
    return [];
  }

  // ---------------- Barra de formato al seleccionar texto ----------------

  initFormatBar() {
    const btn = (cls, title, html, fn) => h('button', { class: 'FormatBar-btn ' + cls, title, html,
      onmousedown: (e) => e.preventDefault(),
      onclick: (e) => { e.preventDefault(); fn(); this.updateFormatBar(); } });
    this.formatBar = h('div', { class: 'FormatBar u-hidden' },
      btn('is-bold', tr('Negrita (Ctrl+B)'), 'B', () => this.wrapSelection('**')),
      btn('is-italic', tr('Itálica (Ctrl+I)'), 'I', () => this.wrapSelection('__')),
      btn('is-strike', tr('Tachado'), 'S', () => this.wrapSelection('~~')),
      btn('is-mark', tr('Resaltado (Ctrl+U)'), '<span>A</span>', () => this.wrapSelection('==')),
      btn('is-code', tr('Código (Ctrl+`)'), '&lt;/&gt;', () => this.wrapSelection('`')),
      btn('is-link', tr('Enlace (Ctrl+K)'), icons.link, () => { this.hideFormatBar(); this.addLink(); }));
    document.body.append(this.formatBar); // fuera de #layer: ahí cuentan los popups abiertos (Esc)
    let t = null;
    document.addEventListener('selectionchange', () => { clearTimeout(t); t = setTimeout(() => this.updateFormatBar(), 80); });
    this.container.addEventListener('scroll', () => this.hideFormatBar(), { passive: true });
  }

  updateFormatBar() {
    const ed = this.editing;
    const sel = window.getSelection();
    if (!ed || ed.code || this.app.settings.formatBar === false || !sel || sel.isCollapsed || !sel.rangeCount
        || !ed.el.contains(sel.anchorNode) || !ed.el.contains(sel.focusNode)) return this.hideFormatBar();
    const r = sel.getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) return this.hideFormatBar();
    const bar = this.formatBar;
    bar.classList.remove('u-hidden');
    const bw = bar.offsetWidth, bh = bar.offsetHeight;
    let top = r.top - bh - 8;
    if (top < 4) top = r.bottom + 8;
    bar.style.left = Math.max(4, Math.min(window.innerWidth - bw - 4, r.left + r.width / 2 - bw / 2)) + 'px';
    bar.style.top = top + 'px';
  }

  hideFormatBar() { if (this.formatBar) this.formatBar.classList.add('u-hidden'); }

  /** Envuelve la selección de texto con marcas (negrita, itálica, código...). */
  wrapSelection(left, right = left) {
    const ed = this.editing;
    if (!ed) return;
    const text = getText(ed.el);
    const { start, end } = getCaret(ed.el);
    const sel = text.slice(start, end);
    let next, a, b;
    if (text.slice(start - left.length, start) === left && text.slice(end, end + right.length) === right) {
      next = text.slice(0, start - left.length) + sel + text.slice(end + right.length);
      a = start - left.length; b = a + sel.length;
    } else {
      next = text.slice(0, start) + left + sel + right + text.slice(end);
      a = start + left.length; b = a + sel.length;
    }
    this.replaceText(next, a, b);
  }

  replaceText(next, a, b = a) {
    const ed = this.editing;
    ed.el.focus();
    setCaret(ed.el, 0, getText(ed.el).length);
    // insertText mantiene el historial nativo razonable y dispara input
    if (!document.execCommand('insertText', false, next)) ed.el.textContent = next;
    if (getText(ed.el) !== next) this.setEditorText(ed.el, next);
    setCaret(ed.el, a, b);
    this.onInput();
  }

  insertAtCaret(str) {
    const ed = this.editing;
    if (!ed) return;
    if (str.includes('\n')) {
      const text = getText(ed.el);
      const { start, end } = getCaret(ed.el);
      this.store.checkpoint('op', null, this.focusInfo());
      this.setEditorText(ed.el, text.slice(0, start) + str + text.slice(end));
      setCaret(ed.el, start + str.length);
      this.onInput();
      return;
    }
    if (!document.execCommand('insertText', false, str)) {
      const text = getText(ed.el);
      const { start, end } = getCaret(ed.el);
      ed.el.textContent = text.slice(0, start) + str + text.slice(end);
      setCaret(ed.el, start + str.length);
      this.onInput();
    }
  }

  addLink() {
    const ed = this.editing;
    if (!ed) return;
    const text = getText(ed.el);
    const { start, end } = getCaret(ed.el);
    const sel = text.slice(start, end);
    const isUrl = /^(https?:\/\/|www\.)/.test(sel);
    const ins = isUrl ? `[](${sel})` : `[${sel}]()`;
    const next = text.slice(0, start) + ins + text.slice(end);
    const caret = isUrl ? start + 1 : start + sel.length + 3;
    this.replaceText(next, caret);
  }

  // ---------------- Selección de ítems ----------------

  setSelection(anchor, focus) {
    if (this.editing) this.exitEdit();
    this.selAnchor = anchor;
    this.selFocus = focus;
    const order = this.visibleIds().filter(id => id !== this.rootId);
    let a = order.indexOf(anchor), b = order.indexOf(focus);
    if (a < 0 || b < 0) { this.clearSelection(); return; }
    if (a > b) [a, b] = [b, a];
    this.selection = order.slice(a, b + 1);
    this.applySelectionClasses();
    this.scheduleThread();
    document.activeElement && document.activeElement.blur && document.activeElement !== document.body && document.activeElement.blur();
    const el = this.elOf(focus);
    if (el) this.scrollIntoView(el.querySelector('.Node-self'));
  }

  clearSelection() {
    if (!this.selection.length) return;
    this.selection = [];
    this.applySelectionClasses();
    this.scheduleThread();
  }

  applySelectionClasses() {
    if (this.app.updateSelection) this.app.updateSelection();
    this.docEl.querySelectorAll('.Node.is-selected').forEach(el => el.classList.remove('is-selected'));
    for (const id of this.selection) {
      const el = this.elOf(id);
      if (el) el.classList.add('is-selected');
    }
  }

  selectAll() {
    const order = this.visibleIds().filter(id => id !== this.rootId);
    if (order.length) this.setSelection(order[0], order[order.length - 1]);
  }

  copySelection(cut = false) {
    const tops = this.topLevel(expandGroups(this.store, this.selection));
    if (!tops.length) return;
    const text = treeToText(this.store, tops);
    const gmap = new Map();
    internalClipboard = { text: text.trim(), trees: tops.map(id => this.store.cloneTree(id, false, gmap)) };
    navigator.clipboard && navigator.clipboard.writeText(text).catch(() => {});
    if (cut) this.deleteItems(tops);
    else toast(tops.length === 1 ? tr('1 ítem copiado') : tr('{0} ítems copiados', tops.length));
  }

  // ---------------- Pegar ----------------

  async onPaste(e) {
    const ed = this.editing;
    if (!ed) return;
    const dt = e.clipboardData;
    const files = [...(dt.files || [])];
    if (files.length) {
      e.preventDefault();
      await this.insertFiles(files);
      return;
    }
    const text = dt.getData('text/plain');
    if (!text) return;
    if (ed.code) { e.preventDefault(); this.insertAtCaret(text.replace(/\r/g, '')); return; }
    if (ed.field === 'note' || ed.id === this.store.id) {
      e.preventDefault();
      this.insertAtCaret(ed.id === this.store.id ? text.replace(/\n/g, ' ') : text);
      return;
    }
    const trimmed = text.replace(/\r/g, '').replace(/\n+$/, '');
    // Dentro de un bloque ``` abierto se pega tal cual, como texto del mismo item.
    const full = getText(ed.el);
    const before = full.slice(0, getCaret(ed.el).start);
    const inFence = ((before.match(/```/g) || []).length % 2) === 1;
    if (!inFence && trimmed.includes('\n') && !trimmed.includes('```')) {
      // Si el cursor quedó fuera pero el item tiene un bloque ``` vacío, se pega adentro de ese bloque.
      const m = /```[^\n`]*\n?(\s*)```/.exec(full);
      if (m) {
        e.preventDefault();
        const at = m.index + m[0].length - 3 - m[1].length;
        setCaret(ed.el, at, at + m[1].length);
        this.insertAtCaret((full[at - 1] === '\n' ? '' : '\n') + trimmed + '\n');
        return;
      }
    }
    let trees = null;
    if (inFence || full.includes('```')) trees = null;
    else if (internalClipboard && internalClipboard.text === trimmed.trim()) trees = internalClipboard.trees;
    else if (trimmed.includes('\n') && !trimmed.includes('```')) trees = parseIndentedText(trimmed);
    if (!trees || !trees.length) {
      e.preventDefault();
      this.insertAtCaret(trimmed);
      return;
    }
    e.preventDefault();
    const s = this.store;
    const id = ed.id;
    const cur = getText(ed.el);
    let last = null;
    this.op(() => {
      let parent, at;
      if (id === this.rootId) { parent = this.rootId; at = 0; }
      else if (cur.trim() === '' && !s.hasChildren(id)) {
        parent = s.parentOf(id); at = s.indexOf(id); s.remove(id);
      } else { parent = s.parentOf(id); at = s.indexOf(id) + 1; }
      trees.forEach((t, i) => { last = s.insertTree(parent, at + i, t); });
    });
    if (last) this.edit(last.id, 'content', 'end');
  }

  // ---------------- Archivos: imágenes, audio, video, PDF y adjuntos ----------------

  /** Pregunta si los archivos se muestran en la app o quedan como adjuntos. Devuelve 'embed', 'attach' o null. */
  chooseFileMode(files) {
    const kinds = files.map(f => fileKind(f.name, (f.type || '').startsWith('image/') ? 'image' : 'file'));
    if (kinds.every(k => k === 'image')) return Promise.resolve('embed');
    if (kinds.every(k => k === 'file')) return Promise.resolve('attach');
    const anchor = this.editing ? this.editing.el.getBoundingClientRect() : this.docEl.getBoundingClientRect();
    return new Promise((resolve) => {
      let done = false;
      const pick = (v) => { if (!done) { done = true; resolve(v); } };
      const what = files.length === 1 ? tr('el archivo') : tr('los archivos');
      showMenu([
        { label: tr("Mostrar {0} en la app", what), icon: 'video', action: () => pick('embed') },
        { label: tr('Adjuntar como archivo'), icon: 'clip', action: () => pick('attach') },
      ], { left: anchor.left, right: anchor.left, top: anchor.bottom, bottom: anchor.bottom, width: 0, height: 0 },
      { onClose: () => setTimeout(() => pick(null), 0) });
    });
  }

  fileToken(name, id, mode) {
    const n = (name || 'archivo').replace(/[\[\]\n]/g, '').trim() || 'archivo';
    return `${mode === 'embed' ? '!' : ''}[${n}](tdimg:${id})`;
  }

  insertTokens(tokens) {
    if (!this.editing || !tokens.length) return;
    const before = getText(this.editing.el).slice(0, getCaret(this.editing.el).start);
    const sep = before && !/\s$/.test(before) ? ' ' : '';
    this.insertAtCaret(sep + tokens.join(' '));
  }

  /** Guarda archivos (pegados, soltados o elegidos) en la base y los inserta en el ítem que se está editando. */
  async insertFiles(files) {
    if (!this.editing || !files.length) return;
    const ed = { ...this.editing };
    const big = files.find(f => f.size > 512 * 1024 * 1024);
    if (big) { toast(tr("\"{0}\" supera 512 MB. Usá \"Insertar archivo…\" del menú del ítem.", big.name)); return; }
    const mode = await this.chooseFileMode(files);
    if (!mode) return;
    const tokens = [];
    for (const f of files) {
      const id = uid();
      if (f.size > 20 * 1024 * 1024) toast(tr("Guardando {0}…", f.name));
      try { await api.saveBlob(id, f); } catch (err) { toast(tr('No se pudo guardar ') + f.name + ': ' + err); continue; }
      const name = f.name || (f.type.startsWith('image/') ? 'imagen.' + (f.type.split('/')[1] || 'png') : 'archivo');
      tokens.push(this.fileToken(name, id, mode));
    }
    if (!this.editing || this.editing.id !== ed.id) this.edit(ed.id, ed.field, 'end');
    this.insertTokens(tokens);
  }

  /** "Insertar archivo…": en la app se lee directo del disco (sin límite práctico de tamaño). */
  async pickFiles(imagesOnly = false) {
    const ed = this.editing ? { ...this.editing } : null;
    const picked = await api.pickFiles(imagesOnly);
    if (picked === null) {
      // navegador: selector de archivos común
      const input = h('input', { type: 'file', accept: imagesOnly ? 'image/*' : '', multiple: true });
      input.addEventListener('change', async () => {
        if (ed && (!this.editing || this.editing.id !== ed.id)) this.edit(ed.id, ed.field, 'end');
        await this.insertFiles([...input.files]);
      });
      input.click();
      return;
    }
    if (!picked.length) return;
    if (ed && (!this.editing || this.editing.id !== ed.id)) this.edit(ed.id, ed.field, 'end');
    const mode = await this.chooseFileMode(picked.map(p => ({ name: p.name, type: p.mime })));
    if (!mode) return;
    if (ed && (!this.editing || this.editing.id !== ed.id)) this.edit(ed.id, ed.field, 'end');
    this.insertTokens(picked.map(p => this.fileToken(p.name, p.id, mode)));
  }

  /** Video/audio/PDF desde una URL (YouTube, .mp4, .mp3, .pdf…): se muestra en el ítem. */
  async insertMediaLink(id) {
    const url = ((await promptDialog(tr('Enlace a video, audio o PDF'), '', tr('https://…'))) || '').trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) { toast(tr('El enlace tiene que empezar con http:// o https://')); return; }
    if (fileKind(url) === 'file') toast(tr('No reconozco el tipo por la extensión: se intentará mostrar como imagen'));
    let name = url.split(/[?#]/)[0].split('/').pop() || 'enlace';
    try { name = decodeURIComponent(name); } catch { /* queda como está */ }
    name = name.replace(/[\[\]]/g, '') || 'enlace';
    this.edit(id, 'content', 'end');
    this.insertTokens([`![${fileKind(url) === 'youtube' ? 'YouTube' : name}](${url})`]);
  }

  /** Menú de un archivo insertado: mostrar en la app / como adjunto, abrir, guardar, quitar. */
  openFileMenu(el, rect) {
    const nodeEl = el.closest('.Node');
    if (!nodeEl) return;
    const id = nodeEl.dataset.id;
    const field = el.closest('.Node-renderedNote') ? 'note' : 'content';
    const src = el.dataset.src || '';
    const name = el.dataset.name || '';
    const isFile = src.startsWith('tdimg:');
    const fid = isFile ? src.slice(6) : '';
    const embedded = !el.classList.contains('node-file');
    const kind = isFile ? fileKind(name, /\.[a-z0-9]{2,5}$/i.test(name) ? 'file' : 'image') : fileKind(src, 'file');
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tokenRe = new RegExp(`${embedded ? '!' : '(?<!!)'}\\[${esc(name)}\\]\\(${esc(src)}\\)`);
    const rewrite = (fn) => this.setField([id], field, (n) => (n[field] || '').replace(tokenRe, fn));
    showMenu([
      isFile && kind === 'pdf' ? { label: tr('Anotar'), icon: 'filePdf', action: () => openPdf(this.app, fid, name, { anchor: { doc: this.store.id, node: id } }).catch(e => toast(tr('No se pudo abrir el PDF: ') + e)) } : null,
      isFile && kind === 'image' ? { label: tr('Anotar'), icon: 'image', action: () => openMap(this.app, fid, name, { anchor: { doc: this.store.id, node: id } }).catch(e => toast(tr('No se pudo abrir el mapa: ') + e)) } : null,
      isFile && isEpub(name) ? { label: tr('Leer y anotar'), icon: 'journal', action: () => openEpub(this.app, fid, name, { anchor: { doc: this.store.id, node: id } }).catch(e => toast(tr('No se pudo abrir el EPUB: ') + e)) } : null,
      isFile && (kind === 'pdf' || kind === 'image' || isEpub(name)) ? '-' : null,
      embedded
        ? { label: isFile ? tr('Mostrar como adjunto') : tr('Mostrar como enlace'), icon: isFile ? 'clip' : 'link', action: () => rewrite((m) => m.slice(1)) }
        : { label: tr('Mostrar en la app'), icon: 'video', disabled: kind === 'file', action: () => rewrite((m) => '!' + m) },
      isFile ? { label: tr('Abrir con el programa del sistema'), icon: 'open', action: () => api.openFile(fid, name).catch(e => toast(String(e))) } : null,
      isFile ? { label: tr('Guardar como…'), icon: 'download', action: async () => { try { const p = await api.saveFileAs(fid, name); if (p) toast(tr('Guardado')); } catch (e) { toast(String(e)); } } } : null,
      !isFile ? { label: tr('Abrir enlace'), icon: 'link', action: () => api.openUrl(src) } : null,
      '-',
      { label: tr('Quitar del ítem'), icon: 'trash', action: () => rewrite(() => '') },
    ], rect, {});
  }

  // ---------------- Autocompletado: #tags, @, [[ ----------------

  updateAutocomplete() {
    const ed = this.editing;
    if (!ed || ed.code) return this.closeAutocomplete();
    const text = getText(ed.el);
    const { start, collapsed } = getCaret(ed.el);
    if (!collapsed) return this.closeAutocomplete();
    const before = text.slice(0, start);
    let m;
    if ((m = /^\/([^\s\/]*)$/.exec(text)) && start === text.length && ed.field === 'content' && ed.id !== this.rootId && (this.app.settings.templates || []).length) {
      const items = templateItems(this.app, m[1]);
      if (items.length) this.renderAutocomplete('template', items, 0); else this.closeAutocomplete();
    } else if ((m = new RegExp('\\[(?:[^\\[\\]\\n]*[\\s,])?' + tagSymClass() + '[\\p{L}\\p{N}_\\-.\\/=]*\\s+([\\p{L}][\\p{L} ]{1,40})$', 'u').exec(before)) && !/\s$/.test(m[1])) {
      this.showRelLabels(m[1], start - m[1].length);
    } else if ((m = /\[\[([^\]\n]*)$/.exec(before))) {
      this.showAutocomplete('link', m[1], start - m[0].length, start);
    } else if ((m = new RegExp('(^|[\\s(\\[,;])(' + tagSymClass() + '[\\p{L}\\p{N}_\\-.\\/]*)$', 'u').exec(before))) {
      this.showAutocomplete('tag', m[2], start - m[2].length, start);
    } else if (/(^|\s)!$/.test(before) && this.lastKey === '!') {
      this.closeAutocomplete();
      this.openDateAt(start - 1, start);
    } else this.closeAutocomplete();
  }

  /** Dentro de "[@Aldric hi…": las etiquetas de relación que ya usaste. */
  async showRelLabels(query, from) {
    const q = query.toLowerCase();
    const rels = await allRelations(this.app);
    const count = new Map();
    for (const r of rels) count.set(r.label, (count.get(r.label) || 0) + 1);
    for (const v of Object.values(this.app.settings.relInverses || {})) if (!count.has(v)) count.set(v, 0);
    const items = [...count].filter(([l]) => l.startsWith(q) && l !== q).sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([l, c]) => ({ label: l, sub: c ? String(c) : '', insert: l + ' ' }));
    if (!this.editing) return;
    const now = getText(this.editing.el).slice(from, getCaret(this.editing.el).start);
    if (now !== query) return;
    if (!items.length) return this.closeAutocomplete();
    this.renderAutocomplete('rel', items, from);
  }

  async showAutocomplete(kind, query, from, to) {
    let items = [];
    if (kind === 'tag') {
      const q = query.toLowerCase();
      const all = await this.app.allTags();
      items = [...all.entries()].filter(([t]) => t.startsWith(q[0]) && t.startsWith(q) && t !== q)
        .sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, c]) => ({ label: t, sub: String(c), insert: t + ' ' }));
      // alias: "@ilú" sugiere @eru (=ilúvatar)
      const al = [...(this.app.textAliases || []), ...Object.entries(this.app.settings.tagAliases || {})];
      for (const [a, c] of al) {
        if (a.startsWith(q) && a !== q && !items.some(it => it.label === c)) items.push({ label: c, sub: '= ' + a, insert: c + ' ' });
      }
      items = items.slice(0, 12);
      if (!items.length) return this.closeAutocomplete();
    } else {
      const q = query.trim().toLowerCase();
      const local = [];
      for (const id of this.store.walk(this.store.id)) {
        if (this.editing && id === this.editing.id) continue;
        const t = plain(this.store.get(id).content);
        if (!t.trim()) continue;
        if (!q || t.toLowerCase().includes(q)) local.push({ id, doc: this.store.id, label: t, sub: this.store.doc.title });
        if (local.length >= 10) break;
      }
      let remote = [];
      if (q.length >= 2) {
        try {
          remote = (await api.search(q)).filter(r => r.doc_id !== this.store.id).slice(0, 8)
            .map(r => ({ id: r.node_id, doc: r.doc_id, label: plain(r.content), sub: r.doc_title }));
        } catch { /* nada */ }
      }
      // documentos primero: [[ enlaza también a un documento entero
      const docs = this.app.docs.filter(d => d.kind === 'doc' && (!q || (d.title || '').toLowerCase().includes(q)))
        .sort((a, b) => ((b.title || '').toLowerCase().startsWith(q) ? 1 : 0) - ((a.title || '').toLowerCase().startsWith(q) ? 1 : 0)).slice(0, 5)
        .map(d => ({ label: '📄 ' + (d.title || tr('Sin título')), sub: tr('documento'), insert: `[${(d.title || tr('Sin título')).replace(/[\[\]]/g, '').slice(0, 120)}](treedots://doc/${d.id})` }));
      // grupos con nombre (de los documentos abiertos en esta sesión)
      const groups = [];
      for (const st of [this.store, ...[...this.app.stores.values()].filter(x => x !== this.store)]) {
        const seen = new Set();
        for (const [gid, n] of st.nodes) {
          const e = n.extra ? ex(n) : null;
          if (!e || !e.g || seen.has(e.g)) continue;
          seen.add(e.g);
          const name = e.gn || tr('Grupo');
          if (q && !name.toLowerCase().includes(q)) continue;
          const first = groupMembers(st, gid)[0];
          groups.push({ label: '▤ ' + name, sub: tr('grupo') + ' · ' + (st.doc.title || ''), insert: `[${name.replace(/[\[\]]/g, '')}](treedots://node/${first}?doc=${st.id}&group=1)` });
          if (groups.length >= 5) break;
        }
        if (groups.length >= 5) break;
      }
      items = [...docs, ...groups, ...[...local, ...remote].map(it => ({
        label: it.label.length > 80 ? it.label.slice(0, 80) + '…' : it.label,
        sub: it.sub,
        insert: `[${it.label.replace(/[\[\]]/g, '').slice(0, 120)}](treedots://node/${it.id}?doc=${it.doc})`,
      }))];
    }
    if (!this.editing) return;
    // ¿sigue siendo válido el contexto?
    const now = getText(this.editing.el).slice(from, getCaret(this.editing.el).start);
    if (!now.endsWith(query)) return;
    this.renderAutocomplete(kind, items, from);
  }

  renderAutocomplete(kind, items, from) {
    this.closeAutocomplete();
    const el = h('div', { class: 'Popup Autocomplete' });
    if (!items.length) el.append(h('div', { class: 'Autocomplete-empty', text: kind === 'link' ? tr('Escribí para buscar un ítem…') : tr('Sin coincidencias') }));
    items.forEach((it, i) => {
      const row = h('div', { class: 'Autocomplete-item' + (i === 0 ? ' is-active' : '') }, it.label, it.sub ? h('span', { class: 'Autocomplete-sub', text: it.sub }) : null);
      row.addEventListener('mousedown', e => { e.preventDefault(); this.acPick(i); });
      el.append(row);
    });
    const r = caretRect() || this.editing.el.getBoundingClientRect();
    place(el, { left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    this.ac = { el, items, index: 0, from, kind };
  }

  acMove(d) {
    const ac = this.ac;
    if (!ac || !ac.items.length) return;
    ac.index = (ac.index + d + ac.items.length) % ac.items.length;
    ac.el.querySelectorAll('.Autocomplete-item').forEach((r, i) => r.classList.toggle('is-active', i === ac.index));
    const act = ac.el.querySelector('.is-active');
    act && act.scrollIntoView({ block: 'nearest' });
  }

  acPick(i = this.ac && this.ac.index) {
    const ac = this.ac;
    if (!ac || !this.editing || !ac.items[i]) { this.closeAutocomplete(); return; }
    if (ac.kind === 'template') { const t = ac.items[i].template; const id = this.editing.id; this.closeAutocomplete(); insertTemplate(this.app, t, id); return; }
    const text = getText(this.editing.el);
    const { start } = getCaret(this.editing.el);
    let ins = ac.items[i].insert;
    let endPos = start;
    if (ac.kind === 'tag' && text[endPos] === ' ') ins = ins.trimEnd();
    if (ac.kind === 'link' && text.slice(endPos, endPos + 2) === ']]') endPos += 2;
    const next = text.slice(0, ac.from) + ins + text.slice(endPos);
    this.closeAutocomplete();
    this.replaceText(next, ac.from + ins.length);
    this.closeAutocomplete();
  }

  closeAutocomplete() {
    if (this.ac) { this.ac.el.remove(); this.ac = null; }
  }

  // ---------------- Fechas ----------------

  openDateAt(from, to, initial = null) {
    const ed = this.editing;
    if (!ed) return;
    const r = caretRect() || ed.el.getBoundingClientRect();
    const edInfo = { id: ed.id, field: ed.field };
    openDatePicker(r, {
      initial,
      onPick: (tok) => {
        this.edit(edInfo.id, edInfo.field, to);
        if (!tok) { setCaret(this.editing.el, to); return; }
        const text = getText(this.editing.el);
        const ins = `!(${tok})`;
        this.replaceText(text.slice(0, from) + ins + text.slice(to), from + ins.length);
      },
    });
  }

  editDateToken(id, field, token) {
    // abrir el ítem, ubicar el token y abrir el selector
    this.edit(id, field, 'end');
    const text = getText(this.editing.el);
    const full = `!(${token})`;
    const at = text.indexOf(full);
    if (at < 0) return;
    setCaret(this.editing.el, at + full.length);
    const r = caretRect() || this.editing.el.getBoundingClientRect();
    const edInfo = { id, field };
    openDatePicker(r, {
      initial: token,
      onPick: (tok) => {
        this.edit(edInfo.id, edInfo.field, at + full.length);
        if (!tok) return;
        const t = getText(this.editing.el);
        const ins = `!(${tok})`;
        this.replaceText(t.slice(0, at) + ins + t.slice(at + full.length), at + ins.length);
        this.exitEdit();
      },
    });
  }

  insertDate() {
    if (!this.editing) return;
    const { start, end } = getCaret(this.editing.el);
    this.openDateAt(start, end);
  }

  // ---------------- Búsqueda / filtro en el documento ----------------

  openSearch(q = null) {
    this.searchBar.classList.remove('u-hidden');
    if (q !== null) { this.searchInput.value = q; this.applyFilter(q); }
    this.searchInput.focus();
    this.searchInput.select();
  }

  closeSearch() {
    this.searchBar.classList.add('u-hidden');
    this.searchInput.value = '';
    this.applyFilter('');
  }

  applyFilter(q) {
    this.filter = q.trim();
    this.exitEdit();
    this.renderAll({ keepScroll: false });
    const count = this.filter ? this.filterMatches : 0;
    this.searchBar.querySelector('.DocumentSearchBar-count').textContent = this.filter ? `${count} resultado${count === 1 ? '' : 's'}` : '';
  }

  filterSet() {
    const s = this.store;
    const terms = this.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const vis = new Set();
    let matches = 0;
    for (const id of s.walk(this.rootId)) {
      const n = s.get(id);
      const t = (n.content + '\n' + n.note).toLowerCase();
      const ok = terms.every(term => {
        if (new RegExp('^' + tagSymClass(), 'u').test(term)) return new RegExp('(^|[\\s(\\[,;])' + term.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + '(?![\\p{L}\\p{N}_])', 'u').test(t);
        return t.includes(term);
      });
      if (ok) {
        matches++;
        vis.add(id);
        let p = s.parentOf(id);
        while (p && p !== this.rootId && p !== s.id) { vis.add(p); p = s.parentOf(p); }
      }
    }
    this.filterMatches = matches;
    return vis;
  }

  markHits(el) {
    const terms = this.filter.toLowerCase().split(/\s+/).filter(t => t && !new RegExp('^' + tagSymClass(), 'u').test(t));
    if (!terms.length) return;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const tn of nodes) {
      const low = tn.data.toLowerCase();
      let idx = -1, len = 0;
      for (const t of terms) { const i = low.indexOf(t); if (i >= 0 && (idx < 0 || i < idx)) { idx = i; len = t.length; } }
      if (idx < 0) continue;
      const mid = tn.splitText(idx);
      mid.splitText(len);
      const mark = document.createElement('mark');
      mark.className = 'search';
      mid.replaceWith(mark);
      mark.append(mid);
    }
  }

  // ---------------- Menú del ítem ----------------

  openNodeMenu(id, rect) {
    const s = this.store;
    const n = s.get(id);
    if (!n) return;
    const hasKids = s.hasChildren(id);
    const self = this.selfOf(id);
    self && self.classList.add('is-menuOpen');
    const nodeEl = self && self.closest('.Node');
    nodeEl && nodeEl.classList.add('is-menuTarget');
    const sc = (k) => (isMac ? k.replace('Ctrl', '⌘') : k);
    const ids = this.selection.includes(id) ? this.selection.slice() : [id];

    const colors = h('div', { class: 'Menu-colors' });
    for (let c = 1; c <= 6; c++) {
      colors.append(h('span', { class: 'Menu-color' + (n.color === c ? ' is-on' : ''), style: { background: `var(--c${c})` }, text: 'A', onclick: () => { closeMenus(); this.setField(ids, 'color', x => (x.color === c ? 0 : c)); } }));
    }
    colors.append(h('span', { class: 'Menu-color' + (!n.color ? ' is-on' : ''), text: 'A', onclick: () => { closeMenus(); this.setField(ids, 'color', () => 0); } }));
    const heads = h('div', { class: 'Menu-headings' });
    for (let l = 1; l <= 3; l++) {
      heads.append(h('span', { class: 'Menu-heading' + (n.heading === l ? ' is-on' : ''), html: `H<sub>${l}</sub>`, onclick: () => { closeMenus(); this.setField(ids, 'heading', x => (x.heading === l ? 0 : l)); } }));
    }

    // primera imagen del ítem (para anotarla como mapa)
    let mapImage = null;
    for (const m of (n.content + '\n' + n.note).matchAll(/!?\[([^\]]*)\]\(tdimg:([^)\s]+)\)/g)) {
      const kind = fileKind(m[1], /\.[a-z0-9]{2,5}$/i.test(m[1]) ? 'file' : 'image');
      if (kind === 'image') { mapImage = { name: m[1], id: m[2] }; break; }
    }
    const e = ex(n);
    const grouped = !!groupOf(s, id);
    const locked = ids.every(x => ex(s.get(x)).lock);
    const spoiler = ids.every(x => ex(s.get(x)).sp);
    const items = [
      { custom: colors },
      { custom: heads },
      '-',
      { label: tr('Zoom'), icon: 'zoomIn', shortcut: sc('Ctrl+]'), action: () => this.zoom(id) },
      { label: n.note ? tr('Editar nota') : tr('Agregar nota'), icon: 'note', shortcut: 'Shift+↵', action: () => this.edit(id, 'note', 'end') },
      hasKids ? (n.collapsed
        ? { label: tr('Expandir'), icon: 'plus', shortcut: sc('Ctrl+.'), action: () => this.toggleCollapse(id, false) }
        : { label: tr('Colapsar'), icon: 'minus', shortcut: sc('Ctrl+.'), action: () => this.toggleCollapse(id, true) }) : null,
      { label: tr('Copiar enlace al ítem'), icon: 'link', action: () => this.copyLink(id) },
      this.app.isBookmarked(id)
        ? { label: tr('Quitar de marcadores'), icon: 'star', action: () => this.app.removeBookmark(id) }
        : { label: tr('Agregar a marcadores'), icon: 'star', action: () => this.app.addBookmark(this.store.id, id) },
      mapImage ? { label: tr('Anotar imagen'), icon: 'image', action: () => openMap(this.app, mapImage.id, mapImage.name, { anchor: { doc: this.store.id, node: id } }).catch(err => toast(tr('No se pudo abrir el mapa: ') + err)) } : null,
      { label: tr('Eliminar'), icon: 'trash', shortcut: sc('Ctrl+Shift+⌫'), action: () => this.deleteItems(ids) },
      '-',
      { label: tr('Ver y plegar'), icon: 'eye', submenu: [
        { label: tr('Colapsar todo'), icon: 'minus', shortcut: sc('Ctrl+Shift+.'), disabled: !hasKids, action: () => this.setCollapsedDeep(id, true) },
        { label: tr('Expandir hasta nivel'), icon: 'plus', disabled: !hasKids, submenu: [1, 2, 3, 4, 5].map(l => ({ label: tr("Nivel {0}", l), action: () => this.setCollapsedDeep(id, false, l) })).concat([{ label: tr('Todo'), action: () => this.setCollapsedDeep(id, false) }]) },
        { label: tr('Colapsar hermanos'), icon: null, action: () => this.op(() => { for (const sib of s.children(s.parentOf(id))) if (sib !== id && s.hasChildren(sib)) s.update(sib, { collapsed: true }); }) },
        { label: this.docEl.classList.contains('is-spoilersShown') ? tr('Ocultar los spoilers') : tr('Mostrar todos los spoilers'), icon: 'eyeOff', action: () => this.toggleSpoilersShown() },
      ] },
      { label: tr('Insertar'), icon: 'plus', submenu: [
        { label: tr('Insertar archivo…'), icon: 'clip', action: () => { this.edit(id, 'content', 'end'); this.pickFiles(); } },
        { label: tr('Insertar video o audio desde enlace…'), icon: 'video', action: () => this.insertMediaLink(id) },
        { label: tr('Fecha en la cronología…'), icon: 'hourglass', action: () => setBookDate(this, id) },
        '-',
        { label: n.checkbox ? tr('Quitar checkbox') : tr('Agregar checkbox'), icon: 'checkbox', shortcut: sc('Ctrl+Shift+C'), action: () => this.toggleCheckbox(ids) },
        { label: tr('Agregar checkbox a los hijos'), icon: 'checkbox', disabled: !hasKids, action: () => { if (!blocked(this, [id])) this.op(() => s.children(id).forEach(k => s.update(k, { checkbox: true }))); } },
        { label: n.checked ? tr('Desmarcar') : tr('Marcar como completado'), icon: 'check', shortcut: sc('Ctrl+↵'), action: () => this.toggleChecked(ids) },
        { label: n.numbered ? tr('Quitar numeración') : tr('Numerar hijos'), icon: 'number', shortcut: sc('Ctrl+Shift+X'), action: () => this.toggleNumbered(id) },
      ] },
      { label: tr('Mover y ordenar'), icon: 'move', submenu: [
        { label: tr('Mover a…'), icon: 'move', shortcut: sc('Ctrl+Shift+M'), action: () => this.app.moveTo(expandGroups(s, ids)) },
        { label: tr('Indentar'), icon: 'indent', shortcut: 'Tab', action: () => this.indent(ids) },
        s.parentOf(id) !== this.rootId ? { label: tr('Desindentar'), icon: 'indent', shortcut: 'Shift+Tab', action: () => this.outdent(ids) } : null,
        { label: tr('Duplicar'), icon: 'copy', action: () => this.duplicate(ids) },
        { label: tr('Pasar a documento nuevo'), icon: 'doc', action: () => this.app.itemToNewDoc(id) },
        { label: tr('Ordenar'), icon: 'sort', disabled: !hasKids, submenu: [
          { label: 'A → Z', action: () => this.sortChildren(id, 'az') },
          { label: 'Z → A', action: () => this.sortChildren(id, 'za') },
          { label: tr('Por fecha (!)'), action: () => this.sortChildren(id, 'date') },
          { label: tr('Completados al final'), action: () => this.sortChildren(id, 'checked') },
        ] },
      ] },
      { label: tr('Espejo'), icon: 'mirror', submenu: [
        { label: tr('Copiar como espejo'), icon: 'mirror', shortcut: sc(shownKey(this.app, 'Ctrl+Alt+C')), action: () => copyMirror(this.app, id) },
        canPasteMirror(this.app) ? { label: tr('Pegar espejo aquí'), icon: 'mirror', shortcut: sc(shownKey(this.app, 'Ctrl+Alt+V')), action: () => pasteMirror(this.app, id) } : null,
        n.mirror ? { label: tr('Otros lugares del espejo…'), icon: 'mirror', action: () => showMirrorPlaces(this.app, id, rect) } : null,
        n.mirror ? { label: tr('Desvincular espejo'), icon: 'mirror', action: () => unlinkMirror(this.app, id) } : null,
      ] },
      { label: tr('Proteger y agrupar'), icon: 'lock', submenu: [
        grouped
          ? { label: tr('Desagrupar'), icon: 'group', shortcut: sc(shownKey(this.app, 'Ctrl+Shift+G')), action: () => ungroup(this, id) }
          : { label: tr('Agrupar con los seleccionados'), icon: 'group', shortcut: sc(shownKey(this.app, 'Ctrl+G')), disabled: ids.length < 2, action: () => makeGroup(this, ids) },
        grouped ? { label: tr('Opciones del grupo…'), icon: 'group', action: () => groupMenu(this, id, rect) } : null,
        '-',
        { label: locked ? tr('Desbloquear') : tr('Bloquear'), icon: locked ? 'unlock' : 'lock', action: () => toggleLock(this, ids) },
        { label: spoiler ? tr('Quitar spoiler') : tr('Spoiler (ocultar hasta hacer clic)'), icon: 'eyeOff', action: () => toggleSpoiler(this, ids) },
        e.sec ? { label: tr('Abrir con la contraseña…'), icon: 'key', action: () => openItem(this, id) }
          : e.open ? { label: tr('Cerrar (volver a proteger)'), icon: 'key', action: () => closeItem(this, id) }
          : { label: tr('Proteger con contraseña…'), icon: 'key', disabled: !!n.mirror, action: () => protectItem(this, id) },
        e.open ? { label: tr('Quitar la contraseña'), icon: 'key', action: () => removeItemPassword(this, id) } : null,
      ] },
      { label: tr('Más'), icon: 'menu', submenu: [
        { label: tr('Historial…'), icon: 'refs', action: () => showHistory(this.app, id) },
        { label: tr('Ver referencias'), icon: 'refs', action: () => this.app.showReferences(this.store.id, id) },
        { label: isTemplate(this.app, id) ? tr('Quitar de plantillas') : tr('Guardar como plantilla'), icon: 'copy', action: () => toggleTemplate(this.app, id) },
        { label: tr('Buscar y reemplazar…'), icon: 'replace', action: () => this.searchReplace(id) },
        { label: tr('Eliminar ítems completados'), icon: 'trash', disabled: !hasKids, action: () => this.deleteChecked(id) },
        { label: tr('Exportar…'), icon: 'export', action: () => this.app.exportDialog(this.store.doc, id) },
      ] },
    ];
    showMenu(items, rect, { side: 'left', onClose: () => { self && self.classList.remove('is-menuOpen'); nodeEl && nodeEl.classList.remove('is-menuTarget'); } });
  }

  deleteChecked(id) {
    const s = this.store;
    const del = [];
    for (const k of s.walk(id)) if (s.get(k) && s.get(k).checked) del.push(k);
    if (!del.length) { toast(tr('No hay ítems completados')); return; }
    this.op(() => this.topLevel(del).forEach(k => s.remove(k)));
    toast((del.length === 1 ? tr('1 ítem eliminado') : tr('{0} ítems eliminados', del.length)));
  }

  sortChildren(id, how) {
    const s = this.store;
    const kids = [...s.children(id)];
    const key = (k) => plain(s.get(k).content).toLowerCase();
    const dateOf = (k) => { const m = /!\((\d{4}-\d{2}-\d{2}[^)]*)\)/.exec(s.get(k).content); return m ? m[1] : '9999'; };
    let sorted;
    if (how === 'az') sorted = kids.sort((a, b) => key(a).localeCompare(key(b), 'es'));
    else if (how === 'za') sorted = kids.sort((a, b) => key(b).localeCompare(key(a), 'es'));
    else if (how === 'date') sorted = kids.sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
    else sorted = kids.sort((a, b) => (s.get(a).checked ? 1 : 0) - (s.get(b).checked ? 1 : 0));
    this.op(() => { s.kids.set(id, sorted); s.renumber(id); });
  }

  duplicate(ids) {
    const s = this.store;
    const tops = this.topLevel(expandGroups(s, ids)).filter(i => i !== this.rootId);
    if (!tops.length || blocked(this, [])) return;
    let last;
    const gmap = new Map();
    this.op(() => {
      const lastId = tops[tops.length - 1];
      let at = s.indexOf(lastId) + 1;
      const parent = s.parentOf(lastId);
      for (const id of tops) { last = s.insertTree(parent, at++, s.cloneTree(id, false, gmap)); }
    });
    this.drawGroupsSoon();
    if (last) this.edit(last.id, 'content', 'end');
  }

  copyLink(id) {
    const t = plain(this.store.get(id).content).replace(/[\[\]]/g, '').trim().slice(0, 120) || tr('ítem');
    const link = `[${t}](treedots://node/${id}?doc=${this.store.id})`;
    navigator.clipboard.writeText(link).then(() => toast(tr('Enlace copiado: pegalo en cualquier ítem')));
  }

  searchReplace(rootId) {
    const find = h('input', { class: 'Finder-input', placeholder: tr('Buscar') });
    const repl = h('input', { class: 'Finder-input', placeholder: tr('Reemplazar con') });
    const info = h('div', { style: { color: 'var(--muted)', fontSize: '13px' } });
    const count = () => {
      const q = find.value; if (!q) { info.textContent = ''; return 0; }
      let c = 0; for (const id of this.store.walk(rootId)) { const n = this.store.get(id); c += n.content.split(q).length - 1 + n.note.split(q).length - 1; }
      info.textContent = `${c} coincidencia${c === 1 ? '' : 's'}`; return c;
    };
    find.addEventListener('input', count);
    modal({
      title: tr('Buscar y reemplazar'), width: 460,
      body: h('div', {}, find, repl, info),
      buttons: [
        { label: tr('Cancelar') },
        { label: tr('Reemplazar todo'), primary: true, action: () => {
          const q = find.value; if (!q) return false;
          const c = count();
          this.op(() => { for (const id of [...this.store.walk(rootId)]) { const n = this.store.get(id); this.store.update(id, { content: n.content.split(q).join(repl.value), note: n.note.split(q).join(repl.value) }); } });
          toast((c === 1 ? tr('1 reemplazo') : tr('{0} reemplazos', c)));
        } },
      ],
    });
    setTimeout(() => find.focus(), 0);
  }

  // ---------------- Eventos ----------------

  bindEvents() {
    const doc = this.docEl;

    // Arrastrar el mouse de un ítem a otro selecciona ítems enteros (como en Dynalist)
    doc.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.shiftKey || e.target.closest('[data-action], .node-embed')) return;
      const startSelf = e.target.closest('.Node-self');
      if (!startSelf || !startSelf.closest('.Node')) return;
      const startId = startSelf.closest('.Node').dataset.id;
      if (startId === this.rootId) return;
      let selecting = false;
      const onMove = (ev) => {
        if (!(ev.buttons & 1)) { onUp(); return; }
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const overSelf = el && el.closest('.Node-self');
        const overNode = overSelf && overSelf.closest('.Node');
        if (!overNode || !doc.contains(overNode)) return;
        const overId = overNode.dataset.id;
        if (overId === this.rootId) return;
        if (!selecting && overId === startId) return;
        if (!selecting) { selecting = true; doc.classList.add('is-dragSelecting'); }
        window.getSelection().removeAllRanges();
        if (overId !== this.selFocus || !this.selection.length) this.setSelection(startId, overId);
        ev.preventDefault();
      };
      const onUp = () => {
        doc.classList.remove('is-dragSelecting');
        document.removeEventListener('mousemove', onMove, true);
        document.removeEventListener('mouseup', onUp, true);
      };
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('mouseup', onUp, true);
    }, true);

    doc.addEventListener('mousedown', (e) => {
      const t = e.target;
      const br = t.closest('.GroupBracket');
      if (br) {
        e.preventDefault(); e.stopPropagation();
        const gid = br.dataset.group;
        if (!this.store.get(gid)) return;
        if (t.closest('.GroupBracket-label')) groupMenu(this, gid, t.closest('.GroupBracket-label').getBoundingClientRect());
        else { this.exitEdit(); const m = groupMembers(this.store, gid); this.setSelection(m[0], m[m.length - 1]); }
        return;
      }
      if (t.closest('[contenteditable]') && t.closest('[contenteditable]').isContentEditable) return;
      const action = t.closest('[data-action]');
      const nodeEl = t.closest('.Node');
      if (!nodeEl) return;
      const id = nodeEl.dataset.id;
      if (action) {
        e.preventDefault();
        const a = action.dataset.action;
        if (a === 'bullet') this.startBulletDrag(e, id);
        else if (a === 'menu') this.openNodeMenu(id, action.getBoundingClientRect());
        else if (a === 'zoom') this.zoom(id);
        else if (a === 'check') this.toggleChecked([id]);
        else if (a === 'unseal') openItem(this, id);
        else if (a === 'seal') closeItem(this, id);
        return;
      }
      // spoiler: el primer clic lo muestra
      const spo = t.closest('.node-spoiler:not(.is-shown)');
      if (spo) { e.preventDefault(); spo.classList.add('is-shown'); return; }
      const spSelf = t.closest('.Node-self.is-spoiler:not(.is-revealed)');
      if (spSelf && !t.closest('.Node-bullet, .Node-controls, .Node-checkbox')) { e.preventDefault(); spSelf.classList.add('is-revealed'); return; }
      // Clicks en elementos interactivos del texto dibujado
      if (t.closest('.node-link')) { e.preventDefault(); return; }
      if (t.closest('.node-tag')) { e.preventDefault(); return; }
      if (t.closest('.node-bookdate')) { e.preventDefault(); return; }
      if (t.closest('.node-time')) { e.preventDefault(); return; }
      if (t.closest('.node-image')) { e.preventDefault(); return; }
      // audio y video: dejar que funcionen sus controles, sin entrar a editar
      if (t.closest('.node-embed audio, .node-embed video')) return;
      const fileEl = t.closest('.node-file, .node-embed-caption');
      if (fileEl) {
        e.preventDefault();
        const target = fileEl.classList.contains('node-file') ? fileEl : fileEl.closest('.node-embed');
        this.openFileMenu(target, fileEl.getBoundingClientRect());
        return;
      }
      if (t.closest('.node-embed')) { e.preventDefault(); return; }
      if (t.closest('.node-codeblock-copy, .node-codeblock-lang')) { e.preventDefault(); return; }
      if (e.shiftKey && this.editing) {
        // Shift+clic: seleccionar rango de ítems
        e.preventDefault();
        this.setSelection(this.editing.id, id);
        return;
      }
      const rendered = t.closest('.Node-renderedContent');
      const renderedNote = t.closest('.Node-renderedNote');
      if (rendered || renderedNote) {
        e.preventDefault();
        const x = e.clientX, y = e.clientY;
        this.edit(id, renderedNote ? 'note' : 'content', { x, y });
        return;
      }
      if (t.closest('.Node-contentContainer') || t.closest('.Node-self')) {
        e.preventDefault();
        this.edit(id, 'content', 'end');
      }
    });

    // Clic derecho sobre una imagen, un medio o un adjunto: sus opciones
    doc.addEventListener('contextmenu', (e) => {
      const tagEl = e.target.closest('.node-tag');
      if (tagEl && tagEl.dataset.tag && !tagEl.closest('[contenteditable="true"], [contenteditable="plaintext-only"]')) {
        e.preventDefault();
        this.app.tagMenu(tagEl.dataset.tag, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 });
        return;
      }
      const el = e.target.closest('.node-image, .node-embed, .node-file');
      if (!el || el.closest('[contenteditable="true"], [contenteditable="plaintext-only"]')) return;
      e.preventDefault();
      this.openFileMenu(el, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 });
    });

    // Vista previa de un adjunto (imagen o video) manteniendo Ctrl con el mouse encima
    let hoverChip = null;
    document.addEventListener('mousemove', (e) => { this.mouse = { x: e.clientX, y: e.clientY }; });
    // (también "↩ n": quién enlaza acá)
    const showPv = (c) => c.classList.contains('Backlinks') ? this.showBacklinkPreview(c) : this.showFilePreview(c);
    doc.addEventListener('mouseover', (e) => {
      hoverChip = e.target.closest('.node-file, .Backlinks');
      if (hoverChip && (e.ctrlKey || e.metaKey)) showPv(hoverChip);
    });
    doc.addEventListener('mouseout', (e) => {
      const c = e.target.closest('.node-file, .Backlinks');
      if (c && !c.contains(e.relatedTarget)) { hoverChip = null; this.hideFilePreview(); }
    });
    document.addEventListener('keydown', (e) => { if ((e.key === 'Control' || e.key === 'Meta') && hoverChip && hoverChip.isConnected) showPv(hoverChip); });
    document.addEventListener('keyup', (e) => { if (e.key === 'Control' || e.key === 'Meta') this.hideFilePreview(); });
    window.addEventListener('blur', () => this.hideFilePreview());

    doc.addEventListener('mouseover', (e) => { const b = e.target.closest && e.target.closest('.Node-bullet'); if (b) this.bulletTitle(b); });
    doc.addEventListener('click', (e) => {
      const t = e.target;
      const nodeEl = t.closest('.Node');
      if (!nodeEl) return;
      const id = nodeEl.dataset.id;
      const link = t.closest('.node-link');
      if (link) { if ((e.ctrlKey || e.metaKey) && this.app.peekLink(link.dataset.href || '')) return; this.app.openLink(link.dataset.href); return; }
      const tag = t.closest('.node-tag');
      // clic: página del tag; Alt+clic: filtrar este documento
      if (tag) { if (e.altKey) this.openSearch(tag.dataset.tag); else this.app.openTagPage(tag.dataset.tag); return; }
      const bd = t.closest('.node-bookdate');
      if (bd) { openChronology(this.app, bd.dataset.bd); return; }
      const todo = t.closest('.node-todo');
      if (todo) { this.todoMenu(id, todo.getBoundingClientRect()); return; }
      const time = t.closest('.node-time');
      if (time) { this.editDateToken(id, t.closest('.Node-renderedNote') ? 'note' : 'content', time.dataset.date); return; }
      const img = t.closest('.node-image');
      if (img) { lightbox(img.src); return; }
      const langEl = t.closest('.node-codeblock-lang');
      if (langEl) {
        const f = parseFence(this.value(id, 'content'));
        if (f) {
          this.openCodeLangMenu(langEl, f.lang, (l) => {
            const cur = parseFence(this.value(id, 'content'));
            if (!cur) return;
            this.op(() => this.setValue(id, 'content', fenceText(l, cur.code)), { render: false });
            this.refreshRendered(id);
          });
          return;
        }
      }
      const copy = t.closest('.node-codeblock-copy');
      if (copy) {
        const code = copy.parentElement.querySelector('code').textContent;
        navigator.clipboard.writeText(code).then(() => toast(tr('Código copiado')));
      }
    });

    // Clic en el espacio vacío debajo del último ítem: editar el último
    this.container.addEventListener('mousedown', (e) => {
      if (e.target !== this.container && e.target !== this.docEl && !e.target.classList.contains('Document-rootNode')) return;
      if (!this.store) return;
      const kids = this.store.children(this.rootId);
      const r = this.docEl.querySelector('.Document-children');
      if (!r || e.clientY < r.getBoundingClientRect().bottom) return;
      e.preventDefault();
      if (!kids.length) { this.addFirstChild(); return; }
      const v = this.visibleIds();
      const last = v[v.length - 1];
      const ln = this.store.get(last);
      if (ln && ln.content === '' && !this.store.hasChildren(last)) this.edit(last, 'content', 0);
      else this.edit(last, 'content', 'end');
    });

    doc.addEventListener('input', (e) => { if (this.editing && e.target === this.editing.el) this.onInput(); });
    // Todos los Enter los maneja onEditorKey. En WebView2 (Windows) el salto de línea nativo a veces llega igual
    // aunque el keydown se canceló, y terminaba en el ítem o la nota recién abiertos: se descarta siempre.
    doc.addEventListener('beforeinput', (e) => {
      if (!this.editing || e.target !== this.editing.el) return;
      if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') e.preventDefault();
    }, true);
    doc.addEventListener('paste', (e) => { if (this.editing) this.onPaste(e); });
    doc.addEventListener('focusout', (e) => {
      if (!this.editing || e.target !== this.editing.el) return;
      setTimeout(() => {
        if (!this.editing || document.activeElement === this.editing.el) return;
        if (isDatePickerOpen()) return;
        if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#layer')) return;
        this.exitEdit();
      }, 0);
    });
    doc.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    doc.addEventListener('drop', async (e) => {
      const files = [...e.dataTransfer.files];
      if (!files.length) return;
      e.preventDefault();
      const nodeEl = e.target.closest('.Node');
      if (nodeEl && (!this.editing || this.editing.id !== nodeEl.dataset.id)) this.edit(nodeEl.dataset.id, 'content', 'end');
      await this.insertFiles(files);
    });

    doc.addEventListener('keydown', (e) => this.onEditorKey(e));

    this.searchInput.addEventListener('input', () => {
      clearTimeout(this.filterTimer);
      this.filterTimer = setTimeout(() => this.applyFilter(this.searchInput.value), 120);
    });
    this.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); this.closeSearch(); const v = this.visibleIds(); if (v[1]) this.edit(v[1]); }
      else if (e.key === 'Enter' && mod(e)) { e.preventDefault(); this.app.itemFinder(this.searchInput.value); }
      else if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault(); const v = this.visibleIds().filter(id => id !== this.rootId);
        const first = v.find(id => { const n = this.store.get(id); const q = this.filter.toLowerCase(); return n && (n.content + n.note).toLowerCase().includes(q.split(/\s+/)[0] || ''); }) || v[0];
        if (first) this.edit(first, 'content', 'end');
      }
    });
    this.searchBar.querySelector('.DocumentSearchBar-close').addEventListener('click', () => this.closeSearch());
    this.searchBar.querySelector('.DocumentSearchBar-icon').innerHTML = icons.search;
  }

  onEditorKey(e) {
    const ed = this.editing;
    if (!ed || e.target !== ed.el) return;
    this.lastKey = e.key;
    const k = e.key;
    const ctrl = mod(e);
    const isTitle = ed.id === this.rootId;

    // Autocompletado abierto
    if (this.ac) {
      if (k === 'ArrowDown') { e.preventDefault(); this.acMove(1); return; }
      if (k === 'ArrowUp') { e.preventDefault(); this.acMove(-1); return; }
      if ((k === 'Enter' || k === 'Tab') && this.ac.items.length) { e.preventDefault(); this.acPick(); return; }
      if (k === 'Escape') { e.preventDefault(); this.closeAutocomplete(); return; }
    }

    if (ed.code && this.onCodeKey(e)) return;
    if (k === 'Enter' && e.shiftKey && ctrl) { e.preventDefault(); if (!isTitle || ed.field === 'note') this.insertAtCaret('\n'); return; }
    if (k === 'Enter' && e.shiftKey && !ctrl && !e.altKey) {
      // Alternar entre ítem y nota
      e.preventDefault();
      if (ed.id === this.store.id) return;
      if (ed.field === 'content') this.edit(ed.id, 'note', 'end');
      else { const id = ed.id; this.exitEdit(); this.edit(id, 'content', 'end'); }
      return;
    }
    if (k === 'Enter' && ctrl && !e.shiftKey) { e.preventDefault(); this.toggleChecked([ed.id]); return; }
    if (k === 'Enter' && !e.altKey) {
      if (ed.field === 'note') { e.preventDefault(); this.insertAtCaret('\n'); return; }
      // ```lenguaje solo en el ítem + Enter: abre el editor de código
      const whole = getText(ed.el);
      const fm = /^```([^\n`]*)$/.exec(whole.trim());
      if (fm && !isTitle && getCaret(ed.el).start >= whole.trimEnd().length) {
        e.preventDefault();
        const id = ed.id;
        this.store.checkpoint('op', null, this.focusInfo());
        this.exitEdit({ silent: true, save: false });
        this.setValue(id, 'content', fenceText(fm[1].trim(), ''));
        this.edit(id, 'content', 0);
        return;
      }
      // dentro de un bloque ``` sin cerrar, Enter agrega una línea
      const before = whole.slice(0, getCaret(ed.el).start);
      if ((before.match(/```/g) || []).length % 2 === 1) { e.preventDefault(); this.insertAtCaret('\n'); return; }
      e.preventDefault();
      this.splitAtCaret();
      return;
    }
    if (k === 'Tab') {
      e.preventDefault();
      if (ed.field === 'note' || isTitle) return;
      if (e.shiftKey) this.outdent(); else this.indent();
      return;
    }
    if (k === 'Escape') {
      e.preventDefault();
      if (isTitle) { this.exitEdit(); return; }
      const id = ed.id;
      this.exitEdit();
      this.setSelection(id, id);
      return;
    }
    if (k === 'Backspace' && ctrl && e.shiftKey) { e.preventDefault(); this.deleteItems([ed.id]); return; }
    if (k === 'Delete' && ctrl && e.shiftKey) { e.preventDefault(); this.mergeNext(); return; }
    if (k === 'Backspace' && !ctrl) {
      const c = getCaret(ed.el);
      if (c.collapsed && c.start === 0) {
        if (ed.field === 'note') {
          if (getText(ed.el) === '') { e.preventDefault(); const id = ed.id; this.exitEdit(); this.edit(id, 'content', 'end'); }
          return;
        }
        e.preventDefault();
        this.mergeWithPrevious();
      }
      return;
    }
    if (k === 'Delete' && !ctrl) {
      const c = getCaret(ed.el);
      if (c.collapsed && c.start === getText(ed.el).length && ed.field === 'content') { e.preventDefault(); this.mergeNext(); }
      return;
    }
    if (k === 'ArrowUp' && ctrl && !e.shiftKey && !e.altKey) { e.preventDefault(); this.swap(-1); return; }
    if (k === 'ArrowDown' && ctrl && !e.shiftKey && !e.altKey) { e.preventDefault(); this.swap(1); return; }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && e.shiftKey && !ctrl && !e.altKey) {
      const up = k === 'ArrowUp';
      const c = getCaret(ed.el);
      const len = getText(ed.el).length;
      const atEdge = up ? (c.start === 0 || isOnFirstLine(ed.el)) && (c.start === 0 || c.collapsed) : (c.end === len || isOnLastLine(ed.el)) && (c.end === len || c.collapsed);
      if (atEdge && !isTitle) {
        e.preventDefault();
        const id = ed.id;
        const target = up ? this.prevVisible(id) : this.nextVisible(id);
        this.setSelection(id, target && target !== this.rootId ? target : id);
      }
      return;
    }
    if (k === 'ArrowUp' && !e.shiftKey && !ctrl && !e.altKey) {
      if (isOnFirstLine(ed.el)) {
        const prev = ed.field === 'note' ? ed.id : this.prevVisible(ed.id);
        if (prev) {
          e.preventDefault();
          const r = caretRect();
          const x = r ? r.left : 0;
          if (ed.field === 'note') { const id = ed.id; this.exitEdit(); this.edit(id, 'content', 'end'); return; }
          this.exitEdit();
          const ps = this.selfOf(prev);
          const target = ps && ps.querySelector('.Node-renderedContent');
          if (target) { const tr = target.getBoundingClientRect(); this.edit(prev, 'content', { x, y: tr.bottom - 4 }); }
          else this.edit(prev, 'content', 'end');
        }
      }
      return;
    }
    if (k === 'ArrowDown' && !e.shiftKey && !ctrl && !e.altKey) {
      if (isOnLastLine(ed.el)) {
        const next = this.nextVisible(ed.id);
        if (next) {
          e.preventDefault();
          const r = caretRect();
          const x = r ? r.left : 0;
          this.exitEdit();
          const ns = this.selfOf(next);
          const target = ns && ns.querySelector('.Node-renderedContent');
          if (target) { const tr = target.getBoundingClientRect(); this.edit(next, 'content', { x, y: tr.top + 4 }); }
          else this.edit(next, 'content', 0);
        }
      }
      return;
    }
    if (k === 'ArrowLeft' && !e.shiftKey && !ctrl && !e.altKey) {
      const c = getCaret(ed.el);
      if (c.collapsed && c.start === 0 && ed.field === 'content') {
        const prev = this.prevVisible(ed.id);
        if (prev) { e.preventDefault(); this.edit(prev, 'content', 'end'); }
      }
      return;
    }
    if (k === 'ArrowRight' && !e.shiftKey && !ctrl && !e.altKey) {
      const c = getCaret(ed.el);
      if (c.collapsed && c.start === getText(ed.el).length && ed.field === 'content') {
        const next = this.nextVisible(ed.id);
        if (next) { e.preventDefault(); this.edit(next, 'content', 0); }
      }
      return;
    }
    if (ctrl && !e.altKey) {
      const key = k.length === 1 ? k.toLowerCase() : k;
      if (key === 'b' && !e.shiftKey) { e.preventDefault(); this.wrapSelection('**'); return; }
      if (key === 'i' && !e.shiftKey) { e.preventDefault(); this.wrapSelection('__'); return; }
      if (key === 'u' && !e.shiftKey) { e.preventDefault(); this.wrapSelection('=='); return; }
      if ((key === '`' || e.code === 'Backquote') && !e.shiftKey) { e.preventDefault(); this.wrapSelection('`'); return; }
      if (key === 'k' && !e.shiftKey) { e.preventDefault(); this.addLink(); return; }
      if (key === 'd' && !e.shiftKey) { e.preventDefault(); this.insertDate(); return; }
      if ((e.code === 'Period' || key === '.') && !e.shiftKey) { e.preventDefault(); this.toggleCollapse(ed.id); return; }
      if ((e.code === 'Period' || key === '>' || key === '.') && e.shiftKey) { e.preventDefault(); this.toggleCollapseAll(); return; }
      if ((e.code === 'BracketRight') && !e.shiftKey) { e.preventDefault(); if (!isTitle) this.zoom(ed.id); return; }
      if ((e.code === 'BracketLeft') && !e.shiftKey) { e.preventDefault(); this.zoomOut(); return; }
      if ((e.code === 'BracketRight') && e.shiftKey) { e.preventDefault(); this.zoomSibling(1); return; }
      if ((e.code === 'BracketLeft') && e.shiftKey) { e.preventDefault(); this.zoomSibling(-1); return; }
      if (key === 'c' && e.shiftKey) { e.preventDefault(); this.toggleCheckbox([ed.id]); return; }
      if (key === 'x' && e.shiftKey) { e.preventDefault(); this.toggleNumbered(isTitle ? this.zoomId : ed.id); return; }
      if (key === 'h' && e.shiftKey) { e.preventDefault(); this.cycleHeading([ed.id]); return; }
      if (key === 'l' && e.shiftKey) { e.preventDefault(); this.cycleColor([ed.id]); return; }
      if (key === 'a' && e.shiftKey) { e.preventDefault(); this.selectAll(); return; }
      if (key === 'a' && !e.shiftKey && !isTitle) {
        // Como en Dynalist: si todo el texto ya está seleccionado (o está vacío), Ctrl+A selecciona el ítem
        const c = getCaret(ed.el), len = getText(ed.el).length;
        if (len === 0 || (c.start === 0 && c.end === len)) { e.preventDefault(); const id = ed.id; this.setSelection(id, id); return; }
      }
      if (key === 'm' && e.shiftKey) { e.preventDefault(); if (!isTitle) this.app.moveTo([ed.id]); return; }
      if (key === 'Home') { e.preventDefault(); const v = this.visibleIds(); if (v[1]) this.edit(v[1], 'content', 0); return; }
      if (key === 'End') { e.preventDefault(); const v = this.visibleIds(); this.edit(v[v.length - 1], 'content', 'end'); return; }
    }
  }

  /** Teclas cuando hay ítems seleccionados (fuera de la edición). */
  showFilePreview(chip) {
    if (this.preview && this.preview.chip === chip) return;
    this.hideFilePreview();
    const name = chip.dataset.name || '', src = chip.dataset.src || '';
    const url = src.startsWith('tdimg:') ? api.imageUrl(src.slice(6)) : src;
    const kind = fileKind(name, 'file');
    let media;
    if (kind === 'image') media = h('img', { src: url, alt: name });
    else if (kind === 'video') { media = h('video', { src: url, muted: true, autoplay: true, loop: true }); media.muted = true; }
    else media = h('div', { class: 'FilePreview-none', text: tr('Sin vista previa para este tipo de archivo. Hacé clic para abrirlo.') });
    const box = h('div', { class: 'FilePreview' }, media, h('div', { class: 'FilePreview-name', text: name }));
    document.getElementById('layer').append(box);
    // como un tooltip: al lado del puntero del mouse
    const cr = chip.getBoundingClientRect();
    const m = this.mouse || { x: cr.left, y: cr.bottom };
    const place = () => {
      const b = box.getBoundingClientRect();
      let top = m.y + 16;
      if (top + b.height > innerHeight - 8) top = Math.max(8, m.y - b.height - 10);
      box.style.left = Math.max(8, Math.min(m.x + 12, innerWidth - b.width - 8)) + 'px';
      box.style.top = top + 'px';
    };
    place();
    if (media.tagName === 'IMG') media.addEventListener('load', place);
    if (media.tagName === 'VIDEO') media.addEventListener('loadedmetadata', place);
    this.preview = { chip, box };
  }

  backlinksSoon() {
    clearTimeout(this.blTimer);
    this.blTimer = setTimeout(() => this.drawBacklinks(), 200);
  }

  /** Contador "↩ n" al final de los ítems (y del título) que otros enlazan. Clic: quién los enlaza. */
  async drawBacklinks() {
    if (!this.store) return;
    const map = await this.app.backlinks();
    const seen = new Set();
    for (const [id, from] of map) {
      const node = this.nodeEls.get(id) || (id === this.zoomId || id === 'root' ? this.docEl.querySelector(`.Node[data-id="${CSS.escape(id)}"]`) : null);
      const self = node && node.querySelector(':scope > .Node-self');
      if (!self) continue;
      seen.add(self);
      let b = self.querySelector(':scope > .Backlinks');
      const txt = '↩ ' + from.length;
      if (!b) {
        b = h('span', { class: 'Backlinks', role: 'button', tabindex: '-1' });
        b.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
        b.addEventListener('click', (e) => { e.stopPropagation(); this.app.showBacklinks(b.dataset.target); });
        self.append(b);
      }
      if (b.textContent !== txt) b.textContent = txt;
      b.dataset.target = id;
      b.title = from.length === 1 ? tr('1 lugar enlaza acá. Clic: ver cuál. Ctrl: vista previa') : tr('{0} lugares enlazan acá. Clic: ver cuáles. Ctrl: vista previa', from.length);
    }
    this.docEl.querySelectorAll('.Backlinks').forEach(b => { if (!seen.has(b.parentElement)) b.remove(); });
  }

  /** Lista de lenguajes del bloque de código: se abre desde el chip, hacia adentro del bloque. */
  openCodeLangMenu(anchor, current, onPick) {
    this.closeCodeLangMenu();
    const common = ['python', 'javascript', 'typescript', 'rust', 'json', 'bash', 'html', 'css', 'sql', 'markdown', 'yaml', 'c', 'cpp', 'csharp', 'java', 'go', 'lua', 'php', 'ruby', 'xml'];
    const all = (window.hljs && window.hljs.listLanguages ? window.hljs.listLanguages() : []).slice().sort();
    // los últimos que usaste, primero
    const recent = (this.app.settings.codeLangRecent || []).filter(l => l === 'mermaid' || all.includes(l));
    const langs = [...new Set(['', ...recent, 'mermaid', ...common.filter(l => all.includes(l)), ...all.filter(l => !common.includes(l))])];
    const input = h('input', { class: 'CodeLangMenu-input', placeholder: tr('Buscar lenguaje…'), spellcheck: 'false' });
    const list = h('div', { class: 'CodeLangMenu-list', role: 'listbox' });
    const el = h('div', { class: 'Popup CodeLangMenu' }, h('div', { class: 'CodeLangMenu-search' }, input), list);
    let items = [], active = 0;
    const pick = (l) => {
      this.closeCodeLangMenu();
      if (l) this.app.setSetting('codeLangRecent', [l, ...(this.app.settings.codeLangRecent || []).filter(x => x !== l)].slice(0, 5));
      onPick(l);
    };
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      items = langs.filter(l => !q || (l || tr('Texto plano')).toLowerCase().includes(q));
      if (q && !items.includes(q) && /^[\w+#.-]+$/.test(q)) items.push(q);
      active = Math.max(0, items.indexOf(current));
      if (q) active = 0;
      list.textContent = '';
      items.slice(0, 200).forEach((l, i) => {
        const row = h('div', { class: 'CodeLangMenu-item' + (i === active ? ' is-active' : '') + (l === current ? ' is-current' : ''), role: 'option', text: l || tr('Texto plano') });
        row.addEventListener('mousedown', (e) => e.preventDefault());
        row.addEventListener('click', () => pick(l));
        list.append(row);
      });
      const a = list.children[active]; if (a) a.scrollIntoView({ block: 'nearest' });
    };
    const move = (d) => {
      const rows = list.children; if (!rows.length) return;
      rows[active] && rows[active].classList.remove('is-active');
      active = (active + d + rows.length) % rows.length;
      rows[active].classList.add('is-active'); rows[active].scrollIntoView({ block: 'nearest' });
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (items[active] !== undefined) pick(items[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeCodeLangMenu(); if (this.editing) this.editing.el.focus({ preventScroll: true }); }
    });
    draw();
    place(el, anchor.getBoundingClientRect(), { align: 'right' });
    this.codeLangMenu = el;
    const away = (e) => { if (!el.contains(e.target) && e.target !== anchor) this.closeCodeLangMenu(); };
    setTimeout(() => document.addEventListener('mousedown', away, true), 0);
    el._away = away;
    input.focus();
  }

  closeCodeLangMenu() {
    const el = this.codeLangMenu;
    if (!el) return;
    document.removeEventListener('mousedown', el._away, true);
    el.remove();
    this.codeLangMenu = null;
  }

  /** Ctrl con el mouse sobre "↩ n": los ítems que enlazan acá, como un tooltip. */
  async showBacklinkPreview(chip) {
    if (this.preview && this.preview.chip === chip) return;
    this.hideFilePreview();
    const id = chip.dataset.target;
    const isDoc = this.app.docs.some(d => d.id === id);
    const token = {};
    this.preview = { chip, box: h('div'), token };
    const hits = (await api.searchMany(`treedots://${isDoc ? 'doc' : 'node'}/${id}`).catch(() => [])).filter(r => r.node_id !== id);
    if (!this.preview || this.preview.token !== token) return;
    const list = h('div', { class: 'BacklinkPreview-list' }, ...hits.slice(0, 6).map(r => h('div', { class: 'BacklinkPreview-item' },
      h('div', { class: 'BacklinkPreview-doc', text: r.doc_title || tr('Sin título') }),
      h('div', { class: 'BacklinkPreview-text', html: render(r.content.split('\n')[0], this.imageCtx()) }))));
    const more = hits.length > 6 ? h('div', { class: 'FilePreview-name', text: tr('y {0} más: clic para ver todos', hits.length - 6) }) : null;
    const box = h('div', { class: 'FilePreview BacklinkPreview' }, hits.length ? list : h('div', { class: 'FilePreview-none', text: tr('Nadie enlaza acá todavía') }), more);
    document.getElementById('layer').append(box);
    const m = this.mouse || { x: chip.getBoundingClientRect().left, y: chip.getBoundingClientRect().bottom };
    const b = box.getBoundingClientRect();
    let top = m.y + 16;
    if (top + b.height > innerHeight - 8) top = Math.max(8, m.y - b.height - 10);
    box.style.left = Math.max(8, Math.min(m.x + 12, innerWidth - b.width - 8)) + 'px';
    box.style.top = top + 'px';
    this.preview = { chip, box, token };
  }

  hideFilePreview() {
    if (!this.preview) return;
    this.preview.box.remove();
    this.preview = null;
  }

  /** Teclas del editor de código. Devuelve true si la tecla ya se manejó. */
  onCodeKey(e) {
    const ed = this.editing;
    const k = e.key;
    const ctrl = mod(e);
    const text = getText(ed.el);
    const c = getCaret(ed.el);
    const lineStart = text.lastIndexOf('\n', c.start - 1) + 1;
    // ↓ en la última línea: al ítem siguiente (si no hay, uno nuevo). ↑ en la primera: al anterior.
    if ((k === 'ArrowDown' || k === 'ArrowUp') && !ctrl && !e.shiftKey && !e.altKey && c.collapsed) {
      const down = k === 'ArrowDown';
      if (down ? text.indexOf('\n', c.start) === -1 : text.lastIndexOf('\n', c.start - 1) === -1) {
        e.preventDefault();
        const id = ed.id;
        const target = down ? this.nextVisible(id) : this.prevVisible(id);
        if (target && target !== this.rootId) { this.edit(target, 'content', down ? 0 : 'end'); return true; }
        if (!down) return true;
        const s = this.store, n = s.get(id);
        const parent = n.parent_id;
        const nn = this.op(() => s.create(parent, s.children(parent).indexOf(id) + 1, {}));
        this.edit(nn.id, 'content', 0);
        return true;
      }
    }
    if (k === 'Enter' && !ctrl && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      const indent = /^[ \t]*/.exec(text.slice(lineStart))[0];
      this.insertAtCaret('\n' + indent.slice(0, Math.max(0, c.start - lineStart)));
      return true;
    }
    if (k === 'Tab' && !ctrl && !e.altKey) {
      e.preventDefault();
      if (!e.shiftKey) { this.insertAtCaret('  '); return true; }
      const sp = /^ {1,2}|^\t/.exec(text.slice(lineStart));
      if (sp) {
        const n = sp[0].length;
        this.store.checkpoint('op', null, this.focusInfo());
        this.setEditorText(ed.el, text.slice(0, lineStart) + text.slice(lineStart + n));
        setCaret(ed.el, Math.max(lineStart, c.start - n), Math.max(lineStart, c.end - n));
        this.onInput();
      }
      return true;
    }
    if (k === 'Backspace' && !ctrl && c.collapsed && c.start === 0) {
      e.preventDefault();
      if (text === '') {
        // editor vacío + Backspace: vuelve a ser texto normal ("```lenguaje")
        const id = ed.id, lang = ed.code.lang;
        this.store.checkpoint('op', null, this.focusInfo());
        this.exitEdit({ silent: true, save: false });
        this.setValue(id, 'content', '```' + lang);
        this.refreshRendered(id);
        this.edit(id, 'content', 'end');
      }
      return true;
    }
    if (k === 'Delete' && !ctrl && c.collapsed && c.start === text.length) { e.preventDefault(); return true; }
    return false;
  }

  onSelectionKey(e) {
    if (!this.selection.length) return false;
    const k = e.key;
    const ctrl = mod(e);
    const ids = this.selection.slice();
    if (k === 'Escape') { e.preventDefault(); const f = this.selFocus; this.clearSelection(); if (f) this.edit(f, 'content', 'end'); return true; }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && e.shiftKey && !ctrl) {
      e.preventDefault();
      const target = k === 'ArrowUp' ? this.prevVisible(this.selFocus) : this.nextVisible(this.selFocus);
      if (target && target !== this.rootId) this.setSelection(this.selAnchor, target);
      return true;
    }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && ctrl) { e.preventDefault(); this.swap(k === 'ArrowUp' ? -1 : 1); this.setSelection(this.selAnchor, this.selFocus); return true; }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      const order = this.visibleIds();
      const target = k === 'ArrowUp' ? ids[0] : ids[ids.length - 1];
      this.clearSelection();
      this.edit(target, 'content', 'end');
      void order;
      return true;
    }
    if (k === 'Enter' && !ctrl) { e.preventDefault(); const f = this.selFocus; this.clearSelection(); this.edit(f, 'content', 'end'); return true; }
    if (k === 'Tab') { e.preventDefault(); const a = this.selAnchor, f = this.selFocus; if (e.shiftKey) this.outdent(ids); else this.indent(ids); this.setSelection(a, f); return true; }
    if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); this.deleteItems(ids); return true; }
    if (k === 'Enter' && ctrl) { e.preventDefault(); this.toggleChecked(ids); this.applySelectionClasses(); return true; }
    if (ctrl) {
      const key = k.toLowerCase();
      if (key === 'c' && !e.shiftKey) { e.preventDefault(); this.copySelection(false); return true; }
      if (key === 'x' && !e.shiftKey) { e.preventDefault(); this.copySelection(true); return true; }
      if (key === 'c' && e.shiftKey) { e.preventDefault(); this.toggleCheckbox(ids); this.applySelectionClasses(); return true; }
      if (key === 'h' && e.shiftKey) { e.preventDefault(); this.cycleHeading(ids); this.applySelectionClasses(); return true; }
      if (key === 'l' && e.shiftKey) { e.preventDefault(); this.cycleColor(ids); this.applySelectionClasses(); return true; }
      if (key === 'a') { e.preventDefault(); this.selectAll(); return true; }
      if (key === 'm' && e.shiftKey) { e.preventDefault(); this.app.moveTo(ids); return true; }
      if (e.code === 'Period' && !e.shiftKey) { e.preventDefault(); ids.forEach(id => this.toggleCollapse(id)); this.applySelectionClasses(); return true; }
    }
    return false;
  }

  // ---------------- Arrastrar ítems desde el punto ----------------

  startBulletDrag(e, id) {
    const startX = e.clientX, startY = e.clientY;
    let dragging = false;
    let indicator = null;
    let drop = null;
    const nodeEl = this.elOf(id);
    const onMove = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) {
        dragging = true;
        this.exitEdit();
        nodeEl.classList.add('is-dragging');
        indicator = h('div', { class: 'Node-dropIndicator' });
        document.body.append(indicator);
      }
      if (!dragging) return;
      drop = null;
      indicator.style.display = 'none';
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const tSelf = under && under.closest('.Node-self');
      const tNode = tSelf && tSelf.parentElement;
      if (!tNode || !tNode.dataset.id || tNode.classList.contains('is-title')) return;
      const tid = tNode.dataset.id;
      if (tid === id || this.store.isDescendant(tid, id)) return;
      const r = tSelf.getBoundingClientRect();
      const cc = tSelf.querySelector('.Node-contentContainer').getBoundingClientRect();
      const lower = ev.clientY > r.top + r.height / 2;
      let mode = lower ? 'after' : 'before';
      if (lower && ev.clientX > cc.left + 30) mode = 'child';
      if (lower && this.store.hasChildren(tid) && !this.store.get(tid).collapsed) mode = 'child';
      drop = { tid, mode };
      const left = mode === 'child' ? cc.left + 26 : cc.left - 4;
      indicator.style.display = 'block';
      indicator.style.left = left + 'px';
      indicator.style.width = Math.max(60, r.right - left) + 'px';
      indicator.style.top = (mode === 'before' ? r.top - 1 : r.bottom - 1) + 'px';
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (indicator) indicator.remove();
      nodeEl.classList.remove('is-dragging');
      if (!dragging) {
        // Como en Dynalist: sobre un ítem con hijos el punto es −/+ (colapsar); si no, hace zoom
        if (this.store.hasChildren(id)) this.toggleCollapse(id); else this.zoom(id);
        return;
      }
      if (!drop) return;
      const s = this.store;
      const ids = this.topLevel(expandGroups(s, this.selection.includes(id) ? this.topLevel(this.selection) : [id]));
      if (ids.some(x => x === drop.tid || s.isDescendant(drop.tid, x))) return;
      if (blocked(this, drop.mode === 'child' ? [...ids, drop.tid] : ids)) return;
      this.op(() => {
        if (drop.mode === 'child') {
          if (s.get(drop.tid).collapsed) s.update(drop.tid, { collapsed: false });
          ids.forEach((x, i) => s.move(x, drop.tid, i));
        } else {
          const parent = s.parentOf(drop.tid);
          ids.forEach((x) => {
            const at = s.indexOf(drop.tid) + (drop.mode === 'after' ? 1 : 0);
            s.move(x, parent, at);
            if (drop.mode === 'after') drop.tid = x;
          });
        }
      });
      this.clearSelection();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  // ---------------- Deshacer ----------------

  undo() {
    const f = this.store.undo(this.focusInfo());
    this.exitEdit({ silent: true });
    this.renderAll();
    if (this.app.pdfPanel) this.app.pdfPanel.refreshSoon();
    if (f && this.selfOf(f.id)) this.edit(f.id, f.field, f.caret);
  }

  redo() {
    const f = this.store.redo(this.focusInfo());
    this.exitEdit({ silent: true });
    this.renderAll();
    if (this.app.pdfPanel) this.app.pdfPanel.refreshSoon();
    if (f && this.selfOf(f.id)) this.edit(f.id, f.field, f.caret);
  }

  // ---------------- Estadísticas ----------------

  stats() {
    const s = this.store;
    if (!s) return null;
    let items = 0, wItems = 0, wNotes = 0, tasks = 0, done = 0;
    const wc = (t) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;
    for (const id of s.walk(this.rootId)) {
      const n = s.get(id);
      items++;
      wItems += wc(plain(n.content));
      if (n.note) wNotes += wc(plain(n.note));
      if (n.checkbox) { tasks++; if (n.checked) done++; }
    }
    return { items, wItems, wNotes, words: wItems + wNotes, tasks, done };
  }

  collectTags(into = new Map()) {
    if (!this.store) return into;
    for (const n of this.store.nodes.values()) { extractTags(n.content, into); extractTags(n.note, into); }
    return into;
  }
}

export { getText, esc };
