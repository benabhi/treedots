// Dibujos sobre una imagen anotada: texto, lápiz, flecha, línea, rectángulo y elipse.
// Se guardan como anotaciones (kind "shape") unidas al ítem de la imagen, con coordenadas
// relativas a la imagen (0 a 1), así acompañan el zoom. No crean ítems en el outline.
import { api } from './api.js';
import { h, toast, modal, showMenu } from './ui.js';
import { uid } from './store.js';
import { icons } from './icons.js';
import { t as tr, locale } from './i18n.js';

export const DRAW_COLORS = [
  ['#ff3b4f', tr('Rojo')], ['#ffd600', tr('Amarillo')], ['#2fb344', tr('Verde')], ['#2f7ff0', tr('Azul')],
  ['#8a5cf6', tr('Violeta')], ['#111111', tr('Negro')], ['#ffffff', tr('Blanco')],
];
export const TOOLS = [
  ['move', 'toolHand', tr('Mover y seleccionar (V)')],
  ['pin', 'toolPin', tr('Marcador: crea un ítem (M)')],
  ['text', 'toolText', tr('Texto (T)')],
  ['pen', 'toolPen', tr('Lápiz a mano alzada (P)')],
  ['arrow', 'toolArrow', tr('Flecha (A)')],
  ['line', 'toolLine', tr('Línea (L)')],
  ['rect', 'toolRect', tr('Rectángulo (R)')],
  ['ellipse', 'toolEllipse', tr('Elipse (E)')],
];
const SVGNS = 'http://www.w3.org/2000/svg';

function svg(tag, attrs = {}) {
  const el = document.createElementNS(SVGNS, tag);
  for (const k in attrs) if (attrs[k] != null) el.setAttribute(k, attrs[k]);
  return el;
}

/** Grosor del trazo en píxeles de la imagen (nivel 1, 2 o 3). */
export function strokePx(W, H, level) { return Math.max(W, H) / 420 * [1, 1, 2, 3.6][level || 2]; }
export function fontPx(W, H, level) { return Math.max(W, H) / 34 * [1, 0.8, 1, 1.45][level || 2]; }

/** Agrega a un <svg> (viewBox = tamaño de la imagen) los elementos de un dibujo. */
export function drawShape(parent, sh, W, H, { hit = false, id = null } = {}) {
  const g = svg('g', { 'data-ann': id, class: 'DrawShape' });
  const sw = strokePx(W, H, sh.w);
  const pts = (sh.pts || []).map(([x, y]) => [x * W, y * H]);
  const stroke = { stroke: sh.color, 'stroke-width': sw, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  const els = [];
  if (sh.t === 'pen' && pts.length) {
    els.push(svg('path', { d: 'M' + pts.map(p => p.map(v => v.toFixed(1)).join(' ')).join(' L'), ...stroke }));
  } else if ((sh.t === 'line' || sh.t === 'arrow') && pts.length >= 2) {
    const [[x1, y1], [x2, y2]] = pts;
    const c = ctrlPoint(sh, W, H);
    els.push(c ? svg('path', { d: `M${x1} ${y1} Q${c[0]} ${c[1]} ${x2} ${y2}`, ...stroke }) : svg('line', { x1, y1, x2, y2, ...stroke }));
    if (sh.t === 'arrow') {
      // con curva, la punta sigue la tangente al final (del punto de control hacia el extremo)
      const [fx, fy] = c || [x1, y1];
      const ang = Math.atan2(y2 - fy, x2 - fx), len = sw * 4.2, spread = 0.45;
      const p1 = [x2 - len * Math.cos(ang - spread), y2 - len * Math.sin(ang - spread)];
      const p2 = [x2 - len * Math.cos(ang + spread), y2 - len * Math.sin(ang + spread)];
      els.push(svg('path', { d: `M${p1.join(' ')} L${x2} ${y2} L${p2.join(' ')} Z`, fill: sh.color, stroke: sh.color, 'stroke-width': sw, 'stroke-linejoin': 'round' }));
    }
  } else if ((sh.t === 'rect' || sh.t === 'ellipse') && pts.length >= 2) {
    const [[x1, y1], [x2, y2]] = pts;
    const x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), hh = Math.abs(y2 - y1);
    els.push(sh.t === 'rect' ? svg('rect', { x, y, width: w, height: hh, rx: sw, ...stroke }) : svg('ellipse', { cx: x + w / 2, cy: y + hh / 2, rx: w / 2, ry: hh / 2, ...stroke }));
  } else if (sh.t === 'text' && pts.length) {
    const fs = fontPx(W, H, sh.w);
    const t = svg('text', { x: pts[0][0], y: pts[0][1], 'font-size': fs, fill: sh.color, 'font-family': 'Source Sans 3, Segoe UI, sans-serif', 'font-weight': 600,
      stroke: isLight(sh.color) ? '#222' : '#fff', 'stroke-width': fs / 7, 'paint-order': 'stroke', 'stroke-linejoin': 'round', 'dominant-baseline': 'hanging' });
    (sh.text || '').split('\n').forEach((line, i) => { const sp = svg('tspan', { x: pts[0][0], dy: i ? fs * 1.2 : 0 }); sp.textContent = line || ' '; t.append(sp); });
    els.push(t);
  }
  if (hit && els.length) {
    // área invisible más ancha para poder agarrar trazos finos
    for (const el of els) {
      const c = el.cloneNode(true);
      c.setAttribute('stroke', 'transparent'); c.setAttribute('class', 'DrawHit');
      if (sh.t !== 'text') c.setAttribute('stroke-width', Math.max(sw * 3, Math.max(W, H) / 120));
      // rectángulos, elipses y textos se agarran también por dentro
      c.setAttribute('fill', sh.t === 'rect' || sh.t === 'ellipse' || sh.t === 'text' ? 'transparent' : 'none');
      g.append(c);
    }
  }
  els.forEach(el => g.append(el));
  parent.append(g);
  return g;
}

/** Curva de una línea o flecha: sh.c es el punto de la curva en su mitad (relativo). Devuelve el punto de control en píxeles, o null si es recta. */
function ctrlPoint(sh, W, H) {
  if (!sh.c || !sh.pts || sh.pts.length < 2) return null;
  const [[x1, y1], [x2, y2]] = sh.pts;
  return [(2 * sh.c[0] - (x1 + x2) / 2) * W, (2 * sh.c[1] - (y1 + y2) / 2) * H];
}

/** Punto medio de la línea o flecha (sobre la curva si está curvada), relativo. */
function midPoint(sh) {
  if (sh.c) return sh.c;
  const [[x1, y1], [x2, y2]] = sh.pts;
  return [(x1 + x2) / 2, (y1 + y2) / 2];
}

/** Puntitos de edición de un dibujo: [tipo, [x, y]] en coordenadas relativas. */
function handlesOf(sh) {
  const pts = sh.pts || [];
  if ((sh.t === 'line' || sh.t === 'arrow') && pts.length >= 2) return [['p0', pts[0]], ['p1', pts[1]], ['c', midPoint(sh)]];
  if ((sh.t === 'rect' || sh.t === 'ellipse') && pts.length >= 2) {
    const [[x1, y1], [x2, y2]] = pts;
    return [['0,0', [x1, y1]], ['1,0', [x2, y1]], ['0,1', [x1, y2]], ['1,1', [x2, y2]]];
  }
  return [];
}

/** Largo de una línea en píxeles de la imagen (si es curva, sumando tramos). */
function lengthPx(sh, W, H) {
  const [[x1, y1], [x2, y2]] = sh.pts.map(([x, y]) => [x * W, y * H]);
  const c = ctrlPoint(sh, W, H);
  if (!c) return Math.hypot(x2 - x1, y2 - y1);
  let len = 0, px = x1, py = y1;
  for (let i = 1; i <= 40; i++) {
    const t = i / 40, u = 1 - t;
    const x = u * u * x1 + 2 * u * t * c[0] + t * t * x2, y = u * u * y1 + 2 * u * t * c[1] + t * t * y2;
    len += Math.hypot(x - px, y - py); px = x; py = y;
  }
  return len;
}

/** "12,5 km" a partir de la escala del mapa. */
function formatLength(px, scale) {
  const v = px * scale.perPx;
  const n = v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
  return n.toLocaleString(locale) + (scale.unit ? ' ' + scale.unit : '');
}

/** Rótulo con la medida en el medio de una línea. */
function drawMeasure(parent, sh, W, H, scale) {
  const [mx, my] = midPoint(sh);
  const fs = fontPx(W, H, 1) * 0.9;
  const t = svg('text', { class: 'DrawMeasure', x: mx * W, y: my * H - fs * 0.35, 'font-size': fs, fill: '#222', 'text-anchor': 'middle',
    'font-family': 'Source Sans 3, Segoe UI, sans-serif', 'font-weight': 600, stroke: '#fff', 'stroke-width': fs / 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round' });
  t.textContent = formatLength(lengthPx(sh, W, H), scale);
  parent.append(t);
}

function isLight(hex) {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 170;
}

/** Caja de un dibujo en coordenadas relativas. */
function bounds(sh, W, H) {
  const pts = sh.pts || [];
  if (sh.t === 'text') {
    const fs = fontPx(W, H, sh.w) / H, lines = (sh.text || '').split('\n');
    const wch = Math.max(...lines.map(l => l.length)) * fontPx(W, H, sh.w) * 0.55 / W;
    return [pts[0][0], pts[0][1], pts[0][0] + wch, pts[0][1] + fs * 1.2 * lines.length];
  }
  const all = sh.c ? [...pts, sh.c] : pts;
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * Agrega a MapPanel la capa de dibujo. Se llama una vez desde el constructor del panel.
 */
export function installDrawing(panel) {
  Object.assign(panel, drawingMethods);
  panel.shapes = [];
  panel.tool = 'move';
  panel.undoStack = [];
  panel.drawSvg = svg('svg', { class: 'MapView-draw' });
  panel.view.tabIndex = 0;
  panel.buildTools();
}

const drawingMethods = {
  style() {
    const v = this.viewState();
    return { color: v.drawColor || DRAW_COLORS[0][0], w: v.drawWidth || 2 };
  },

  buildTools() {
    this.toolBtns = TOOLS.map(([k, icon, title]) => h('button', { class: 'MapTools-btn', 'data-tool': k, title, html: icons[icon], onclick: () => this.setTool(k) }));
    this.drawColorBtns = DRAW_COLORS.map(([c, label]) => h('button', { class: 'MapTools-color', title: label, 'data-color': c, style: { background: c }, onclick: () => { this.setView({ drawColor: c }); this.restyleSelected({ color: c }); } }));
    this.widthBtns = [1, 2, 3].map(w => h('button', { class: 'MapTools-width', title: [tr('Fino'), tr('Medio'), tr('Grueso')][w - 1], 'data-w': w, onclick: () => { this.setView({ drawWidth: w }); this.restyleSelected({ w }); } }, h('span', { style: { height: [0, 2, 4, 7][w] + 'px' } })));
    this.exportBtn = h('button', { class: 'PdfPanel-btn MapTools-text', html: icons.save + '<span>PNG</span>', title: tr('Guardar como imagen PNG, con los dibujos'), onclick: (e) => {
      const go = (dest) => this.exportImage(dest).catch(err => toast(tr('No se pudo guardar la imagen: ') + err));
      showMenu([
        { label: tr('Guardar en la PC…'), icon: 'download', action: () => go('pc') },
        { label: tr('Agregar al documento (debajo del ítem)'), icon: 'image', action: () => go('doc') },
      ], e.currentTarget.getBoundingClientRect(), { align: 'right' });
    } });
    // color y grosor en un solo botón: muestra los actuales y abre un menú con todos
    this.brushDot = h('i', { class: 'MapTools-brushDot' });
    this.brushLine = h('u', { class: 'MapTools-brushLine' });
    this.brushPop = h('div', { class: 'MapTools-brushPop' },
      h('div', { class: 'MapTools-popLabel', text: tr('Color') }),
      h('div', { class: 'MapTools-popRow is-colors' }, ...this.drawColorBtns),
      h('div', { class: 'MapTools-popLabel', text: tr('Grosor') }),
      h('div', { class: 'MapTools-popRow' }, ...this.widthBtns));
    this.brushBtn = h('button', { class: 'MapTools-brush', title: tr('Color y grosor del dibujo'), onclick: (e) => {
      const b = e.currentTarget;
      b.classList.add('is-open');
      showMenu([{ custom: this.brushPop }], b.getBoundingClientRect(), { onClose: () => b.classList.remove('is-open') });
    } }, this.brushDot, this.brushLine, h('span', { class: 'MapTools-caret', html: icons.expand }));
    const [nav, draw] = [this.toolBtns.slice(0, 2), this.toolBtns.slice(2)];
    this.tools = h('div', { class: 'MapTools' },
      h('span', { class: 'MapTools-group' }, ...nav),
      h('span', { class: 'MapTools-group' }, ...draw),
      h('span', { class: 'MapTools-group' }, this.brushBtn));
    this.setTool('move');
  },

  setTool(t) {
    this.tool = t;
    this.toolBtns.forEach(b => b.classList.toggle('is-active', b.dataset.tool === t));
    TOOLS.forEach(([k]) => this.view.classList.toggle('tool-' + k, k === t));
    if (t !== 'move') this.select(null);
  },

  syncTools() {
    const st = this.style(), v = this.viewState();
    this.drawColorBtns.forEach(b => b.classList.toggle('is-active', b.dataset.color === st.color));
    this.widthBtns.forEach(b => b.classList.toggle('is-active', Number(b.dataset.w) === st.w));
    this.brushDot.style.background = st.color;
    this.brushLine.style.background = st.color;
    this.brushLine.style.height = [0, 2, 4, 6][st.w] + 'px';
    this.drawSvg.style.display = v.hideDrawings ? 'none' : '';
  },

  shapeOf(a) { try { return JSON.parse(a.rects); } catch { return null; } },

  liveShapes() { return this.shapes.filter(a => this.nodeOf(a) !== null); },

  /** Dibujos que se ven (los de capas ocultas no). */
  visibleShapes() {
    const hidden = new Set(this.viewState().hiddenLayers || []);
    return this.liveShapes().filter(a => { const l = this.shapeOf(a)?.layer; return !l || !hidden.has(l); });
  },

  renderShapes() {
    if (!this.W) return;
    const svgEl = this.drawSvg;
    svgEl.setAttribute('viewBox', `0 0 ${this.W} ${this.H}`);
    svgEl.setAttribute('width', this.W); svgEl.setAttribute('height', this.H);
    svgEl.textContent = '';
    for (const a of this.visibleShapes()) {
      const sh = this.shapeOf(a);
      if (!sh || a.id === this.editingText) continue;
      const g = drawShape(svgEl, sh, this.W, this.H, { hit: true, id: a.id });
      const scale = this.viewState().scale;
      if (scale && sh.t === 'line' && sh.pts.length >= 2) drawMeasure(g, sh, this.W, this.H, scale);
      if (this.selected === a.id) {
        g.classList.add('is-selected');
        const [x1, y1, x2, y2] = bounds(sh, this.W, this.H);
        const pad = strokePx(this.W, this.H, 3);
        // puntitos: extremos y curva (líneas y flechas), esquinas (rectángulos y elipses)
        const r = 5.5 / this.s, sw = 1.6 / this.s;
        for (const [kind, [hx, hy]] of handlesOf(sh)) {
          g.append(svg('circle', { class: 'DrawHandle' + (kind === 'c' ? ' is-curve' : ''), 'data-ann': a.id, 'data-kind': kind, cx: hx * this.W, cy: hy * this.H, r, 'stroke-width': sw }));
        }
        g.prepend(svg('rect', { class: 'DrawSel', x: x1 * this.W - pad, y: y1 * this.H - pad, width: (x2 - x1) * this.W + pad * 2, height: (y2 - y1) * this.H + pad * 2, 'stroke-width': pad / 2.5, 'stroke-dasharray': `${pad} ${pad}` }));
      }
    }
    if (this.draft) drawShape(svgEl, this.draft, this.W, this.H);
  },

  select(id) { this.selected = id; this.renderShapes(); },

  async saveShape(a) { await api.savePdfAnnotation(a).catch(e => toast(tr('No se pudo guardar el dibujo: ') + e)); },

  async addShape(sh) {
    const anchor = this.anchorId || await findAnchorLazy(this);
    const st = this.app.store;
    if (!anchor || !st) { toast(tr('No encuentro el ítem de la imagen')); return null; }
    const layer = this.viewState().activeLayer;
    if (layer && !sh.layer) sh.layer = layer;
    const a = { id: uid(), file_id: this.fileId, page: 0, kind: 'shape', rects: JSON.stringify(sh), text: sh.text || '', color: sh.color, node_id: anchor, doc_id: st.id, created: Date.now() };
    this.shapes.push(a);
    this.undoStack.push({ type: 'add', id: a.id });
    await this.saveShape(a);
    this.renderShapes();
    return a;
  },

  async deleteShape(id, record = true) {
    const i = this.shapes.findIndex(a => a.id === id);
    if (i < 0) return;
    const [a] = this.shapes.splice(i, 1);
    if (record) this.undoStack.push({ type: 'del', ann: a });
    if (this.selected === id) this.selected = null;
    await api.deletePdfAnnotation(id).catch(() => {});
    this.renderShapes();
  },

  async undoDraw() {
    const op = this.undoStack.pop();
    if (!op) { toast(tr('No hay nada para deshacer en el dibujo')); return; }
    if (op.type === 'add') await this.deleteShape(op.id, false);
    else if (op.type === 'del') { this.shapes.push(op.ann); await this.saveShape(op.ann); }
    else if (op.type === 'edit') { const a = this.shapes.find(x => x.id === op.id); if (a) { a.rects = op.prev; await this.saveShape(a); } }
    this.renderShapes();
  },

  restyleSelected(patch) {
    const a = this.selected && this.shapes.find(x => x.id === this.selected);
    if (!a) return;
    const sh = this.shapeOf(a);
    this.undoStack.push({ type: 'edit', id: a.id, prev: a.rects });
    Object.assign(sh, patch);
    a.rects = JSON.stringify(sh); a.color = sh.color;
    this.saveShape(a);
    this.renderShapes();
  },

  /** Clic derecho en un dibujo: su capa, y borrarlo. */
  shapeMenu(a, x, y) {
    this.select(a.id);
    document.querySelectorAll('.PdfBar').forEach(b => b.remove());
    const bar = h('div', { class: 'PdfBar' });
    const close = () => { bar.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = (ev) => { if (!bar.contains(ev.target)) close(); };
    const cur = this.shapeOf(a)?.layer || null;
    const setLayer = (name) => {
      const sh = this.shapeOf(a);
      this.undoStack.push({ type: 'edit', id: a.id, prev: a.rects });
      if (name) sh.layer = name; else delete sh.layer;
      a.rects = JSON.stringify(sh);
      this.saveShape(a);
      this.refresh();
    };
    bar.append(h('span', { class: 'PdfBar-label', text: tr('Capa:') }));
    const pick = (name, label) => bar.append(h('button', { class: 'PdfBar-btn' + (name === cur ? ' is-active' : ''), text: label, onclick: () => { close(); setLayer(name); } }));
    pick(null, tr('Sin capa'));
    this.layers().forEach(l => pick(l.name, l.name));
    bar.append(h('button', { class: 'PdfBar-btn', text: tr('+ Nueva'), onclick: async () => {
      close();
      const { promptDialog } = await import('./ui.js');
      const name = ((await promptDialog(tr('Nombre de la capa'), '', tr('Ciudades, Peligros, Rutas…'))) || '').replace(/[\[\]\n]/g, ' ').replace(/\s+/g, ' ').trim();
        this.view.focus({ preventScroll: true });
      if (!name) return;
      const v = this.viewState();
      this.setView({ layers: [...new Set([...(v.layers || []), name])] });
      setLayer(name);
    } }));
    const sh0 = this.shapeOf(a);
    if (sh0 && (sh0.t === 'line' || sh0.t === 'arrow')) {
      bar.append(h('button', { class: 'PdfBar-btn', text: tr('Usar como escala'), title: tr('Decí cuánto mide esta línea en la realidad y las líneas muestran su largo'), onclick: async () => {
        close();
        const { promptDialog } = await import('./ui.js');
        const ans = await promptDialog(tr('¿Cuánto mide esta línea?'), '', tr('Por ejemplo: 10 km, 250 m, 3 leguas'));
        this.view.focus({ preventScroll: true });
        const m = /^\s*([\d.,]+)\s*(.*)$/.exec(ans || '');
        const val = m && parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
        if (!val) { if (ans) toast(tr('Escribí un número, por ejemplo: 10 km')); return; }
        this.setView({ scale: { perPx: val / lengthPx(this.shapeOf(a), this.W, this.H), unit: m[2].trim() } });
        toast(tr('Listo: las líneas muestran su largo'));
      } }));
    }
    if (this.viewState().scale) bar.append(h('button', { class: 'PdfBar-btn', text: tr('Quitar escala'), onclick: () => { close(); this.setView({ scale: null }); } }));
    bar.append(h('button', { class: 'PdfBar-btn', text: tr('Borrar'), onclick: () => { close(); this.deleteShape(a.id); } }));
    document.getElementById('layer').append(bar);
    bar.style.left = Math.min(window.innerWidth - bar.offsetWidth - 8, x) + 'px';
    bar.style.top = Math.min(window.innerHeight - 40, y + 8) + 'px';
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  },

  /** Editar un texto existente, en el mismo lugar. */
  editText(a) {
    const sh = this.shapeOf(a);
    this.textBox(sh, (text) => {
      if (!text.trim()) { this.deleteShape(a.id); return; }
      if (text === sh.text) return;
      this.undoStack.push({ type: 'edit', id: a.id, prev: a.rects });
      sh.text = text;
      a.rects = JSON.stringify(sh); a.text = text;
      this.saveShape(a);
      this.renderShapes();
    }, a.id);
  },

  /**
   * Cuadro para escribir directo sobre la imagen. Enter termina, Shift+Enter hace otra línea,
   * Esc cancela; hacer clic afuera también termina.
   */
  textBox(sh, done, hideId = null) {
    this.closeTextBox && this.closeTextBox(true);
    const fs = fontPx(this.W, this.H, sh.w) * this.s;
    const ta = h('textarea', { class: 'DrawTextBox', spellcheck: 'false', rows: 1 });
    ta.value = sh.text || '';
    const left = this.tx + sh.pts[0][0] * this.W * this.s, top = this.ty + sh.pts[0][1] * this.H * this.s;
    Object.assign(ta.style, { left: left + 'px', top: top + 'px', fontSize: fs + 'px', lineHeight: '1.2', color: sh.color,
      WebkitTextStroke: '0', textShadow: isLight(sh.color) ? '0 0 2px #222, 0 0 2px #222' : '0 0 2px #fff, 0 0 2px #fff' });
    const fit = () => {
      ta.style.height = 'auto'; ta.style.width = 'auto';
      const lines = ta.value.split('\n');
      ta.style.width = Math.max(fs * 2, Math.max(...lines.map(l => l.length)) * fs * 0.6 + fs) + 'px';
      ta.style.height = ta.scrollHeight + 'px';
    };
    let finished = false;
    const finish = (ok) => {
      if (finished) return;
      finished = true;
      this.closeTextBox = null;
      const text = ta.value.replace(/\s+$/, '');
      ta.remove();
      this.editingText = null;
      if (ok) done(text); else this.renderShapes();
      this.view.focus({ preventScroll: true });
    };
    this.closeTextBox = finish;
    ta.addEventListener('input', fit);
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
    });
    ta.addEventListener('mousedown', (e) => e.stopPropagation());
    ta.addEventListener('blur', () => finish(true));
    this.editingText = hideId;
    this.renderShapes();
    this.view.append(ta);
    fit();
    ta.focus();
    ta.select();
  },

  /** Mouse con una herramienta de dibujo. Devuelve true si lo manejó. */
  drawMouseDown(e) {
    const t = this.tool;
    const st = this.style();
    const p0 = this.toImage(e.clientX, e.clientY);
    if (t === 'pin') {
      if (p0.x >= 0 && p0.y >= 0 && p0.x <= 1 && p0.y <= 1) this.addPin(p0).catch(err => toast(tr('No se pudo agregar el marcador: ') + err));
      return true;
    }
    if (t === 'text') {
      const sh = { t: 'text', pts: [[p0.x, p0.y]], color: st.color, w: st.w, text: '' };
      // se crea al soltar el mouse: si no, el clic le saca el foco al cuadro
      const up = () => {
        document.removeEventListener('mouseup', up);
        this.textBox(sh, (text) => { if (text.trim()) this.addShape({ ...sh, text }); });
      };
      document.addEventListener('mouseup', up);
      return true;
    }
    if (!['pen', 'arrow', 'line', 'rect', 'ellipse'].includes(t)) return false;
    this.draft = { t, pts: [[p0.x, p0.y], [p0.x, p0.y]], color: st.color, w: st.w };
    if (t === 'pen') this.draft.pts = [[p0.x, p0.y]];
    const move = (ev) => {
      const p = this.toImage(ev.clientX, ev.clientY);
      if (t === 'pen') {
        const last = this.draft.pts[this.draft.pts.length - 1];
        if (Math.hypot((p.x - last[0]) * this.W, (p.y - last[1]) * this.H) * this.s > 2) this.draft.pts.push([p.x, p.y]);
      } else {
        let q = [p.x, p.y];
        if (ev.shiftKey && (t === 'line' || t === 'arrow')) {
          // Shift: ángulos de 45°
          const dx = (p.x - p0.x) * this.W, dy = (p.y - p0.y) * this.H, ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
          q = [p0.x + Math.cos(ang) * len / this.W, p0.y + Math.sin(ang) * len / this.H];
        } else if (ev.shiftKey) {
          const side = Math.max(Math.abs(p.x - p0.x) * this.W, Math.abs(p.y - p0.y) * this.H);
          q = [p0.x + Math.sign(p.x - p0.x || 1) * side / this.W, p0.y + Math.sign(p.y - p0.y || 1) * side / this.H];
        }
        this.draft.pts[1] = q;
      }
      this.renderShapes();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      const d = this.draft; this.draft = null;
      const r = d.pts.length > 1 ? Math.hypot((d.pts[d.pts.length - 1][0] - d.pts[0][0]) * this.W, (d.pts[d.pts.length - 1][1] - d.pts[0][1]) * this.H) * this.s : 0;
      if ((d.t === 'pen' && d.pts.length > 1) || r > 4) {
        d.pts = d.pts.map(([x, y]) => [Math.round(x * 100000) / 100000, Math.round(y * 100000) / 100000]);
        this.addShape(d);
      } else this.renderShapes();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    return true;
  },

  /** Con la herramienta Mover: clic en un dibujo lo selecciona y arrastrarlo lo mueve. */
  shapeMouseDown(e) {
    const handle = e.target.closest && e.target.closest('.DrawHandle');
    if (handle) return this.handleDrag(e, this.shapes.find(x => x.id === handle.dataset.ann), handle.dataset.kind);
    const g = e.target.closest && e.target.closest('.DrawShape');
    const a = g && this.shapes.find(x => x.id === g.dataset.ann);
    if (!a) { if (this.selected) this.select(null); return false; }
    // doble clic propio: al elegir se vuelve a dibujar el SVG y el dblclick del navegador se pierde
    const now = Date.now(), last = this.lastShapeClick;
    this.lastShapeClick = { id: a.id, time: now };
    if (last && last.id === a.id && now - last.time < 450) {
      this.lastShapeClick = null;
      if (this.shapeOf(a)?.t === 'text') { this.editText(a); return true; }
    }
    this.select(a.id);
    const start = this.toImage(e.clientX, e.clientY);
    const orig = this.shapeOf(a);
    const prev = a.rects;
    let moved = false;
    const move = (ev) => {
      const p = this.toImage(ev.clientX, ev.clientY);
      const dx = p.x - start.x, dy = p.y - start.y;
      if (!moved && Math.hypot(dx * this.W, dy * this.H) * this.s < 3) return;
      moved = true;
      a.rects = JSON.stringify({ ...orig, pts: orig.pts.map(([x, y]) => [x + dx, y + dy]), ...(orig.c ? { c: [orig.c[0] + dx, orig.c[1] + dy] } : {}) });
      this.renderShapes();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      if (moved) { this.undoStack.push({ type: 'edit', id: a.id, prev }); this.saveShape(a); }
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    return true;
  },

  /**
   * Arrastrar un puntito: los extremos estiran la línea o flecha, el del medio la curva
   * (cerca de la recta vuelve a ser recta) y las esquinas cambian el tamaño de rectángulos y elipses.
   */
  handleDrag(e, a, kind) {
    if (!a) return false;
    const orig = this.shapeOf(a), prev = a.rects;
    let moved = false;
    const move = (ev) => {
      const p = this.toImage(ev.clientX, ev.clientY);
      moved = true;
      const sh = JSON.parse(JSON.stringify(orig));
      if (kind === 'c') {
        sh.c = [p.x, p.y];
        const [[x1, y1], [x2, y2]] = orig.pts;
        // distancia (en pantalla) del puntito a la recta entre los extremos
        const ax = x1 * this.W, ay = y1 * this.H, bx = x2 * this.W, by = y2 * this.H, px = p.x * this.W, py = p.y * this.H;
        const len = Math.hypot(bx - ax, by - ay) || 1;
        if (Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len * this.s < 6) delete sh.c;
      } else if (kind === 'p0' || kind === 'p1') {
        const i = kind === 'p0' ? 0 : 1;
        if (orig.c) {
          // la curva acompaña: el punto medio se corre la mitad de lo que se corre el extremo
          const dx = p.x - orig.pts[i][0], dy = p.y - orig.pts[i][1];
          sh.c = [orig.c[0] + dx / 2, orig.c[1] + dy / 2];
        }
        sh.pts[i] = [p.x, p.y];
      } else {
        const [cx, cy] = kind.split(',').map(Number);
        sh.pts[cx][0] = p.x;
        sh.pts[cy][1] = p.y;
        if (ev.shiftKey) {
          // Shift: cuadrado o círculo, desde la esquina opuesta
          const ox = sh.pts[1 - cx][0], oy = sh.pts[1 - cy][1];
          const side = Math.max(Math.abs(p.x - ox) * this.W, Math.abs(p.y - oy) * this.H);
          sh.pts[cx][0] = ox + Math.sign(p.x - ox || 1) * side / this.W;
          sh.pts[cy][1] = oy + Math.sign(p.y - oy || 1) * side / this.H;
        }
      }
      a.rects = JSON.stringify(sh);
      this.renderShapes();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      if (moved && a.rects !== prev) { this.undoStack.push({ type: 'edit', id: a.id, prev }); this.saveShape(a); }
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    return true;
  },

  drawKeyDown(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); this.undoDraw(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected) { e.preventDefault(); e.stopPropagation(); this.deleteShape(this.selected); return; }
    if (e.key === 'Escape' && (this.selected || this.tool !== 'move')) { e.preventDefault(); e.stopPropagation(); this.select(null); this.setTool('move'); return; }
    if (!ctrl && !e.altKey && e.target === this.view) {
      const k = { v: 'move', m: 'pin', t: 'text', p: 'pen', a: 'arrow', l: 'line', r: 'rect', e: 'ellipse' }[e.key.toLowerCase()];
      if (k) { e.preventDefault(); e.stopPropagation(); this.setTool(k); }
    }
  },

  /** Copia PNG de la imagen con los dibujos, como hijo del ítem de la imagen. */
  async exportImage(dest = 'doc') {
    // si hay marcadores a la vista, preguntar si van en la copia
    const pins = this.visibleAnns ? this.visibleAnns() : [];
    let withPins = false;
    if (pins.length) {
      withPins = await new Promise((resolve) => {
        let done = false;
        modal({
          title: tr('Guardar como imagen'),
          body: h('div', { text: (pins.length === 1 ? tr('¿Incluir el marcador que se ve ahora, con su nombre?') : tr('¿Incluir los {0} marcadores que se ven ahora, con sus nombres?', pins.length)) }),
          buttons: [
            { label: tr('Solo dibujos'), action: () => { done = true; resolve(false); } },
            { label: tr('Con marcadores'), primary: true, action: () => { done = true; resolve(true); } },
          ],
          width: 420,
          onClose: () => { if (!done) resolve(null); },
        });
      });
      if (withPins === null) return;
    }
    const max = 4096, k = Math.min(1, max / Math.max(this.W, this.H));
    const cw = Math.round(this.W * k), chh = Math.round(this.H * k);
    const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = chh;
    const ctx = canvas.getContext('2d');
    const base = await loadImage(api.imageUrl(this.fileId), true);
    ctx.drawImage(base, 0, 0, cw, chh);
    const out = svg('svg', { xmlns: SVGNS, viewBox: `0 0 ${this.W} ${this.H}`, width: cw, height: chh });
    const scale = this.viewState().scale;
    for (const a of this.visibleShapes()) {
      const sh = this.shapeOf(a);
      if (!sh) continue;
      drawShape(out, sh, this.W, this.H);
      if (scale && sh.t === 'line' && sh.pts.length >= 2) drawMeasure(out, sh, this.W, this.H, scale);
    }
    if (withPins) for (const a of pins) drawPin(out, this.pinInfo(a), this.W, this.H, !this.viewState().hideLabels);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(out)], { type: 'image/svg+xml' }));
    try { ctx.drawImage(await loadImage(url), 0, 0, cw, chh); } finally { URL.revokeObjectURL(url); }
    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error(tr('imagen vacía'));
    const id = uid();
    const name = (this.name || 'imagen').replace(/\.[a-z0-9]+$/i, '') + '-anotada.png';
    await api.saveBlob(id, new File([blob], name, { type: 'image/png' }));
    if (dest === 'pc') {
      // el archivo temporal de la base no lo usa ningún ítem: se borra solo al abrir la base
      const path = await api.saveFileAs(id, name);
      if (path) toast(tr('Guardado'));
      return;
    }
    const anchor = this.anchorId || await findAnchorLazy(this);
    const s = this.app.store, out2 = this.app.outline;
    if (!anchor || !s || !s.get(anchor)) { toast(tr('No encuentro el ítem de la imagen')); return; }
    if (out2.editing) out2.exitEdit();
    out2.op(() => { if (s.get(anchor).collapsed) s.update(anchor, { collapsed: false }); return s.create(anchor, -1, { content: `![${name}](tdimg:${id})` }); });
    toast(tr('Se agregó la imagen con los dibujos debajo del ítem'));
  },
};

/** Marcador dibujado en la copia PNG: gota del color del ítem y su nombre al lado. */
export function drawPin(parent, { x, y, color, label }, W, H, withLabel) {
  const size = Math.max(W, H) / 28, px = x * W, py = y * H, r = size * 0.36;
  const g = svg('g');
  g.append(svg('path', { d: `M${px} ${py} C${px - r * 0.4} ${py - size * 0.45} ${px - r} ${py - size * 0.55} ${px - r} ${py - size + r} A${r} ${r} 0 1 1 ${px + r} ${py - size + r} C${px + r} ${py - size * 0.55} ${px + r * 0.4} ${py - size * 0.45} ${px} ${py}Z`,
    fill: color, stroke: '#fff', 'stroke-width': size / 14 }));
  g.append(svg('circle', { cx: px, cy: py - size + r, r: r * 0.4, fill: '#fff' }));
  if (withLabel && label) {
    const fs = size * 0.42;
    const t = svg('text', { x: px + r + fs * 0.3, y: py - size + r, 'font-size': fs, fill: '#222', 'font-family': 'Source Sans 3, Segoe UI, sans-serif', 'font-weight': 600,
      stroke: '#fff', 'stroke-width': fs / 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round', 'dominant-baseline': 'middle' });
    t.textContent = label;
    g.append(t);
  }
  parent.append(g);
}

function loadImage(src, cors = false) {
  return new Promise((res, rej) => {
    const im = new Image();
    if (cors && !src.startsWith('data:') && !src.startsWith('blob:')) im.crossOrigin = 'anonymous';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(tr('no se pudo cargar la imagen')));
    im.src = src;
  });
}

async function findAnchorLazy(panel) {
  const { findAnchor } = await import('./pdf.js');
  panel.anchorId = await findAnchor(panel.app, panel.fileId);
  return panel.anchorId;
}
