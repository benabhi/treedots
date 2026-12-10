// Anotación de PDFs: el PDF se abre en un panel a la derecha y las notas quedan como hijos del ítem que lo tiene.
// Resaltar texto crea un ítem con la cita y un enlace al lugar del PDF; Alt+arrastrar (o el botón
// "Recortar") guarda un recorte como imagen. Los ítems son ítems comunes: se enlazan con [[ desde
// cualquier documento. Clic en el enlace abre el PDF en ese lugar; clic en el resaltado va al ítem.
import { api } from './api.js';
import { h, toast, showMenu } from './ui.js';
import { uid } from './store.js';
import { icons } from './icons.js';
import { t as tr } from './i18n.js';
import { FindBar, findAll, renderCitas, citaLabel, addCitaNote, exportCitas } from './reader.js';

// [clave, nombre, color de etiqueta del ítem (1-6)]
export const PDF_COLORS = [
  ['yellow', tr('Amarillo'), 3],
  ['green', tr('Verde'), 4],
  ['blue', tr('Azul'), 5],
  ['red', tr('Rosa'), 1],
  ['purple', tr('Violeta'), 6],
];

let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../vendor/pdfjs/pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return lib;
    });
    pdfjsPromise.catch(() => { pdfjsPromise = null; });
  }
  return pdfjsPromise;
}

export function pdfLink(fileId, ann, page) {
  const q = [ann ? `ann=${ann}` : '', page ? `page=${page}` : ''].filter(Boolean).join('&');
  return `treedots://pdf/${fileId}${q ? '?' + q : ''}`;
}

export function parsePdfLink(href) {
  const m = /^treedots:\/\/pdf\/([^?#\s]+)(?:\?([^#\s]*))?/.exec(href || '');
  if (!m) return null;
  const q = new URLSearchParams(m[2] || '');
  return { fileId: m[1], ann: q.get('ann') || null, page: Number(q.get('page')) || null };
}

/**
 * Dónde van las notas nuevas de un libro: debajo del ítem que lo tiene, salvo que estés con zoom en
 * otra rama: entonces van ahí, para que se vean sin salir del zoom.
 */
export function notesParent(app, anchor) {
  const s = app.store, out = app.outline;
  const zoom = out.rootId && out.rootId !== s.id && s.get(out.rootId) ? out.rootId : null;
  if (anchor && s.get(anchor) && (!zoom || anchor === zoom || s.ancestors(anchor).includes(zoom))) return anchor;
  return zoom || (anchor && s.get(anchor) ? anchor : s.id);
}

/**
 * Crea el ítem de una cita o nota de un libro. Si el cursor quedó en un ítem vacío, la escribe ahí
 * (así elegís de antemano dónde va); si no, va a notesParent.
 */
export function placeNote(app, anchor, content, color) {
  const s = app.store, out = app.outline;
  const last = out.editing ? { id: out.editing.id, doc: s.id, field: out.editing.field } : out.lastEdited;
  if (out.editing) out.exitEdit();
  out.lastEdited = null;
  const empty = last && last.doc === s.id && last.field !== 'note' && last.id !== s.id && s.get(last.id) && !(s.get(last.id).content || '').trim() ? last.id : null;
  if (empty) { out.op(() => s.update(empty, { content, color })); return s.get(empty); }
  const parent = notesParent(app, anchor);
  return out.op(() => {
    if (parent !== s.id && s.get(parent).collapsed) s.update(parent, { collapsed: false });
    return s.create(parent, -1, { content, color });
  });
}

const notesMap = (app) => app.settings.pdfNotes || {};

/** Recuerda en qué ítem está el PDF: las notas se crean como hijos de ese ítem. */
export function rememberAnchor(app, fileId, anchor, name) {
  const map = { ...notesMap(app) };
  const cur = map[fileId] || {};
  const next = { doc: anchor ? anchor.doc : cur.doc, node: anchor ? anchor.node : cur.node, name: name || cur.name };
  if (next.doc !== cur.doc || next.node !== cur.node || next.name !== cur.name) { map[fileId] = next; app.setSetting('pdfNotes', map); }
  return next;
}

/**
 * Abre el PDF para anotar en el panel de la derecha.
 * anchor: { doc, node } del ítem que tiene el PDF (ahí van las notas).
 */
export async function openPdf(app, fileId, name, { ann = null, page = null, anchor = null } = {}) {
  const info = rememberAnchor(app, fileId, anchor, name);
  name = name || info.name || 'PDF';
  if (app.pdfPanel && app.pdfPanel.fileId === fileId) {
    app.pdfPanel.goTo({ ann, page });
    return app.pdfPanel;
  }
  if (app.pdfPanel) app.pdfPanel.close();
  app.closePeek && app.closePeek(true);
  const panel = new PdfPanel(app, fileId, name);
  app.pdfPanel = panel;
  await panel.load();
  panel.goTo({ ann, page });
  return panel;
}

/** Ítem que tiene el archivo (donde van las notas); si no está, el primero del documento que lo nombre. */
export async function findAnchor(app, fileId) {
  const info = notesMap(app)[fileId] || {};
  if (info.doc && (!app.store || app.store.id !== info.doc) && app.docs.find(d => d.id === info.doc)) await app.openDoc(info.doc);
  const s = app.store;
  if (!s) return null;
  if (info.node && s.get(info.node)) return info.node;
  for (const n of s.nodes.values()) if ((n.content + n.note).includes('tdimg:' + fileId)) { rememberAnchor(app, fileId, { doc: s.id, node: n.id }); return n.id; }
  return null;
}

/** Clic en un enlace treedots://pdf/…: abre el PDF en ese lugar sin cambiar el documento abierto. */
export function openPdfLink(app, href) {
  const l = parsePdfLink(href);
  if (!l) return false;
  openPdf(app, l.fileId, null, { ann: l.ann, page: l.page })
    .catch(e => toast(tr('No se pudo abrir el PDF: ') + e));
  return true;
}

class PdfPanel {
  constructor(app, fileId, name) {
    this.app = app; this.fileId = fileId; this.name = name;
    this.zoom = 1; this.pages = []; this.anns = []; this.area = false;
    const s = app.settings;
    this.title = h('span', { class: 'PdfPanel-title', text: name, title: name });
    this.pageInfo = h('span', { class: 'PdfPanel-page' });
    const btn = (icon, title, fn, text) => h('button', { class: 'PdfPanel-btn', title, onclick: fn, html: (icons[icon] || '') + (text ? `<span>${text}</span>` : '') });
    this.linkBtn = btn('link', tr('Crear un ítem con un enlace a la página que estás viendo'), () => this.linkPage(this.currentPage()), tr('Enlazar página'));
    this.areaBtn = btn('image', tr('Recortar un área como imagen (o Alt + arrastrar)'), () => this.setArea(!this.area), tr('Recortar'));
    this.body = h('div', { class: 'PdfPanel-pages', tabIndex: -1 });
    // buscar dentro del PDF (Ctrl+F con el PDF enfocado)
    this.findBar = new FindBar({ onSearch: (q, o) => this.search(q, o), onMove: (d) => this.findMove(d), onClose: () => this.body.focus() });
    // pestañas: las páginas o la lista de citas
    this.citasHidden = new Set();
    this.citas = h('div', { class: 'Citas u-hidden' });
    this.tabPages = h('span', { class: 'ReaderTabs-tab is-active', text: tr('Páginas'), onclick: () => this.showTab('pages') });
    this.tabCitas = h('span', { class: 'ReaderTabs-tab', text: tr('Citas'), onclick: () => this.showTab('citas') });
    this.el = h('aside', { class: 'PdfPanel' },
      h('div', { class: 'PdfPanel-resizer', title: tr('Arrastrá para cambiar el ancho') }),
      h('div', { class: 'PdfPanel-header' }, this.title, this.pageInfo,
        h('span', { class: 'PdfPanel-tools' },
          btn('search', tr('Buscar en el PDF (Ctrl+F)'), () => this.openFind()),
          btn('', tr('Alejar'), () => this.setZoom(this.zoom / 1.15), '−'),
          btn('', tr('Acercar'), () => this.setZoom(this.zoom * 1.15), '+'),
          this.linkBtn, this.areaBtn,
          h('span', { class: 'PdfPanel-close', text: '×', title: tr('Cerrar el PDF (Esc)'), onclick: () => this.close() }))),
      h('div', { class: 'ReaderTabs' }, this.tabPages, this.tabCitas),
      this.findBar.el,
      this.body, this.citas);
    this.el.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); this.openFind(); }
      else if (e.key === 'Escape' && this.findBar.isOpen) { e.preventDefault(); e.stopPropagation(); this.findBar.close(); }
    });
    this.body.addEventListener('mousedown', () => { if (!this.body.contains(document.activeElement)) this.body.focus({ preventScroll: true }); });
    this.el.style.width = Math.max(320, Math.min(window.innerWidth - 360, s.pdfWidth || Math.round(window.innerWidth * 0.48))) + 'px';
    document.getElementById('app').append(this.el);
    document.body.classList.add('has-pdf');
    this.bindResize();
    this.bindMouse();
    this.observer = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) this.renderPage(Number(e.target.dataset.page));
    }, { root: this.body, rootMargin: '600px 0px' });
    this.body.addEventListener('scroll', () => this.updatePageInfo(), { passive: true });
  }

  async load() {
    this.body.append(h('div', { class: 'PdfPanel-msg', text: tr('Abriendo el PDF…') }));
    try {
      const lib = await loadPdfjs();
      this.lib = lib;
      const res = await fetch(api.imageUrl(this.fileId));
      if (!res.ok) throw new Error(tr('no se encontró el archivo'));
      const data = new Uint8Array(await res.arrayBuffer());
      const base = new URL('../vendor/pdfjs/', import.meta.url).href;
      this.task = lib.getDocument({ data, cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', isEvalSupported: false });
      this.doc = await this.task.promise;
    } catch (e) {
      this.body.textContent = '';
      this.body.append(h('div', { class: 'PdfPanel-msg', text: tr('No se pudo abrir el PDF: ') + (e && e.message || e) }));
      throw e;
    }
    this.anns = await api.pdfAnnotations(this.fileId).catch(() => []);
    const first = await this.doc.getPage(1);
    this.baseSize = first.getViewport({ scale: 1 });
    this.body.textContent = '';
    for (let i = 1; i <= this.doc.numPages; i++) {
      const p = { n: i, el: h('div', { class: 'PdfPage', 'data-page': i }), rendered: 0, size: i === 1 ? this.baseSize : null };
      p.el.append(h('div', { class: 'PdfPage-num', text: String(i) }));
      this.pages.push(p);
      this.body.append(p.el);
    }
    this.layout();
    this.pages.forEach(p => this.observer.observe(p.el));
    this.updatePageInfo();
    this.updateCitas();
  }

  scale() { return ((this.body.clientWidth || 600) - 28) / this.baseSize.width * this.zoom; }

  /** Tamaño de las páginas según el zoom (las no dibujadas usan el tamaño de la primera). */
  layout() {
    const sc = this.scale();
    for (const p of this.pages) {
      const sz = p.size || this.baseSize;
      p.el.style.width = Math.floor(sz.width * sc) + 'px';
      p.el.style.height = Math.floor(sz.height * sc) + 'px';
      if (p.rendered && p.rendered !== sc) p.rendered = -1;
    }
    for (const p of this.pages) if (p.rendered === -1 && this.isNear(p)) this.renderPage(p.n);
  }

  isNear(p) {
    const r = p.el.getBoundingClientRect(), b = this.body.getBoundingClientRect();
    return r.bottom > b.top - 600 && r.top < b.bottom + 600;
  }

  async renderPage(n) {
    const p = this.pages[n - 1];
    const sc = this.scale();
    if (!p || p.rendered === sc || p.busy) return;
    p.busy = true;
    try {
      const page = await this.doc.getPage(n);
      const vp = page.getViewport({ scale: sc });
      p.size = page.getViewport({ scale: 1 });
      p.el.style.width = Math.floor(vp.width) + 'px';
      p.el.style.height = Math.floor(vp.height) + 'px';
      const ratio = window.devicePixelRatio || 1;
      const canvas = h('canvas', { class: 'PdfPage-canvas' });
      canvas.width = Math.floor(vp.width * ratio); canvas.height = Math.floor(vp.height * ratio);
      canvas.style.width = Math.floor(vp.width) + 'px'; canvas.style.height = Math.floor(vp.height) + 'px';
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, canvas, viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null }).promise;
      const text = h('div', { class: 'textLayer' });
      p.el.style.setProperty('--scale-factor', sc);
      p.el.style.setProperty('--total-scale-factor', sc);
      p.el.style.setProperty('--scale-round-x', '1px');
      p.el.style.setProperty('--scale-round-y', '1px');
      const tl = new this.lib.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport: vp });
      text.style.width = Math.floor(vp.width) + 'px'; text.style.height = Math.floor(vp.height) + 'px';
      await tl.render();
      const hl = h('div', { class: 'PdfPage-hl' });
      p.el.querySelectorAll('canvas, .textLayer, .PdfPage-hl').forEach(x => x.remove());
      p.el.prepend(canvas);
      p.el.append(hl, text);
      p.hl = hl;
      p.rendered = sc;
      this.drawHighlights(p);
      this.drawFind(p);
      if (this.pendingFlash && this.pendingFlash.page === n) { const f = this.pendingFlash; this.pendingFlash = null; this.flash(f.ann); }
    } catch (e) {
      if (!(e && e.name === 'RenderingCancelledException')) console.warn('pdf:', e);
    } finally {
      p.busy = false;
      if (p.rendered !== this.scale() && this.isNear(p)) setTimeout(() => this.renderPage(n), 0);
    }
  }

  /** Anotaciones visibles: las de ítems borrados no se muestran (vuelven con Ctrl+Z). */
  visibleAnns() {
    return this.anns.filter((a) => {
      const st = this.app.stores && this.app.stores.get(a.doc_id);
      return !st || !!st.get(a.node_id);
    });
  }

  drawHighlights(p) {
    if (!p.hl) return;
    p.hl.textContent = '';
    for (const a of this.visibleAnns()) {
      if (a.page !== p.n || a.kind === 'page') continue;
      let rects = [];
      try { rects = JSON.parse(a.rects); } catch { /* nada */ }
      for (const [x, y, w, hh] of rects) {
        p.hl.append(h('div', {
          class: `PdfHl is-${a.kind === 'area' ? 'area' : 'text'} c-${a.color || 'yellow'}`, 'data-ann': a.id,
          style: { left: (x * 100) + '%', top: (y * 100) + '%', width: (w * 100) + '%', height: (hh * 100) + '%' },
        }));
      }
    }
  }

  refresh() { for (const p of this.pages) this.drawHighlights(p); this.updateCitas(); }

  // ---------------- Buscar dentro del PDF ----------------

  openFind() {
    if (this.tab !== 'pages') this.showTab('pages');
    const sel = window.getSelection();
    const pre = sel && !sel.isCollapsed && this.body.contains(sel.anchorNode) ? sel.toString().trim().slice(0, 80) : '';
    this.findBar.open(pre);
  }

  /** Texto de una página y dónde empieza cada trozo (para ubicar las coincidencias en la capa de texto). */
  async pageText(n) {
    this.texts = this.texts || [];
    if (this.texts[n]) return this.texts[n];
    const page = await this.doc.getPage(n);
    const tc = await page.getTextContent();
    let text = '';
    const items = [];
    for (const it of tc.items) {
      if (typeof it.str !== 'string') continue;
      if (it.str) { items.push({ start: text.length, str: it.str }); text += it.str; }
      if (it.hasEOL && text && !/\s$/.test(text)) text += ' ';
    }
    return (this.texts[n] = { text, items });
  }

  async search(q, opts) {
    const token = (this.findToken = (this.findToken || 0) + 1);
    this.find = { q, opts, matches: [], cur: 0 };
    this.pages.forEach(p => this.drawFind(p));
    if (!q) { this.findBar.setCount(0, 0); return; }
    const startPage = this.currentPage();
    let first = true;
    for (let n = 1; n <= this.pages.length; n++) {
      const t = await this.pageText(n);
      if (token !== this.findToken) return;
      for (const [s, e] of findAll(t.text, q, opts)) this.find.matches.push({ page: n, s, e });
      if (this.find.matches.length && first) {
        // ir a la primera desde la página actual en cuanto aparece
        const i = this.find.matches.findIndex(m => m.page >= startPage);
        if (i >= 0) { first = false; this.find.cur = i; this.showMatch(); }
      }
      if (n % 20 === 0) this.findBar.setCount(this.find.cur, this.find.matches.length, true);
    }
    if (first && this.find.matches.length) { this.find.cur = 0; this.showMatch(); }
    this.findBar.setCount(this.find.cur, this.find.matches.length);
    this.pages.forEach(p => this.drawFind(p));
  }

  findMove(d) {
    const f = this.find;
    if (!f || !f.matches.length) return;
    f.cur = (f.cur + d + f.matches.length) % f.matches.length;
    this.showMatch();
    this.findBar.setCount(f.cur, f.matches.length);
  }

  currentPage() {
    const top = this.body.getBoundingClientRect().top + 40;
    let cur = 1;
    for (const p of this.pages) { if (p.el.getBoundingClientRect().top <= top) cur = p.n; else break; }
    return cur;
  }

  showMatch() {
    const f = this.find, m = f && f.matches[f.cur];
    if (!m) return;
    const p = this.pages[m.page - 1];
    this.pages.forEach(x => { if (x.findEl) this.drawFind(x); });
    if (p.rendered > 0) { this.drawFind(p); this.scrollToCurrent(p); }
    else { this.body.scrollTop = p.el.offsetTop - this.body.offsetTop - 8; this.pendingFind = m.page; }
  }

  scrollToCurrent(p) {
    const cur = p.findEl && p.findEl.querySelector('.PdfFind-hit.is-current');
    if (!cur) return;
    const b = this.body.getBoundingClientRect(), r = cur.getBoundingClientRect();
    if (r.top < b.top + 30 || r.bottom > b.bottom - 30) this.body.scrollTop += r.top - b.top - b.height / 3;
  }

  /** Marca las coincidencias de la página (usa la capa de texto para saber dónde están). */
  drawFind(p) {
    if (p.findEl) { p.findEl.remove(); p.findEl = null; }
    const f = this.find;
    if (!f || !f.q || !p.rendered || p.rendered < 0 || !this.texts || !this.texts[p.n]) return;
    const ms = f.matches.map((m, i) => ({ ...m, i })).filter(m => m.page === p.n);
    if (!ms.length) return;
    const t = this.texts[p.n];
    // los spans de la capa de texto van en el mismo orden que los trozos no vacíos
    const spans = [...p.el.querySelectorAll('.textLayer span')].filter(sp => sp.firstChild && sp.firstChild.nodeType === 3 && sp.childNodes.length === 1);
    const map = [];
    let j = 0;
    for (const it of t.items) {
      while (j < spans.length && spans[j].textContent !== it.str) j++;
      map.push(j < spans.length ? spans[j++] : null);
    }
    const pr = p.el.getBoundingClientRect();
    const layer = h('div', { class: 'PdfFind' });
    for (const m of ms) {
      t.items.forEach((it, k) => {
        const a = Math.max(m.s, it.start), b = Math.min(m.e, it.start + it.str.length);
        const sp = map[k];
        if (a >= b || !sp) return;
        const r = document.createRange();
        r.setStart(sp.firstChild, a - it.start); r.setEnd(sp.firstChild, b - it.start);
        for (const rr of r.getClientRects()) {
          layer.append(h('div', { class: 'PdfFind-hit' + (m.i === f.cur ? ' is-current' : ''), style: {
            left: ((rr.left - pr.left) / pr.width * 100) + '%', top: ((rr.top - pr.top) / pr.height * 100) + '%',
            width: (rr.width / pr.width * 100) + '%', height: (rr.height / pr.height * 100) + '%' } }));
        }
      });
    }
    p.el.append(layer);
    p.findEl = layer;
    if (this.pendingFind === p.n) { this.pendingFind = null; this.scrollToCurrent(p); }
  }

  // ---------------- Citas por página ----------------

  showTab(tab) {
    this.tab = tab;
    this.tabPages.classList.toggle('is-active', tab === 'pages');
    this.tabCitas.classList.toggle('is-active', tab === 'citas');
    this.body.classList.toggle('u-hidden', tab !== 'pages');
    this.citas.classList.toggle('u-hidden', tab !== 'citas');
    if (tab === 'citas') { this.findBar.close(); this.updateCitas(); }
    else this.layout();
  }

  updateCitas() {
    const anns = this.visibleAnns();
    this.tabCitas.textContent = anns.length ? tr('Citas ({0})', anns.length) : tr('Citas');
    if (this.tab !== 'citas') return;
    const items = anns.map((a) => {
      const st = this.app.stores && this.app.stores.get(a.doc_id);
      const n = st && st.get(a.node_id);
      let y = 0; try { y = JSON.parse(a.rects)[0][1]; } catch { /* nada */ }
      const label = a.kind === 'page' ? [tr('Página {0}', a.page), n ? citaLabel(n.content) : ''].filter(Boolean).join(' · ')
        : a.kind === 'area' ? tr('Recorte') : (n ? citaLabel(n.content) : '') || a.text;
      const kids = n && st.children ? st.children(n.id).length : 0;
      return { id: a.id, group: a.page, groupLabel: tr('Página {0}', a.page), order: a.kind === 'page' ? -1 : y, color: a.color || 'yellow', kind: a.kind, label,
        sub: a.kind === 'area' ? tr('Imagen') : (n && n.note ? citaLabel(n.note).slice(0, 90) : ''), doc: a.doc_id, node: a.node_id,
        notes: kids ? st.children(n.id).map(k => citaLabel(st.get(k).content)).filter(Boolean) : [] };
    });
    renderCitas(this.citas, items, {
      colors: PDF_COLORS, hidden: this.citasHidden,
      empty: anns.length ? tr('No hay citas con estos colores.') : tr('Todavía no hay citas. Seleccioná texto en el PDF y elegí un color.'),
      onToggle: (c) => { this.citasHidden.has(c) ? this.citasHidden.delete(c) : this.citasHidden.add(c); this.updateCitas(); },
      onPick: (it) => { this.showTab('pages'); requestAnimationFrame(() => this.goTo({ ann: it.id })); },
      onOpen: (it) => this.app.goTo(it.doc, it.node),
      onNote: (it, text) => addCitaNote(this.app, it, text),
      onExport: (vis, fmt) => exportCitas(this.title.textContent || this.name, vis, fmt),
    });
  }

  refreshSoon() {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.refresh(), 60);
  }

  setZoom(z) {
    const top = this.body.scrollTop / Math.max(1, this.body.scrollHeight);
    this.zoom = Math.max(0.4, Math.min(4, z));
    this.layout();
    this.body.scrollTop = top * this.body.scrollHeight;
  }

  setArea(on) {
    this.area = on;
    this.areaBtn.classList.toggle('is-active', on);
    this.el.classList.toggle('is-area', on);
    if (on) toast(tr('Arrastrá sobre el PDF para recortar un área'), 1800);
  }

  updatePageInfo() {
    if (!this.pages.length) return;
    const top = this.body.getBoundingClientRect().top + 40;
    let cur = 1;
    for (const p of this.pages) { if (p.el.getBoundingClientRect().top <= top) cur = p.n; else break; }
    this.pageInfo.textContent = `${cur} / ${this.pages.length}`;
  }

  /** Lleva a una página o a una anotación (y la hace titilar). */
  goTo({ ann = null, page = null } = {}) {
    const a = ann && this.anns.find(x => x.id === ann);
    const n = a ? a.page : page;
    if (!n || !this.pages[n - 1]) return;
    const p = this.pages[n - 1];
    let offset = 0;
    if (a) { try { const r = JSON.parse(a.rects)[0]; offset = r[1] * p.el.offsetHeight - 80; } catch { /* nada */ } }
    this.body.scrollTop = p.el.offsetTop - this.body.offsetTop - 8 + Math.max(0, offset);
    if (a) {
      if (p.rendered > 0) this.flash(a.id); else this.pendingFlash = { page: n, ann: a.id };
    }
  }

  flash(annId) {
    const els = this.el.querySelectorAll(`.PdfHl[data-ann="${annId}"]`);
    els.forEach(el => { el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash'); });
  }

  // ---------------- Mouse: selección, recortes y clic en resaltados ----------------

  /** Un ítem con un enlace a la página entera (sin texto marcado), listo para escribir la nota. */
  async linkPage(page) {
    if (!page) return;
    const id = uid();
    const node = await this.addAnnotation({ id, page, kind: 'page', rects: [[0, 0, 0, 0]], text: '', color: 'page' },
      `[p. ${page}](${pdfLink(this.fileId, id, page)}) `);
    if (node) this.app.outline.edit(node.id, 'content', 'end');
  }

  bindMouse() {
    this.body.addEventListener('contextmenu', (e) => {
      const pageEl = e.target.closest('.PdfPage');
      if (!pageEl) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return; // con texto marcado, el menú de siempre (copiar)
      e.preventDefault();
      const page = Number(pageEl.dataset.page);
      showMenu([
        { label: tr('Enlazar esta página'), icon: 'link', action: () => this.linkPage(page) },
        { label: tr('Copiar enlace a la página'), action: () => {
          navigator.clipboard.writeText(`[${(this.title.textContent || this.name || 'PDF').replace(/[\[\]]/g, '')} p. ${page}](${pdfLink(this.fileId, null, page)})`).catch(() => {});
          toast(tr('Enlace copiado'));
        } },
      ], { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 });
    });
    this.body.addEventListener('mousedown', (e) => {
      this.closeBar();
      const pageEl = e.target.closest('.PdfPage');
      if (!pageEl || e.button !== 0) return;
      if (this.area || e.altKey) { e.preventDefault(); this.startArea(e, pageEl); return; }
      this.downAt = { x: e.clientX, y: e.clientY };
    });
    this.body.addEventListener('mouseup', (e) => {
      if (this.dragging) return;
      setTimeout(() => {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.rangeCount && this.body.contains(sel.anchorNode)) { this.showBar(sel); return; }
        const d = this.downAt; this.downAt = null;
        if (d && Math.abs(d.x - e.clientX) < 4 && Math.abs(d.y - e.clientY) < 4) this.clickAt(e);
      }, 0);
    });
  }

  /** Clic sobre un resaltado o un recorte: va a su ítem. */
  clickAt(e) {
    for (const el of this.el.querySelectorAll('.PdfHl')) {
      const r = el.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        const a = this.anns.find(x => x.id === el.dataset.ann);
        if (a) { this.flash(a.id); this.app.goTo(a.doc_id, a.node_id); }
        return;
      }
    }
  }

  showBar(sel) {
    this.closeBar();
    const range = sel.getRangeAt(0);
    const rects = [...range.getClientRects()];
    const last = rects[rects.length - 1] || range.getBoundingClientRect();
    const bar = h('div', { class: 'PdfBar' });
    for (const [key, label] of PDF_COLORS) {
      bar.append(h('button', { class: `PdfBar-color c-${key}`, title: tr('Resaltar en {0} y crear un ítem', label.toLowerCase()), onmousedown: (ev) => ev.preventDefault(), onclick: () => this.highlight(key) }));
    }
    bar.append(h('button', { class: 'PdfBar-btn', text: tr('Copiar'), onmousedown: (ev) => ev.preventDefault(), onclick: () => { navigator.clipboard.writeText(sel.toString()).catch(() => {}); this.closeBar(); toast(tr('Copiado')); } }));
    document.getElementById('layer').append(bar);
    const bw = bar.offsetWidth;
    bar.style.left = Math.max(8, Math.min(window.innerWidth - bw - 8, last.right - bw / 2)) + 'px';
    bar.style.top = Math.min(window.innerHeight - 40, last.bottom + 6) + 'px';
    this.bar = bar;
  }

  closeBar() { if (this.bar) { this.bar.remove(); this.bar = null; } }

  async highlight(color) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return this.closeBar();
    const range = sel.getRangeAt(0);
    const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const pageEl = startEl && startEl.closest('.PdfPage');
    if (!pageEl) return this.closeBar();
    const pr = pageEl.getBoundingClientRect();
    const raw = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1 && r.bottom > pr.top && r.top < pr.bottom && r.right > pr.left && r.left < pr.right);
    const rects = mergeRects(raw).map(r => [(r.left - pr.left) / pr.width, (r.top - pr.top) / pr.height, r.width / pr.width, r.height / pr.height].map(v => Math.round(v * 10000) / 10000));
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    sel.removeAllRanges();
    this.closeBar();
    if (!rects.length || !text) return;
    const page = Number(pageEl.dataset.page);
    const id = uid();
    const quote = text.replace(/[\[\]]/g, (c) => c === '[' ? '(' : ')');
    await this.addAnnotation({ id, page, kind: 'text', rects, text, color }, `${quote} [p. ${page}](${pdfLink(this.fileId, id, page)})`);
  }

  startArea(e, pageEl) {
    const pr = pageEl.getBoundingClientRect();
    const x0 = e.clientX - pr.left, y0 = e.clientY - pr.top;
    const box = h('div', { class: 'PdfArea' });
    pageEl.append(box);
    this.dragging = true;
    const clamp = (v, max) => Math.max(0, Math.min(max, v));
    let rect = null;
    const move = (ev) => {
      const x1 = clamp(ev.clientX - pr.left, pr.width), y1 = clamp(ev.clientY - pr.top, pr.height);
      rect = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      Object.assign(box.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      box.remove();
      setTimeout(() => { this.dragging = false; }, 0);
      if (!rect || rect.w < 8 || rect.h < 8) return;
      const norm = [rect.x / pr.width, rect.y / pr.height, rect.w / pr.width, rect.h / pr.height].map(v => Math.round(v * 10000) / 10000);
      this.crop(Number(pageEl.dataset.page), norm).catch(err => toast(tr('No se pudo recortar: ') + err));
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }

  /** Dibuja el área en alta resolución y la guarda como imagen en un ítem nuevo. */
  async crop(page, [x, y, w, hh]) {
    const pg = await this.doc.getPage(page);
    const base = pg.getViewport({ scale: 1 });
    // unos 1600 px de ancho para el área, sin pasarse de 6x
    const sc = Math.min(6, Math.max(2, 1600 / Math.max(1, w * base.width)));
    const vp = pg.getViewport({ scale: sc });
    const full = document.createElement('canvas');
    full.width = Math.ceil(vp.width); full.height = Math.ceil(vp.height);
    await pg.render({ canvasContext: full.getContext('2d'), canvas: full, viewport: vp }).promise;
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(w * full.width)); out.height = Math.max(1, Math.round(hh * full.height));
    out.getContext('2d').drawImage(full, Math.round(x * full.width), Math.round(y * full.height), out.width, out.height, 0, 0, out.width, out.height);
    const blob = await new Promise(res => out.toBlob(res, 'image/png'));
    if (!blob) throw new Error(tr('imagen vacía'));
    const imgId = uid();
    const fileName = `recorte-p${page}.png`;
    await api.saveBlob(imgId, new File([blob], fileName, { type: 'image/png' }));
    const id = uid();
    await this.addAnnotation({ id, page, kind: 'area', rects: [[x, y, w, hh]], text: '', color: 'blue' },
      `[p. ${page}](${pdfLink(this.fileId, id, page)}) ![${fileName}](tdimg:${imgId})`);
    if (this.area) this.setArea(false);
  }

  anchorNode() { return findAnchor(this.app, this.fileId); }

  /** Crea el ítem (hijo del ítem del PDF) y guarda la anotación unida a él. */
  async addAnnotation(a, content) {
    const app = this.app;
    const anchor = await this.anchorNode();
    const s = app.store;
    if (!s) return;
    const docId = s.id;
    const out = app.outline;
    const label = (PDF_COLORS.find(c => c[0] === a.color) || [])[2] || 0;
    const node = placeNote(app, anchor, content, a.kind === 'text' ? label : 0);
    const ann = { ...a, rects: JSON.stringify(a.rects), file_id: this.fileId, node_id: node.id, doc_id: docId, created: Date.now() };
    this.anns.push(ann);
    await api.savePdfAnnotation(ann).catch(e => toast(tr('No se pudo guardar el resaltado: ') + e));
    this.drawHighlights(this.pages[a.page - 1]);
    this.updateCitas();
    const el = out.selfOf(node.id);
    if (el) { el.scrollIntoView({ block: 'nearest' }); el.animate([{ background: 'var(--select)' }, { background: 'transparent' }], { duration: 1000 }); }
    return node;
  }

  bindResize() {
    const rz = this.el.querySelector('.PdfPanel-resizer');
    rz.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const startX = e.clientX, startW = this.el.getBoundingClientRect().width;
      document.body.classList.add('is-resizing');
      const move = (ev) => { this.el.style.width = Math.max(320, Math.min(window.innerWidth - 360, startW - (ev.clientX - startX))) + 'px'; };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('is-resizing');
        this.app.setSetting('pdfWidth', Math.round(this.el.getBoundingClientRect().width));
        this.layout();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  close() {
    this.closeBar();
    this.observer.disconnect();
    this.el.remove();
    document.body.classList.remove('has-pdf');
    if (this.task) Promise.resolve().then(() => this.task.destroy()).catch(() => {});
    if (this.app.pdfPanel === this) this.app.pdfPanel = null;
  }
}

/** Une los rectángulos de una misma línea (la selección trae uno por cada trozo de texto). */
function mergeRects(list) {
  const rows = [];
  for (const r of [...list].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const row = rows.find(x => Math.abs(x.top - r.top) < r.height * 0.5 && Math.abs(x.bottom - r.bottom) < r.height * 0.6 && r.left <= x.right + 12);
    if (row) {
      row.left = Math.min(row.left, r.left); row.right = Math.max(row.right, r.right);
      row.top = Math.min(row.top, r.top); row.bottom = Math.max(row.bottom, r.bottom);
    } else rows.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  }
  return rows.map(r => ({ left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top }));
}
