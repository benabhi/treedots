// Dibujos sobre una imagen anotada: texto, lápiz, flecha, línea, rectángulo y elipse.
// Se guardan como anotaciones (kind "shape") unidas al ítem de la imagen, con coordenadas
// relativas a la imagen (0 a 1), así acompañan el zoom. No crean ítems en el outline.
import { api } from './api.js';
import { h, toast, promptDialog } from './ui.js';
import { uid } from './store.js';
import { icons } from './icons.js';

export const DRAW_COLORS = [
  ['#ff3b4f', 'Rojo'], ['#ffd600', 'Amarillo'], ['#2fb344', 'Verde'], ['#2f7ff0', 'Azul'],
  ['#8a5cf6', 'Violeta'], ['#111111', 'Negro'], ['#ffffff', 'Blanco'],
];
export const TOOLS = [
  ['move', 'toolHand', 'Mover y seleccionar (V)'],
  ['pin', 'toolPin', 'Marcador: crea un ítem (M)'],
  ['text', 'toolText', 'Texto (T)'],
  ['pen', 'toolPen', 'Lápiz a mano alzada (P)'],
  ['arrow', 'toolArrow', 'Flecha (A)'],
  ['line', 'toolLine', 'Línea (L)'],
  ['rect', 'toolRect', 'Rectángulo (R)'],
  ['ellipse', 'toolEllipse', 'Elipse (E)'],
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
    this.widthBtns = [1, 2, 3].map(w => h('button', { class: 'MapTools-width', title: ['Fino', 'Medio', 'Grueso'][w - 1], 'data-w': w, onclick: () => { this.setView({ drawWidth: w }); this.restyleSelected({ w }); } }, h('span', { style: { height: [0, 2, 4, 7][w] + 'px' } })));
    this.drawToggle = h('button', { class: 'PdfPanel-btn MapTools-text', html: icons.eye + '<span>Dibujos</span>', title: 'Mostrar u ocultar los dibujos y textos', onclick: () => this.setView({ hideDrawings: !this.viewState().hideDrawings }) });
    this.exportBtn = h('button', { class: 'PdfPanel-btn MapTools-text', html: icons.save + '<span>PNG</span>', title: 'Guardar como imagen: crea una copia PNG con los dibujos, como hijo del ítem', onclick: () => this.exportImage().catch(e => toast('No se pudo guardar la imagen: ' + e)) });
    this.tools = h('div', { class: 'MapTools' },
      h('span', { class: 'MapTools-group' }, ...this.toolBtns),
      h('span', { class: 'MapTools-group is-colors' }, ...this.drawColorBtns),
      h('span', { class: 'MapTools-group' }, ...this.widthBtns),
      h('span', { class: 'MapTools-spacer' }), this.drawToggle, this.exportBtn);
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
    this.drawToggle.classList.toggle('is-active', !v.hideDrawings);
    this.drawSvg.style.display = v.hideDrawings ? 'none' : '';
  },

  shapeOf(a) { try { return JSON.parse(a.rects); } catch { return null; } },

  liveShapes() { return this.shapes.filter(a => this.nodeOf(a) !== null); },

  renderShapes() {
    if (!this.W) return;
    const svgEl = this.drawSvg;
    svgEl.setAttribute('viewBox', `0 0 ${this.W} ${this.H}`);
    svgEl.setAttribute('width', this.W); svgEl.setAttribute('height', this.H);
    svgEl.textContent = '';
    for (const a of this.liveShapes()) {
      const sh = this.shapeOf(a);
      if (!sh) continue;
      const g = drawShape(svgEl, sh, this.W, this.H, { hit: true, id: a.id });
      if (this.selected === a.id) {
        g.classList.add('is-selected');
        const [x1, y1, x2, y2] = bounds(sh, this.W, this.H);
        const pad = strokePx(this.W, this.H, 3);
        if (sh.t === 'line' || sh.t === 'arrow') {
          // puntito para curvar: arrastrarlo dobla la línea; llevarlo a la recta la endereza
          const [mx, my] = midPoint(sh);
          g.append(svg('circle', { class: 'DrawHandle', 'data-ann': a.id, cx: mx * this.W, cy: my * this.H, r: pad * 1.2, 'stroke-width': pad / 2.5 }));
        }
        g.prepend(svg('rect', { class: 'DrawSel', x: x1 * this.W - pad, y: y1 * this.H - pad, width: (x2 - x1) * this.W + pad * 2, height: (y2 - y1) * this.H + pad * 2, 'stroke-width': pad / 2.5, 'stroke-dasharray': `${pad} ${pad}` }));
      }
    }
    if (this.draft) drawShape(svgEl, this.draft, this.W, this.H);
  },

  select(id) { this.selected = id; this.renderShapes(); },

  async saveShape(a) { await api.savePdfAnnotation(a).catch(e => toast('No se pudo guardar el dibujo: ' + e)); },

  async addShape(sh) {
    const anchor = this.anchorId || await findAnchorLazy(this);
    const st = this.app.store;
    if (!anchor || !st) { toast('No encuentro el ítem de la imagen'); return null; }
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
    if (!op) { toast('No hay nada para deshacer en el dibujo'); return; }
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

  async editText(a) {
    const sh = this.shapeOf(a);
    const text = ((await promptDialog('Texto', sh.text || '', 'Escribí el texto (\\n = nueva línea)')) ?? null);
    if (text === null) return;
    if (!text.trim()) { await this.deleteShape(a.id); return; }
    this.undoStack.push({ type: 'edit', id: a.id, prev: a.rects });
    sh.text = text.replace(/\\n/g, '\n');
    a.rects = JSON.stringify(sh); a.text = sh.text;
    await this.saveShape(a);
    this.renderShapes();
  },

  /** Mouse con una herramienta de dibujo. Devuelve true si lo manejó. */
  drawMouseDown(e) {
    const t = this.tool;
    const st = this.style();
    const p0 = this.toImage(e.clientX, e.clientY);
    if (t === 'pin') {
      if (p0.x >= 0 && p0.y >= 0 && p0.x <= 1 && p0.y <= 1) this.addPin(p0).catch(err => toast('No se pudo agregar el marcador: ' + err));
      return true;
    }
    if (t === 'text') {
      promptDialog('Texto', '', 'Escribí el texto (\\n = nueva línea)').then((text) => {
        if (text && text.trim()) this.addShape({ t: 'text', pts: [[p0.x, p0.y]], color: st.color, w: st.w, text: text.replace(/\\n/g, '\n') });
      });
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
    if (handle) return this.curveDrag(e, this.shapes.find(x => x.id === handle.dataset.ann));
    const g = e.target.closest && e.target.closest('.DrawShape');
    const a = g && this.shapes.find(x => x.id === g.dataset.ann);
    if (!a) { if (this.selected) this.select(null); return false; }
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

  /** Arrastrar el puntito del medio curva la línea o flecha. Cerca de la recta, vuelve a ser recta. */
  curveDrag(e, a) {
    if (!a) return false;
    const orig = this.shapeOf(a), prev = a.rects;
    let moved = false;
    const move = (ev) => {
      const p = this.toImage(ev.clientX, ev.clientY);
      moved = true;
      const sh = { ...orig, c: [p.x, p.y] };
      const [[x1, y1], [x2, y2]] = orig.pts;
      // distancia (en pantalla) del puntito a la recta entre los extremos
      const ax = x1 * this.W, ay = y1 * this.H, bx = x2 * this.W, by = y2 * this.H, px = p.x * this.W, py = p.y * this.H;
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const dist = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len * this.s;
      if (dist < 6) delete sh.c;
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
  async exportImage() {
    const max = 4096, k = Math.min(1, max / Math.max(this.W, this.H));
    const cw = Math.round(this.W * k), chh = Math.round(this.H * k);
    const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = chh;
    const ctx = canvas.getContext('2d');
    const base = await loadImage(api.imageUrl(this.fileId), true);
    ctx.drawImage(base, 0, 0, cw, chh);
    const out = svg('svg', { xmlns: SVGNS, viewBox: `0 0 ${this.W} ${this.H}`, width: cw, height: chh });
    for (const a of this.liveShapes()) { const sh = this.shapeOf(a); if (sh) drawShape(out, sh, this.W, this.H); }
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(out)], { type: 'image/svg+xml' }));
    try { ctx.drawImage(await loadImage(url), 0, 0, cw, chh); } finally { URL.revokeObjectURL(url); }
    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('imagen vacía');
    const id = uid();
    const name = (this.name || 'imagen').replace(/\.[a-z0-9]+$/i, '') + '-anotada.png';
    await api.saveBlob(id, new File([blob], name, { type: 'image/png' }));
    const anchor = this.anchorId || await findAnchorLazy(this);
    const s = this.app.store, out2 = this.app.outline;
    if (!anchor || !s || !s.get(anchor)) { toast('No encuentro el ítem de la imagen'); return; }
    if (out2.editing) out2.exitEdit();
    out2.op(() => { if (s.get(anchor).collapsed) s.update(anchor, { collapsed: false }); return s.create(anchor, -1, { content: `![${name}](tdimg:${id})` }); });
    toast('Se agregó la imagen con los dibujos debajo del ítem');
  },
};

function loadImage(src, cors = false) {
  return new Promise((res, rej) => {
    const im = new Image();
    if (cors && !src.startsWith('data:') && !src.startsWith('blob:')) im.crossOrigin = 'anonymous';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('no se pudo cargar la imagen'));
    im.src = src;
  });
}

async function findAnchorLazy(panel) {
  const { findAnchor } = await import('./pdf.js');
  panel.anchorId = await findAnchor(panel.app, panel.fileId);
  return panel.anchorId;
}
