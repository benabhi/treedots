// Anotación de PDFs: el PDF se abre en un panel a la derecha y las notas quedan en un documento propio.
// Resaltar texto crea un ítem con la cita y un enlace al lugar del PDF; Alt+arrastrar (o el botón
// "Recortar") guarda un recorte como imagen. Los ítems son ítems comunes: se enlazan con [[ desde
// cualquier documento. Clic en el enlace abre el PDF en ese lugar; clic en el resaltado va al ítem.
import { api } from './api.js';
import { h, toast } from './ui.js';
import { uid } from './store.js';
import { icons } from './icons.js';

// [clave, nombre, color de etiqueta del ítem (1-6)]
export const PDF_COLORS = [
  ['yellow', 'Amarillo', 3],
  ['green', 'Verde', 4],
  ['blue', 'Azul', 5],
  ['red', 'Rosa', 1],
  ['purple', 'Violeta', 6],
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

const notesMap = (app) => app.settings.pdfNotes || {};

/** Documento de notas del PDF (dentro de la carpeta "PDFs"); lo crea si no existe. */
export async function ensureNotesDoc(app, fileId, name) {
  const map = { ...notesMap(app) };
  const cur = map[fileId];
  if (cur && app.docs.find(d => d.id === cur.doc && d.kind === 'doc')) {
    if (name && cur.name !== name) { map[fileId] = { ...cur, name }; app.setSetting('pdfNotes', map); }
    return cur.doc;
  }
  let folder = app.docs.find(d => d.kind === 'folder' && !d.parent_id && d.title === 'PDFs');
  const now = Date.now();
  if (!folder) {
    const top = app.docs.filter(d => !d.parent_id);
    folder = { id: uid(), parent_id: null, kind: 'folder', title: 'PDFs', position: Math.max(0, ...top.map(d => d.position)) + 1, collapsed: false, created: now, modified: now };
    await api.saveDoc(folder);
  }
  const title = (name || 'PDF').replace(/\.pdf$/i, '');
  const sibs = app.docs.filter(d => d.parent_id === folder.id);
  const doc = { id: uid(), parent_id: folder.id, kind: 'doc', title, position: Math.max(0, ...sibs.map(d => d.position)) + 1, collapsed: false, created: now, modified: now };
  await api.saveDoc(doc);
  // primer ítem: enlace al PDF (así el archivo queda unido a sus notas)
  await api.saveNodes(doc.id, [{
    id: uid(), doc_id: doc.id, parent_id: doc.id, position: 1, content: `[📄 ${title}](${pdfLink(fileId)})`, note: '',
    checked: false, checkbox: false, color: 0, heading: 0, collapsed: false, numbered: false, created: now, modified: now,
  }], []);
  map[fileId] = { doc: doc.id, name: name || title };
  app.setSetting('pdfNotes', map);
  await app.reloadDocs();
  app.renderPane && app.renderPane();
  return doc.id;
}

/** Abre el PDF para anotar. withNotes: además abre su documento de notas a la izquierda. */
export async function openPdf(app, fileId, name, { ann = null, page = null, withNotes = true } = {}) {
  name = name || (notesMap(app)[fileId] || {}).name || 'PDF';
  if (withNotes) {
    const docId = await ensureNotesDoc(app, fileId, name);
    if (!app.store || app.store.id !== docId) await app.openDoc(docId);
  }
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

/** Clic en un enlace treedots://pdf/…: abre el PDF en ese lugar sin cambiar el documento abierto. */
export function openPdfLink(app, href) {
  const l = parsePdfLink(href);
  if (!l) return false;
  openPdf(app, l.fileId, null, { ann: l.ann, page: l.page, withNotes: !l.ann && !l.page })
    .catch(e => toast('No se pudo abrir el PDF: ' + e));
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
    this.areaBtn = btn('image', 'Recortar un área como imagen (o Alt + arrastrar)', () => this.setArea(!this.area), 'Recortar');
    this.body = h('div', { class: 'PdfPanel-pages' });
    this.el = h('aside', { class: 'PdfPanel' },
      h('div', { class: 'PdfPanel-resizer', title: 'Arrastrá para cambiar el ancho' }),
      h('div', { class: 'PdfPanel-header' }, this.title, this.pageInfo,
        h('span', { class: 'PdfPanel-tools' },
          btn('', 'Alejar', () => this.setZoom(this.zoom / 1.15), '−'),
          btn('', 'Acercar', () => this.setZoom(this.zoom * 1.15), '+'),
          this.areaBtn,
          h('span', { class: 'PdfPanel-close', text: '×', title: 'Cerrar el PDF (Esc)', onclick: () => this.close() }))),
      this.body);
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
    this.body.append(h('div', { class: 'PdfPanel-msg', text: 'Abriendo el PDF…' }));
    try {
      const lib = await loadPdfjs();
      this.lib = lib;
      const res = await fetch(api.imageUrl(this.fileId));
      if (!res.ok) throw new Error('no se encontró el archivo');
      const data = new Uint8Array(await res.arrayBuffer());
      const base = new URL('../vendor/pdfjs/', import.meta.url).href;
      this.task = lib.getDocument({ data, cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', isEvalSupported: false });
      this.doc = await this.task.promise;
    } catch (e) {
      this.body.textContent = '';
      this.body.append(h('div', { class: 'PdfPanel-msg', text: 'No se pudo abrir el PDF: ' + (e && e.message || e) }));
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
      if (a.page !== p.n) continue;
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

  refresh() { for (const p of this.pages) this.drawHighlights(p); }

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
    if (on) toast('Arrastrá sobre el PDF para recortar un área', 1800);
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

  bindMouse() {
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
      bar.append(h('button', { class: `PdfBar-color c-${key}`, title: `Resaltar en ${label.toLowerCase()} y crear un ítem`, onmousedown: (ev) => ev.preventDefault(), onclick: () => this.highlight(key) }));
    }
    bar.append(h('button', { class: 'PdfBar-btn', text: 'Copiar', onmousedown: (ev) => ev.preventDefault(), onclick: () => { navigator.clipboard.writeText(sel.toString()).catch(() => {}); this.closeBar(); toast('Copiado'); } }));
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
      this.crop(Number(pageEl.dataset.page), norm).catch(err => toast('No se pudo recortar: ' + err));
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
    if (!blob) throw new Error('imagen vacía');
    const imgId = uid();
    const fileName = `recorte-p${page}.png`;
    await api.saveBlob(imgId, new File([blob], fileName, { type: 'image/png' }));
    const id = uid();
    await this.addAnnotation({ id, page, kind: 'area', rects: [[x, y, w, hh]], text: '', color: 'blue' },
      `[p. ${page}](${pdfLink(this.fileId, id, page)}) ![${fileName}](tdimg:${imgId})`);
    if (this.area) this.setArea(false);
  }

  /** Crea el ítem en el documento de notas y guarda la anotación unida a él. */
  async addAnnotation(a, content) {
    const app = this.app;
    const docId = await ensureNotesDoc(app, this.fileId, this.name);
    if (!app.store || app.store.id !== docId) await app.openDoc(docId);
    const s = app.store;
    if (!s || s.id !== docId) return;
    const out = app.outline;
    if (out.editing) out.exitEdit();
    const label = (PDF_COLORS.find(c => c[0] === a.color) || [])[2] || 0;
    const parent = out.rootId && s.get(out.rootId) ? out.rootId : s.id;
    const node = out.op(() => s.create(parent, -1, { content, color: a.kind === 'text' ? label : 0 }));
    const ann = { ...a, rects: JSON.stringify(a.rects), file_id: this.fileId, node_id: node.id, doc_id: docId, created: Date.now() };
    this.anns.push(ann);
    await api.savePdfAnnotation(ann).catch(e => toast('No se pudo guardar el resaltado: ' + e));
    this.drawHighlights(this.pages[a.page - 1]);
    const el = out.selfOf(node.id);
    if (el) { el.scrollIntoView({ block: 'nearest' }); el.animate([{ background: 'var(--select)' }, { background: 'transparent' }], { duration: 1000 }); }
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
