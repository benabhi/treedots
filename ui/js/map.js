// Imagen como mapa: se abre en un panel a la derecha con zoom (rueda) y arrastre. Doble clic pone un
// marcador, que es un ítem hijo del ítem de la imagen; sus hijos son las notas de ese lugar.
// Clic en un marcador va a su ítem; el enlace 📍 del ítem centra el mapa en el marcador.
import { api } from './api.js';
import { h, toast } from './ui.js';
import { uid } from './store.js';
import { icons } from './icons.js';
import { plain } from './markup.js';
import { rememberAnchor, findAnchor, PDF_COLORS } from './pdf.js';

// Mismos colores que los resaltados de PDF; el color sale de la etiqueta de color del ítem.
const PIN_COLORS = { 0: '#ff6478', 1: '#ff6478', 2: '#f08c00', 3: '#ffd600', 4: '#50c864', 5: '#4696ff', 6: '#9664ff' };

export function mapLink(fileId, ann) { return `treedots://map/${fileId}${ann ? '?ann=' + ann : ''}`; }

export function parseMapLink(href) {
  const m = /^treedots:\/\/map\/([^?#\s]+)(?:\?([^#\s]*))?/.exec(href || '');
  if (!m) return null;
  return { fileId: m[1], ann: new URLSearchParams(m[2] || '').get('ann') };
}

/** Abre la imagen como mapa. anchor: { doc, node } del ítem que la tiene (ahí van los marcadores). */
export async function openMap(app, fileId, name, { ann = null, anchor = null } = {}) {
  const info = rememberAnchor(app, fileId, anchor, name);
  name = name || info.name || 'Mapa';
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
  openMap(app, l.fileId, null, { ann: l.ann }).catch(e => toast('No se pudo abrir el mapa: ' + e));
  return true;
}

/** Texto del marcador: el del ítem sin el enlace 📍. */
function pinLabel(content) {
  return plain(content.replace(/\[📍\]\(treedots:\/\/map\/[^)]*\)/g, '')).trim() || 'Sin nombre';
}

class MapPanel {
  constructor(app, fileId, name) {
    this.app = app; this.fileId = fileId; this.name = name;
    this.anns = []; this.s = 1; this.tx = 0; this.ty = 0;
    const btn = (title, text, fn) => h('button', { class: 'PdfPanel-btn', title, text, onclick: fn });
    this.view = h('div', { class: 'MapView' });
    this.stage = h('div', { class: 'MapView-stage' });
    this.pins = h('div', { class: 'MapView-pins' });
    this.view.append(this.stage, this.pins, h('div', { class: 'MapView-hint', text: 'Doble clic: poner un marcador · Clic derecho en un marcador: color · Rueda: zoom · Arrastrar: mover' }));
    this.el = h('aside', { class: 'PdfPanel MapPanel' },
      h('div', { class: 'PdfPanel-resizer', title: 'Arrastrá para cambiar el ancho' }),
      h('div', { class: 'PdfPanel-header' },
        h('span', { class: 'PdfPanel-title', text: name, title: name }),
        h('span', { class: 'PdfPanel-tools' },
          btn('Alejar', '−', () => this.zoomBy(1 / 1.3)),
          btn('Acercar', '+', () => this.zoomBy(1.3)),
          btn('Ver todo el mapa', 'Ajustar', () => this.fit()),
          h('span', { class: 'PdfPanel-close', text: '×', title: 'Cerrar el mapa (Esc)', onclick: () => this.close() }))),
      this.view);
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
      this.img.onerror = () => rej(new Error('no se pudo cargar la imagen'));
      this.img.src = api.imageUrl(this.fileId);
    });
    this.W = this.img.naturalWidth; this.H = this.img.naturalHeight;
    this.stage.style.width = this.W + 'px'; this.stage.style.height = this.H + 'px';
    this.stage.append(this.img);
    this.anns = (await api.pdfAnnotations(this.fileId).catch(() => [])).filter(a => a.kind === 'pin');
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
  }

  visibleAnns() {
    return this.anns.filter((a) => {
      const st = this.app.stores && this.app.stores.get(a.doc_id);
      return !st || !!st.get(a.node_id);
    });
  }

  pos(a) { try { const r = JSON.parse(a.rects)[0]; return { x: r[0], y: r[1] }; } catch { return { x: 0.5, y: 0.5 }; } }

  /** Dibuja los marcadores (tamaño fijo, no se agrandan con el zoom). */
  placePins() {
    const seen = new Set();
    for (const a of this.visibleAnns()) {
      seen.add(a.id);
      let el = this.pins.querySelector(`.MapPin[data-ann="${a.id}"]`);
      const st = this.app.stores && this.app.stores.get(a.doc_id);
      const n = st && st.get(a.node_id);
      const label = n ? pinLabel(n.content) : (a.text || 'Marcador');
      const color = PIN_COLORS[(n && n.color) || 0];
      if (!el) {
        el = h('div', { class: 'MapPin', 'data-ann': a.id }, h('span', { class: 'MapPin-icon', html: PIN_SVG }), h('span', { class: 'MapPin-label' }));
        this.pins.append(el);
      }
      el.querySelector('.MapPin-label').textContent = label;
      el.title = label;
      el.style.setProperty('--pin', color);
      const p = this.pos(a);
      el.style.left = (this.tx + p.x * this.W * this.s) + 'px';
      el.style.top = (this.ty + p.y * this.H * this.s) + 'px';
    }
    this.pins.querySelectorAll('.MapPin').forEach(el => { if (!seen.has(el.dataset.ann)) el.remove(); });
  }

  refresh() { this.placePins(); }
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
    this.view.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const pin = e.target.closest('.MapPin');
      const sx = e.clientX, sy = e.clientY, tx = this.tx, ty = this.ty;
      let moved = false;
      const a = pin && this.anns.find(x => x.id === pin.dataset.ann);
      if (!pin) this.view.classList.add('is-dragging');
      const move = (ev) => {
        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true;
        if (!moved) return;
        if (a) {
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
        if (a && moved) api.savePdfAnnotation(a).catch(err => toast('No se pudo mover el marcador: ' + err));
        else if (a && !moved) { this.flash(a.id); this.app.goTo(a.doc_id, a.node_id); }
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
    this.view.addEventListener('contextmenu', (e) => {
      const pin = e.target.closest('.MapPin');
      if (!pin) return;
      e.preventDefault();
      this.colorBar(pin.dataset.ann, e.clientX, e.clientY);
    });
    this.view.addEventListener('dblclick', (e) => {
      if (e.target.closest('.MapPin')) return;
      e.preventDefault();
      const p = this.toImage(e.clientX, e.clientY);
      if (p.x < 0 || p.y < 0 || p.x > 1 || p.y > 1) return;
      this.addPin(p).catch(err => toast('No se pudo agregar el marcador: ' + err));
    });
  }

  /** Clic derecho en un marcador: elegir su color (es el color del ítem). */
  colorBar(annId, x, y) {
    const a = this.anns.find(v => v.id === annId);
    const st = a && this.app.stores && this.app.stores.get(a.doc_id);
    if (!st || !st.get(a.node_id)) return;
    document.querySelectorAll('.PdfBar').forEach(b => b.remove());
    const bar = h('div', { class: 'PdfBar' });
    const close = () => { bar.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = (ev) => { if (!bar.contains(ev.target)) close(); };
    for (const [key, label, n] of PDF_COLORS) {
      bar.append(h('button', { class: `PdfBar-color c-${key}`, title: label, onclick: () => {
        const out = this.app.outline;
        if (this.app.store === st) out.op(() => st.update(a.node_id, { color: n }));
        else { st.update(a.node_id, { color: n }); }
        close(); this.placePins();
      } }));
    }
    document.getElementById('layer').append(bar);
    bar.style.left = Math.min(window.innerWidth - bar.offsetWidth - 8, x) + 'px';
    bar.style.top = Math.min(window.innerHeight - 40, y + 8) + 'px';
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
    const parent = anchor || (out.rootId && s.get(out.rootId) ? out.rootId : s.id);
    const id = uid();
    const title = 'Nuevo lugar';
    const node = out.op(() => {
      if (parent !== s.id && s.get(parent).collapsed) s.update(parent, { collapsed: false });
      return s.create(parent, -1, { content: `${title} [📍](${mapLink(this.fileId, id)})` });
    });
    const a = { id, file_id: this.fileId, page: 0, kind: 'pin', rects: JSON.stringify([[clamp01(p.x), clamp01(p.y), 0, 0]]), text: '', color: '', node_id: node.id, doc_id: s.id, created: Date.now() };
    this.anns.push(a);
    await api.savePdfAnnotation(a);
    this.placePins();
    this.flash(id);
    out.edit(node.id, 'content', 0, title.length);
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
