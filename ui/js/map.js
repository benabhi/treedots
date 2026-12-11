// Imagen como mapa: se abre en un panel a la derecha con zoom (rueda) y arrastre. Doble clic pone un
// marcador, que es un ítem hijo del ítem de la imagen; sus hijos son las notas de ese lugar.
// Clic en un marcador va a su ítem; el enlace 📍 del ítem centra el mapa en el marcador.
import { api } from './api.js';
import { h, toast, promptDialog, showMenu } from './ui.js';
import { uid } from './store.js';
import { icons } from './icons.js';
import { plain, render } from './markup.js';
import { rememberAnchor, findAnchor, PDF_COLORS } from './pdf.js';
import { installDrawing } from './draw.js';
import { t as tr } from './i18n.js';

// Mismos colores que los resaltados de PDF; el color sale de la etiqueta de color del ítem.
export const PIN_COLORS = { 0: '#ff6478', 1: '#ff6478', 2: '#f08c00', 3: '#ffd600', 4: '#50c864', 5: '#4696ff', 6: '#9664ff' };

export function mapLink(fileId, ann) { return `treedots://map/${fileId}${ann ? '?ann=' + ann : ''}`; }

export function parseMapLink(href) {
  const m = /^treedots:\/\/map\/([^?#\s]+)(?:\?([^#\s]*))?/.exec(href || '');
  if (!m) return null;
  return { fileId: m[1], ann: new URLSearchParams(m[2] || '').get('ann') };
}

/** Abre la imagen como mapa. anchor: { doc, node } del ítem que la tiene (ahí van los marcadores). */
export async function openMap(app, fileId, name, { ann = null, anchor = null } = {}) {
  const info = rememberAnchor(app, fileId, anchor, name);
  name = name || info.name || tr('Mapa');
  if (app.pdfPanel && app.pdfPanel.fileId === fileId) { app.pdfPanel.goTo(ann); return app.pdfPanel; }
  if (app.pdfPanel) app.pdfPanel.close();
  app.closePeek && app.closePeek(true);
  const panel = new MapPanel(app, fileId, name);
  app.pdfPanel = panel;
  await panel.load();
  // a la izquierda, el ítem de la imagen con sus marcadores a la vista
  if (anchor && app.store && app.store.id === anchor.doc && app.store.get(anchor.node)) {
    const s = app.store, out = app.outline;
    if (s.get(anchor.node).collapsed) out.op(() => s.update(anchor.node, { collapsed: false }));
    const el = out.selfOf(anchor.node);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }
  panel.goTo(ann);
  return panel;
}

export function openMapLink(app, href) {
  const l = parseMapLink(href);
  if (!l) return false;
  openMap(app, l.fileId, null, { ann: l.ann }).catch(e => toast(tr('No se pudo abrir el mapa: ') + e));
  return true;
}

const PIN_LINK = /\[📍\s*([^\]]*)\]\((treedots:\/\/map\/[^)\s]*)\)/;

/** Texto de un ítem sin el enlace 📍 (para capas y marcadores viejos). */
function pinLabel(content) {
  return plain(content.replace(new RegExp(PIN_LINK.source, 'g'), '')).trim() || tr('Sin nombre');
}

/** Nombre del marcador: el que va dentro del enlace [📍 Nombre](…); si no tiene, el texto del ítem. */
function pinName(content) {
  const m = PIN_LINK.exec(content);
  return (m && m[1].trim()) || pinLabel(content);
}

/** Capa del marcador: va en su enlace (…?ann=x&capa=Nombre), no depende de dónde esté el ítem. */
function linkLayer(content) {
  const m = PIN_LINK.exec(content || '');
  if (!m) return null;
  const q = m[2].split('?')[1] || '';
  return (new URLSearchParams(q).get('capa') || '').trim() || null;
}

const encLayer = (name) => encodeURIComponent(name).replace(/[()!'*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** Cambia (o quita, con null) la capa dentro del enlace del marcador. */
function withLayer(content, name) {
  return content.replace(PIN_LINK, (m0, label, link) => {
    const [base, q = ''] = link.split('?');
    const parts = q.split('&').filter(x => x && !x.startsWith('capa='));
    if (name) parts.push('capa=' + encLayer(name));
    return `[📍${label ? ' ' + label.trim() : ''}](${base}${parts.length ? '?' + parts.join('&') : ''})`;
  });
}

const cleanName = (t) => t.replace(/[\[\]\n]/g, ' ').replace(/\s+/g, ' ').trim();

class MapPanel {
  constructor(app, fileId, name) {
    this.app = app; this.fileId = fileId; this.name = name;
    this.anns = []; this.s = 1; this.tx = 0; this.ty = 0;
    const btn = (title, text, fn) => h('button', { class: 'PdfPanel-btn', title, text, onclick: fn });
    this.view = h('div', { class: 'MapView' });
    this.stage = h('div', { class: 'MapView-stage' });
    this.pins = h('div', { class: 'MapView-pins' });
    this.view.append(this.stage, this.pins);
    this.buildBar();
    installDrawing(this);
    // una sola fila: herramientas y pincel (draw.js), después buscar, capas y "Ver"
    this.tools.append(h('span', { class: 'MapTools-right' }, h('span', { class: 'MapBar-searchWrap' }, this.searchBtn, this.search), this.layersBtn, this.viewBtn));
    this.el = h('aside', { class: 'PdfPanel MapPanel' },
      h('div', { class: 'PdfPanel-resizer', title: tr('Arrastrá para cambiar el ancho') }),
      h('div', { class: 'PdfPanel-header' },
        h('span', { class: 'PdfPanel-title', text: name, title: name }),
        h('span', { class: 'PdfPanel-tools' },
          this.exportBtn,
          btn(tr('Alejar'), '−', () => this.zoomBy(1 / 1.3)),
          btn(tr('Acercar'), '+', () => this.zoomBy(1.3)),
          btn(tr('Ver todo el mapa'), tr('Ajustar'), () => this.fit()),
          h('span', { class: 'PdfPanel-close', text: '×', title: tr('Cerrar el mapa (Esc)'), onclick: () => this.close() }))),
      this.tools,
      h('div', { class: 'MapBody' }, this.list, this.view),
      h('div', { class: 'MapFoot' }, this.count, h('span', { class: 'MapFoot-hint', text: tr('Rueda: zoom · Doble clic: marcador · Supr: borrar dibujo · Ctrl+Z: deshacer') })));
    this.el.style.width = Math.max(320, Math.min(window.innerWidth - 360, app.settings.pdfWidth || Math.round(window.innerWidth * 0.5))) + 'px';
    document.getElementById('app').append(this.el);
    document.body.classList.add('has-pdf');
    this.bindResize();
    this.bindMouse();
    this.ro = new ResizeObserver(() => this.apply());
    this.ro.observe(this.view);
  }

  async load() {
    this.img = h('img', { class: 'MapView-img', draggable: 'false', alt: this.name });
    await new Promise((res, rej) => {
      this.img.onload = res;
      this.img.onerror = () => rej(new Error(tr('no se pudo cargar la imagen')));
      this.img.src = api.imageUrl(this.fileId);
    });
    this.W = this.img.naturalWidth; this.H = this.img.naturalHeight;
    this.stage.style.width = this.W + 'px'; this.stage.style.height = this.H + 'px';
    this.stage.append(this.img, this.drawSvg);
    const all = await api.pdfAnnotations(this.fileId).catch(() => []);
    this.anns = all.filter(a => a.kind === 'pin');
    this.shapes = all.filter(a => a.kind === 'shape');
    this.anchorId = await findAnchor(this.app, this.fileId);
    this.migrateLayers();
    this.syncBar();
    this.fit();
  }

  fit() {
    const cw = this.view.clientWidth || 600, ch = this.view.clientHeight || 400;
    this.s = Math.min(cw / this.W, ch / this.H) * 0.96;
    this.tx = (cw - this.W * this.s) / 2; this.ty = (ch - this.H * this.s) / 2;
    this.apply();
  }

  /** Zoom alrededor de un punto de la vista (por defecto, el centro). */
  zoomBy(f, cx = this.view.clientWidth / 2, cy = this.view.clientHeight / 2) {
    const min = Math.min(this.view.clientWidth / this.W, this.view.clientHeight / this.H) * 0.25;
    const next = Math.max(min, Math.min(8, this.s * f));
    const k = next / this.s;
    this.tx = cx - (cx - this.tx) * k; this.ty = cy - (cy - this.ty) * k;
    this.s = next;
    this.apply();
  }

  apply() {
    if (!this.W) return;
    this.stage.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.s})`;
    this.placePins();
    if (this.closeTextBox) this.closeTextBox(true);
    if (this.selected && this.renderShapes && this.lastS !== this.s) { this.lastS = this.s; this.renderShapes(); }
  }

  /** Ítem del marcador, o null si se borró. */
  nodeOf(a) {
    const st = this.app.stores && this.app.stores.get(a.doc_id);
    if (!st) return undefined;
    return st.get(a.node_id) || null;
  }

  /** Marcadores existentes (los de ítems borrados no cuentan; vuelven con Ctrl+Z). */
  liveAnns() { return this.anns.filter(a => this.nodeOf(a) !== null); }

  /** Marcadores que pasan los filtros de la barra. */
  visibleAnns() {
    const v = this.viewState();
    const q = (v.q || '').trim().toLowerCase();
    const hiddenColors = new Set(v.hiddenColors || []);
    const hiddenLayers = new Set(v.hiddenLayers || []);
    return this.liveAnns().filter((a) => {
      const n = this.nodeOf(a);
      if (!n) return true;
      if (hiddenColors.has(n.color || 0)) return false;
      const layer = this.layerOf(a);
      if (layer && hiddenLayers.has(layer)) return false;
      if (q && !this.textOf(a).includes(q)) return false;
      return true;
    });
  }

  /** Texto del marcador y de todo lo que tiene adentro (para buscar). */
  textOf(a) {
    const st = this.app.stores.get(a.doc_id);
    const out = [];
    const walk = (id) => { const n = st.get(id); if (!n) return; out.push(n.content, n.note); st.children(id).forEach(walk); };
    walk(a.node_id);
    return plain(out.join(' ')).toLowerCase();
  }

  // ---------------- Capas: van en el enlace de cada marcador (&capa=Nombre) ----------------

  store() { return this.anns[0] ? this.app.stores.get(this.anns[0].doc_id) : this.app.store; }

  /** Nombres de capa: las guardadas en la vista (aunque estén vacías) y las que usan los marcadores. */
  layers() {
    const names = new Set(this.viewState().layers || []);
    for (const a of this.liveAnns()) { const l = this.layerOf(a); if (l) names.add(l); }
    for (const a of this.shapes || []) { const l = this.shapeOf(a)?.layer; if (l) names.add(l); }
    return [...names].sort((x, y) => x.localeCompare(y)).map(name => ({ id: name, name }));
  }

  layerOf(a) {
    const n = this.nodeOf(a);
    return n ? linkLayer(n.content) : null;
  }

  /** Cambia la capa de un marcador (null = sin capa). */
  setPinLayer(a, name) {
    const st = this.app.stores && this.app.stores.get(a.doc_id);
    const n = st && st.get(a.node_id);
    if (!n) return;
    const content = PIN_LINK.test(n.content) ? withLayer(n.content, name) : `${n.content} ${withLayer(`[📍](${mapLink(this.fileId, a.id)})`, name)}`;
    if (content === n.content) return;
    if (this.app.store === st) this.app.outline.op(() => st.update(a.node_id, { content }));
    else st.update(a.node_id, { content });
  }

  /** Renombra una capa en todos sus marcadores (null = quitar la capa). */
  renameLayer(oldName, name) {
    const v = this.viewState();
    const pins = this.liveAnns().filter(a => this.layerOf(a) === oldName);
    const st = this.app.store;
    const mine = pins.filter(a => this.app.stores.get(a.doc_id) === st);
    if (mine.length) this.app.outline.op(() => mine.forEach(a => { const n = st.get(a.node_id); st.update(a.node_id, { content: withLayer(n.content, name) }); }));
    pins.filter(a => !mine.includes(a)).forEach(a => this.setPinLayer(a, name));
    for (const a of this.shapes || []) {
      const sh = this.shapeOf(a);
      if (!sh || sh.layer !== oldName) continue;
      if (name) sh.layer = name; else delete sh.layer;
      a.rects = JSON.stringify(sh);
      api.savePdfAnnotation(a).catch(() => {});
    }
    const swap = (list) => [...new Set((list || []).map(x => x === oldName ? name : x).filter(Boolean))];
    this.setView({ layers: swap(v.layers), hiddenLayers: swap(v.hiddenLayers), activeLayer: v.activeLayer === oldName ? (name || null) : v.activeLayer });
  }

  /** Marcadores de antes, que tenían la capa en el ítem padre: pasa ese nombre a su enlace. */
  migrateLayers() {
    const st = this.app.store;
    if (!st || !this.anchorId || !st.get(this.anchorId)) return;
    const pinNodes = new Set(this.anns.map(a => a.node_id));
    for (const a of this.anns) {
      const n = st.get(a.node_id);
      if (!n || a.doc_id !== st.id || linkLayer(n.content) || !PIN_LINK.test(n.content)) continue;
      const parent = st.parentOf(a.node_id);
      if (!parent || parent === this.anchorId || pinNodes.has(parent) || st.parentOf(parent) !== this.anchorId) continue;
      const name = cleanName(pinLabel(st.get(parent).content));
      if (name && name !== tr('Sin nombre')) st.update(a.node_id, { content: withLayer(n.content, name) });
    }
  }

  // ---------------- Barra de opciones ----------------

  viewState() { return ((this.app.settings.mapView || {})[this.fileId]) || {}; }

  setView(patch) {
    const all = { ...(this.app.settings.mapView || {}) };
    all[this.fileId] = { ...this.viewState(), ...patch };
    this.app.setSetting('mapView', all);
    this.syncBar();
    this.placePins();
  }

  buildBar() {
    this.search = h('input', { class: 'MapBar-search', type: 'search', placeholder: tr('Buscar marcadores…'), spellcheck: 'false' });
    let t = null;
    this.search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => this.setView({ q: this.search.value }), 120); });
    this.search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.search.value = ''; this.setView({ q: '' }); this.search.blur(); this.view.focus(); } });
    this.colorBtns = h('span', { class: 'MapBar-colors' });
    for (const [label, n, css] of [[tr('Sin color'), 0, 'none'], ...PDF_COLORS.map(([k, l, n]) => [l, n, k])]) {
      this.colorBtns.append(h('button', { class: `MapBar-color c-${css}`, title: tr("{0}: mostrar u ocultar", label), 'data-color': n, onclick: () => {
        const hidden = new Set(this.viewState().hiddenColors || []);
        hidden.has(n) ? hidden.delete(n) : hidden.add(n);
        this.setView({ hiddenColors: [...hidden] });
      } }));
    }
    this.layersBtn = h('button', { class: 'PdfPanel-btn MapBar-layers', title: tr('Capas'), html: (icons.layers || icons.list || '') + '<span>' + tr('Capas') + '</span>', onclick: (e) => this.layersMenu(e.currentTarget) });
    // la búsqueda es una lupa que se abre (Ctrl+F con el mapa enfocado); queda abierta si hay texto
    this.searchBtn = h('button', { class: 'PdfPanel-btn MapBar-searchBtn', title: tr('Buscar marcadores (Ctrl+F)'), html: icons.search, onclick: () => this.openSearch() });
    this.search.addEventListener('blur', () => { if (!this.search.value) this.search.classList.remove('is-open'); });
    // "Ver": nombres, dibujos, lista y filtro por color de los marcadores
    const check = (key, label, invert) => {
      const box = h('input', { type: 'checkbox' });
      const row = h('label', { class: 'MapView-check' }, box, h('span', { text: label }));
      box.addEventListener('change', () => this.setView({ [key]: invert ? !box.checked : box.checked }));
      row.sync = (v) => { box.checked = invert ? !v[key] : !!v[key]; };
      return row;
    };
    this.viewChecks = [check('hideLabels', tr('Nombres de los marcadores'), true), check('hideDrawings', tr('Dibujos y textos'), true), check('showList', tr('Lista de marcadores'), false)];
    this.viewPop = h('div', { class: 'MapView-pop' }, ...this.viewChecks, h('div', { class: 'Menu-sep' }),
      h('div', { class: 'MapTools-popLabel', text: tr('Marcadores por color') }), this.colorBtns);
    this.viewBtn = h('button', { class: 'PdfPanel-btn MapBar-view', title: tr('Qué se ve en el mapa'), html: icons.eye + '<span>' + tr('Ver') + '</span><span class="MapTools-caret">' + icons.expand + '</span>', onclick: (e) => {
      const b = e.currentTarget;
      this.syncBar();
      b.classList.add('is-open');
      showMenu([{ custom: this.viewPop }], b.getBoundingClientRect(), { align: 'right', onClose: () => b.classList.remove('is-open') });
    } });
    this.count = h('span', { class: 'MapBar-count' });
    this.list = h('div', { class: 'MapList u-hidden' });
  }

  syncBar() {
    const v = this.viewState();
    if (document.activeElement !== this.search) this.search.value = v.q || '';
    const hidden = new Set(v.hiddenColors || []);
    this.colorBtns.querySelectorAll('.MapBar-color').forEach(b => b.classList.toggle('is-off', hidden.has(Number(b.dataset.color))));
    this.viewChecks.forEach(c => c.sync(v));
    const filtered = !!(hidden.size || v.hideLabels || v.hideDrawings);
    this.viewBtn.classList.toggle('is-active', filtered);
    if (v.q) this.search.classList.add('is-open');
    this.view.classList.toggle('hide-labels', !!v.hideLabels);
    if (this.syncTools) { this.syncTools(); this.renderShapes(); }
    const hl = (v.hiddenLayers || []).length;
    this.layersBtn.classList.toggle('is-active', hl > 0);
    const active = this.layers().find(l => l.id === v.activeLayer);
    this.layersBtn.title = tr('Capas') + (active ? tr(' · los pines y dibujos nuevos van a "{0}"', active.name) : '');
    this.list.classList.toggle('u-hidden', !v.showList);
  }

  openSearch() {
    this.search.classList.add('is-open');
    this.search.focus();
    this.search.select();
  }

  updateCount(vis) {
    const all = this.liveAnns().length;
    this.count.textContent = vis.length === all ? (all === 1 ? tr('1 marcador') : tr('{0} marcadores', all)) : tr('{0} de {1}', vis.length, all);
  }

  renderList(vis) {
    if (this.list.classList.contains('u-hidden')) return;
    this.list.textContent = '';
    if (!vis.length) { this.list.append(h('div', { class: 'MapList-empty', text: tr('No hay marcadores con estos filtros.') })); return; }
    for (const a of vis) {
      const n = this.nodeOf(a);
      const label = n ? pinName(n.content) : tr('Marcador');
      this.list.append(h('div', { class: 'MapList-item', onclick: () => this.goTo(a.id) },
        h('span', { class: 'MapList-dot', style: { background: PIN_COLORS[(n && n.color) || 0] } }), h('span', { text: label })));
    }
  }

  /** Menú de capas: mostrar/ocultar, capa activa (donde caen los pines nuevos) y crear una. */
  layersMenu(anchorEl) {
    document.querySelectorAll('.MapLayers').forEach(x => x.remove());
    const v = this.viewState();
    const hidden = new Set(v.hiddenLayers || []);
    const box = h('div', { class: 'Popup MapLayers' });
    const close = () => { box.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = (ev) => { if (!box.contains(ev.target) && ev.target !== anchorEl) close(); };
    const layers = this.layers();
    box.append(h('div', { class: 'MapLayers-head' }, h('span', { text: tr('Ver') }), h('span', { text: tr('Capa') }), h('span', { text: tr('Lo nuevo va acá') })));
    const row = (id, name) => {
      const vis = h('input', { type: 'checkbox' }); vis.checked = !id || !hidden.has(id); vis.disabled = !id;
      vis.addEventListener('change', () => { vis.checked ? hidden.delete(id) : hidden.add(id); this.setView({ hiddenLayers: [...hidden] }); });
      const act = h('input', { type: 'radio', name: 'mapActive' }); act.checked = (v.activeLayer || null) === id || (!id && !layers.some(l => l.id === v.activeLayer));
      act.addEventListener('change', () => this.setView({ activeLayer: id }));
      const nameEl = h('span', { class: 'MapLayers-name' }, h('span', { text: name }));
      if (id) nameEl.append(h('button', { class: 'MapLayers-edit', text: '✎', title: tr('Renombrar o quitar la capa'), onclick: async (ev) => {
        ev.preventDefault(); ev.stopPropagation(); close();
        const nn = await promptDialog(tr('Renombrar capa (vacío = quitar la capa, los pines quedan sin capa)'), id, tr('Nombre de la capa'));
        if (nn === null) return;
        this.renameLayer(id, cleanName(nn) || null);
      } }));
      box.append(h('label', { class: 'MapLayers-row' + (id ? '' : ' is-none') }, vis, nameEl, act));
    };
    row(null, tr('Sin capa'));
    layers.forEach(l => row(l.id, l.name));
    box.append(h('button', { class: 'Btn MapLayers-new', text: tr('+ Nueva capa'), onclick: async () => {
      close();
      const name = cleanName((await promptDialog(tr('Nombre de la capa'), '', tr('Ciudades, Peligros, Rutas…'))) || '');
      if (name) this.addLayer(name);
    } }));
    if (!layers.length) box.append(h('div', { class: 'MapLayers-hint', text: tr('Las capas agrupan pines y dibujos. En los pines va en su enlace: podés mover sus ítems a donde quieras.') }));
    document.getElementById('layer').append(box);
    const r = anchorEl.getBoundingClientRect();
    box.style.left = Math.min(window.innerWidth - box.offsetWidth - 8, r.left) + 'px';
    box.style.top = (r.bottom + 4) + 'px';
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  }

  addLayer(name) {
    const v = this.viewState();
    this.setView({ layers: [...new Set([...(v.layers || []), name])], activeLayer: name });
    toast(tr("Los pines y dibujos nuevos van a \"{0}\"", name));
  }

  pos(a) { try { const r = JSON.parse(a.rects)[0]; return { x: r[0], y: r[1] }; } catch { return { x: 0.5, y: 0.5 }; } }

  /** Primer enlace a OTRO marcador en el ítem del marcador (texto, nota o hijos): { label, href } o null. */
  jumpOf(a) {
    const st = this.app.stores && this.app.stores.get(a.doc_id);
    const n = st && st.get(a.node_id);
    if (!n) return null;
    const own = mapLink(this.fileId, a.id);
    const texts = [n.content, n.note, ...st.children(a.node_id).map(k => (st.get(k) || {}).content || '')];
    for (const t of texts) {
      for (const m of (t || '').matchAll(/\[([^\]]*)\]\((treedots:\/\/map\/[^)\s]+)\)/g)) {
        if (m[2] === own || m[2].includes('ann=' + a.id)) continue;
        return { label: m[1].replace(/^📍\s*/, '') || tr('Marcador'), href: m[2] };
      }
    }
    return null;
  }

  /** Dibuja los marcadores (tamaño fijo, no se agrandan con el zoom). */
  placePins() {
    const seen = new Set();
    for (const a of this.visibleAnns()) {
      seen.add(a.id);
      let el = this.pins.querySelector(`.MapPin[data-ann="${a.id}"]`);
      const st = this.app.stores && this.app.stores.get(a.doc_id);
      const n = st && st.get(a.node_id);
      const label = n ? pinName(n.content) : (a.text || tr('Marcador'));
      const color = PIN_COLORS[(n && n.color) || 0];
      if (!el) {
        el = h('div', { class: 'MapPin', 'data-ann': a.id }, h('span', { class: 'MapPin-icon', html: PIN_SVG }), h('span', { class: 'MapPin-label' }));
        this.pins.append(el);
      }
      const jump = n && this.jumpOf(a);
      el.querySelector('.MapPin-label').textContent = jump ? label + ' ↗' : label;
      el.classList.toggle('has-jump', !!jump);
      el.title = jump ? tr('{0}: doble clic lleva a 📍 {1}', label, jump.label) : label;
      el.style.setProperty('--pin', color);
      const p = this.pos(a);
      el.style.left = (this.tx + p.x * this.W * this.s) + 'px';
      el.style.top = (this.ty + p.y * this.H * this.s) + 'px';
    }
    this.pins.querySelectorAll('.MapPin').forEach(el => { if (!seen.has(el.dataset.ann)) el.remove(); });
    if (!this.dragPin) { const vis = this.visibleAnns(); this.updateCount(vis); this.renderList(vis); }
  }

  /** Posición, color y nombre de un marcador (para la copia PNG). */
  pinInfo(a) {
    const st = this.app.stores && this.app.stores.get(a.doc_id);
    const n = st && st.get(a.node_id);
    const p = this.pos(a);
    return { x: p.x, y: p.y, color: PIN_COLORS[(n && n.color) || 0], label: n ? pinName(n.content) : (a.text || '') };
  }

  refresh() { this.syncBar(); this.placePins(); this.renderShapes(); }
  refreshSoon() { clearTimeout(this.refreshTimer); this.refreshTimer = setTimeout(() => this.refresh(), 60); }

  /** Centra el mapa en un marcador y lo hace saltar. */
  goTo(annId) {
    const a = annId && this.anns.find(x => x.id === annId);
    if (!a) return;
    const p = this.pos(a);
    if (this.s < Math.min(this.view.clientWidth / this.W, this.view.clientHeight / this.H) * 1.5) {
      this.s = Math.min(8, Math.min(this.view.clientWidth / this.W, this.view.clientHeight / this.H) * 2);
    }
    this.tx = this.view.clientWidth / 2 - p.x * this.W * this.s;
    this.ty = this.view.clientHeight / 2 - p.y * this.H * this.s;
    this.apply();
    this.flash(a.id);
  }

  flash(annId) {
    const el = this.pins.querySelector(`.MapPin[data-ann="${annId}"]`);
    if (!el) return;
    el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash');
  }

  /** Punto de la vista → coordenadas relativas a la imagen (0 a 1). */
  toImage(clientX, clientY) {
    const r = this.view.getBoundingClientRect();
    return { x: (clientX - r.left - this.tx) / (this.W * this.s), y: (clientY - r.top - this.ty) / (this.H * this.s) };
  }

  bindMouse() {
    this.view.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.view.getBoundingClientRect();
      this.zoomBy(Math.pow(1.0015, -e.deltaY), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    this.view.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); this.openSearch(); return; } this.drawKeyDown(e); });
    this.view.addEventListener('mousedown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      e.preventDefault();
      this.view.focus({ preventScroll: true });
      const pan = e.button === 1 || this.spaceDown;
      if (!pan && this.tool !== 'move' && this.drawMouseDown(e)) return;
      const pin = !pan && e.target.closest('.MapPin');
      if (!pan && !pin && this.shapeMouseDown(e)) return;
      const sx = e.clientX, sy = e.clientY, tx = this.tx, ty = this.ty;
      let moved = false;
      const a = pin && this.anns.find(x => x.id === pin.dataset.ann);
      if (!pin) this.view.classList.add('is-dragging');
      const move = (ev) => {
        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true;
        if (!moved) return;
        if (a) {
          this.dragPin = true;
          // arrastrar un marcador lo mueve
          const p = this.toImage(ev.clientX, ev.clientY);
          a.rects = JSON.stringify([[clamp01(p.x), clamp01(p.y), 0, 0]]);
          this.placePins();
        } else {
          this.tx = tx + ev.clientX - sx; this.ty = ty + ev.clientY - sy;
          this.apply();
        }
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        this.view.classList.remove('is-dragging');
        this.dragPin = false;
        if (a && moved) api.savePdfAnnotation(a).catch(err => toast(tr('No se pudo mover el marcador: ') + err));
        else if (a && !moved) { this.flash(a.id); this.colorBar(a.id, sx, sy); }
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
    this.view.addEventListener('contextmenu', (e) => {
      const g = e.target.closest('.DrawShape, .DrawHandle');
      const sa = g && this.shapes.find(x => x.id === g.dataset.ann);
      if (sa) { e.preventDefault(); this.shapeMenu(sa, e.clientX, e.clientY); return; }
      const pin = e.target.closest('.MapPin');
      if (!pin) return;
      e.preventDefault();
      this.colorBar(pin.dataset.ann, e.clientX, e.clientY);
    });
    this.view.addEventListener('keydown', (e) => { if (e.key === ' ' && e.target === this.view) { e.preventDefault(); this.spaceDown = true; this.view.classList.add('is-panning'); } });
    this.view.addEventListener('keyup', (e) => { if (e.key === ' ') { this.spaceDown = false; this.view.classList.remove('is-panning'); } });
    this.view.addEventListener('dblclick', (e) => {
      const pinEl = e.target.closest('.MapPin');
      if (pinEl) {
        // doble clic en un marcador que enlaza a otro: ir directo
        const a = this.anns.find(x => x.id === pinEl.dataset.ann);
        const j = a && this.jumpOf(a);
        if (j) { e.preventDefault(); document.querySelectorAll('.PinCard').forEach(c => c.remove()); this.app.openLink(j.href); }
        return;
      }
      const g = e.target.closest('.DrawShape');
      const sa = g && this.shapes.find(x => x.id === g.dataset.ann);
      if (sa || (this.lastShapeClick && Date.now() - this.lastShapeClick.time < 600) || e.target.closest('.DrawTextBox')) return;
      if (this.tool !== 'move') return;
      e.preventDefault();
      const p = this.toImage(e.clientX, e.clientY);
      if (p.x < 0 || p.y < 0 || p.x > 1 || p.y > 1) return;
      this.addPin(p).catch(err => toast(tr('No se pudo agregar el marcador: ') + err));
    });
  }

  /** Clic derecho en un marcador: elegir su color (es el color del ítem). */
  colorBar(annId, x, y) {
    const a = this.anns.find(v => v.id === annId);
    const st = a && this.app.stores && this.app.stores.get(a.doc_id);
    if (!st || !st.get(a.node_id)) return;
    document.querySelectorAll('.PdfBar, .PinCard').forEach(b => b.remove());
    const bar = h('div', { class: 'PdfBar' });
    // ficha del marcador: su texto, nota e hijos, con los enlaces que se pueden seguir
    const n0 = st.get(a.node_id);
    const ctx = { imageUrl: (id) => api.imageUrl(id) };
    const body = h('div', { class: 'PinCard-body' });
    const own = n0.content.replace(PIN_LINK, '').trim();
    if (own) body.append(h('div', { class: 'PinCard-line', html: render(own, ctx) }));
    if (n0.note) body.append(h('div', { class: 'PinCard-note', html: render(n0.note, ctx) }));
    const kids = st.children(a.node_id);
    kids.slice(0, 8).forEach(k => { const c = st.get(k); if (c && c.content.trim()) body.append(h('div', { class: 'PinCard-line is-child', html: render(c.content, ctx) })); });
    if (kids.length > 8) body.append(h('div', { class: 'PinCard-more', text: tr('y {0} más…', kids.length - 8) }));
    const jump = this.jumpOf(a);
    const card = h('div', { class: 'PinCard' },
      h('div', { class: 'PinCard-title', text: '📍 ' + (pinName(n0.content) || tr('Marcador')) }),
      jump ? h('button', { class: 'PinCard-jump', text: tr('Ir a 📍 {0}', jump.label) + ' ↗', title: tr('Doble clic en el marcador hace lo mismo'), onclick: () => { close(); this.app.openLink(jump.href); } }) : null,
      body.childNodes.length ? body : null,
      h('div', { class: 'PinCard-actions' },
        h('button', { class: 'PdfBar-btn', text: tr('Ir al ítem'), onclick: () => { close(); this.app.goTo(a.doc_id, a.node_id); } }),
        h('button', { class: 'PdfBar-btn', text: tr('Copiar enlace al marcador'), title: tr('Pegalo en otro ítem o en otro marcador: al hacer clic abre esta imagen en este marcador'), onclick: () => {
          close();
          const label = pinName(st.get(a.node_id).content) || tr('Marcador');
          navigator.clipboard.writeText(`[📍 ${label.replace(/[\[\]]/g, '')}](${mapLink(this.fileId, a.id)})`).then(() => toast(tr('Enlace copiado: pegalo en cualquier ítem')));
        } })),
      bar);
    body.addEventListener('click', (ev) => {
      const link = ev.target.closest('.node-link');
      if (link) { ev.preventDefault(); close(); this.app.openLink(link.dataset.href); return; }
      const tag = ev.target.closest('.node-tag');
      if (tag) { close(); this.app.openTagPage(tag.dataset.tag); }
    });
    const close = () => { card.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', esc, true); };
    const outside = (ev) => { if (!card.contains(ev.target)) close(); };
    // Escape cierra la ficha (y no el panel de la imagen)
    const esc = (ev) => { if (ev.key === 'Escape' && card.isConnected) { ev.preventDefault(); ev.stopPropagation(); close(); } };
    document.addEventListener('keydown', esc, true);
    for (const [key, label, n] of PDF_COLORS) {
      bar.append(h('button', { class: `PdfBar-color c-${key}`, title: label, onclick: () => {
        const out = this.app.outline;
        if (this.app.store === st) out.op(() => st.update(a.node_id, { color: n }));
        else { st.update(a.node_id, { color: n }); }
        close(); this.placePins();
      } }));
    }
    bar.append(h('button', { class: 'PdfBar-btn', text: tr('Renombrar'), onclick: async () => {
      close();
      const n = st.get(a.node_id);
      if (!n) return;
      const name = cleanName((await promptDialog(tr('Nombre del marcador'), pinName(n.content), tr('Nombre del lugar'))) || '');
      if (!name) return;
      const content = PIN_LINK.test(n.content)
        ? n.content.replace(PIN_LINK, (m0, old, link) => `[📍 ${name}](${link})`)
        : `${n.content} [📍 ${name}](${mapLink(this.fileId, a.id)})`;
      if (this.app.store === st) this.app.outline.op(() => st.update(a.node_id, { content }));
      else st.update(a.node_id, { content });
      this.placePins();
    } }));
    bar.append(h('button', { class: 'PdfBar-btn', text: tr('Capa'), title: tr('Elegir la capa del marcador'), onclick: () => {
      const cur = this.layerOf(a);
      bar.textContent = '';
      const pick = (name, label) => bar.append(h('button', { class: 'PdfBar-btn' + (name === cur ? ' is-active' : ''), text: label, onclick: () => { close(); this.setPinLayer(a, name); this.refresh(); } }));
      pick(null, tr('Sin capa'));
      this.layers().forEach(l => pick(l.name, l.name));
      bar.append(h('button', { class: 'PdfBar-btn', text: tr('+ Nueva'), onclick: async () => {
        close();
        const name = cleanName((await promptDialog(tr('Nombre de la capa'), '', tr('Ciudades, Peligros, Rutas…'))) || '');
        if (!name) return;
        const v = this.viewState();
        this.setView({ layers: [...new Set([...(v.layers || []), name])] });
        this.setPinLayer(a, name); this.refresh();
      } }));
    } }));
    document.getElementById('layer').append(card);
    card.style.left = Math.max(8, Math.min(window.innerWidth - card.offsetWidth - 8, x)) + 'px';
    card.style.top = Math.max(8, Math.min(window.innerHeight - card.offsetHeight - 8, y + 8)) + 'px';
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  }

  /** Crea el ítem del marcador como hijo del ítem de la imagen y lo deja listo para escribir el nombre. */
  async addPin(p) {
    const app = this.app;
    const anchor = await findAnchor(app, this.fileId);
    const s = app.store;
    if (!s) return;
    const out = app.outline;
    if (out.editing) out.exitEdit();
    this.anchorId = anchor || this.anchorId;
    const active = this.viewState().activeLayer || null;
    const parent = anchor && s.get(anchor) ? anchor : (out.rootId && s.get(out.rootId) ? out.rootId : s.id);
    const id = uid();
    const title = tr('Nuevo lugar');
    const node = out.op(() => {
      if (parent !== s.id && s.get(parent).collapsed) s.update(parent, { collapsed: false });
      return s.create(parent, -1, { content: withLayer(`[📍 ${title}](${mapLink(this.fileId, id)})`, active) });
    });
    const a = { id, file_id: this.fileId, page: 0, kind: 'pin', rects: JSON.stringify([[clamp01(p.x), clamp01(p.y), 0, 0]]), text: '', color: '', node_id: node.id, doc_id: s.id, created: Date.now() };
    this.anns.push(a);
    await api.savePdfAnnotation(a);
    this.placePins();
    this.flash(id);
    // si la capa estaba oculta, se muestra (si no, el pin nuevo no se vería)
    const hl = this.viewState().hiddenLayers || [];
    if (active && hl.includes(active)) this.setView({ hiddenLayers: hl.filter(x => x !== active) });
    // queda seleccionado el nombre dentro del enlace, listo para escribir
    out.edit(node.id, 'content', 4, 4 + title.length);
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
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  close() {
    this.ro.disconnect();
    this.el.remove();
    document.body.classList.remove('has-pdf');
    if (this.app.pdfPanel === this) this.app.pdfPanel = null;
  }
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

const PIN_SVG = '<svg viewBox="0 0 24 32" width="22" height="29"><path d="M12 1C6 1 1.5 5.5 1.5 11.3 1.5 19 12 31 12 31s10.5-12 10.5-19.7C22.5 5.5 18 1 12 1z" fill="var(--pin)" stroke="#fff" stroke-width="2"/><circle cx="12" cy="11.5" r="4" fill="#fff"/></svg>';
