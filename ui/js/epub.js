// Lector de EPUB con resaltados, igual que el de PDF: seleccionar texto + color crea un ítem
// con la cita y un enlace treedots://epub/<archivo>?ann=…&ch=…; pestaña de citas por capítulo
// y búsqueda en todo el libro. Los resaltados van en la tabla pdf_annotations (kind 'epub',
// page = número de capítulo, rects = {"s": inicio, "e": fin} en caracteres del capítulo).
import { api } from './api.js';
import { h, toast, showMenu } from './ui.js';
import { uid } from './store.js';
import { icons } from './icons.js';
import { t as tr } from './i18n.js';
import { FindBar, findAll, renderCitas, citaLabel, addCitaNote, exportCitas } from './reader.js';
import { PDF_COLORS, rememberAnchor, findAnchor } from './pdf.js';

export function epubLink(fileId, ann, ch) {
  const q = [ann ? `ann=${ann}` : '', ch ? `ch=${ch}` : ''].filter(Boolean).join('&');
  return `treedots://epub/${fileId}${q ? '?' + q : ''}`;
}

export function parseEpubLink(href) {
  const m = /^treedots:\/\/epub\/([^?#\s]+)(?:\?([^#\s]*))?/.exec(href || '');
  if (!m) return null;
  const q = new URLSearchParams(m[2] || '');
  return { fileId: m[1], ann: q.get('ann') || null, ch: Number(q.get('ch')) || null };
}

export const isEpub = (name) => /\.epub$/i.test(name || '');

// ---------------- ZIP mínimo (el EPUB es un zip) ----------------

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** Lee el índice del zip: nombre → función que devuelve los bytes. */
export function readZip(buf) {
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error(tr('no es un EPUB válido'));
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = new Map();
  for (let k = 0; k < count && v.getUint32(p, true) === 0x02014b50; k++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    files.set(name, async () => {
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      const data = u8.subarray(start, start + csize);
      return method === 0 ? data : inflate(data);
    });
    p += 46 + nlen + xlen + clen;
  }
  return files;
}

const resolve = (base, href) => decodeURIComponent(new URL(href, 'http://x/' + base).pathname.slice(1));
const dirOf = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';

function parseXml(text, type = 'application/xhtml+xml') {
  let d = new DOMParser().parseFromString(text, type);
  if (d.querySelector('parsererror')) d = new DOMParser().parseFromString(text, 'text/html');
  return d;
}

/** Abre el EPUB: capítulos (en orden de lectura) con su título. */
export async function loadBook(buf) {
  const zip = readZip(buf);
  const text = async (path) => { const f = zip.get(path); if (!f) throw new Error(tr('falta {0} en el EPUB', path)); return new TextDecoder().decode(await f()); };
  const container = parseXml(await text('META-INF/container.xml'), 'application/xml');
  const opfPath = container.querySelector('rootfile').getAttribute('full-path');
  const opf = parseXml(await text(opfPath), 'application/xml');
  const base = dirOf(opfPath);
  const manifest = new Map();
  for (const it of opf.querySelectorAll('manifest > item')) {
    manifest.set(it.getAttribute('id'), { href: resolve(base, it.getAttribute('href')), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' });
  }
  const title = (opf.querySelector('metadata > title, metadata > *|title') || {}).textContent || '';
  const chapters = [];
  for (const ref of opf.querySelectorAll('spine > itemref')) {
    const it = manifest.get(ref.getAttribute('idref'));
    if (it && /html/.test(it.type) && ref.getAttribute('linear') !== 'no') chapters.push({ path: it.href, title: '' });
  }
  // títulos: nav.xhtml (EPUB 3) o toc.ncx (EPUB 2)
  const titles = new Map();
  try {
    const nav = [...manifest.values()].find(x => x.props.split(/\s+/).includes('nav'));
    if (nav) {
      const d = parseXml(await text(nav.href));
      for (const a of d.querySelectorAll('nav a[href]')) {
        const p = resolve(dirOf(nav.href), a.getAttribute('href').split('#')[0]);
        if (!titles.has(p)) titles.set(p, a.textContent.trim());
      }
    } else {
      const ncxId = (opf.querySelector('spine') || { getAttribute: () => null }).getAttribute('toc');
      const ncx = ncxId && manifest.get(ncxId);
      if (ncx) {
        const d = parseXml(await text(ncx.href), 'application/xml');
        for (const np of d.querySelectorAll('navPoint')) {
          const src = np.querySelector('content'), lbl = np.querySelector('navLabel');
          if (!src || !lbl) continue;
          const p = resolve(dirOf(ncx.href), src.getAttribute('src').split('#')[0]);
          if (!titles.has(p)) titles.set(p, lbl.textContent.trim());
        }
      }
    }
  } catch { /* sin índice: "Capítulo N" */ }
  chapters.forEach((c, i) => { c.title = titles.get(c.path) || ''; c.n = i + 1; });
  return { zip, title, chapters, text };
}

// ---------------- HTML del capítulo, limpio ----------------

const KEEP = new Set(['p', 'div', 'span', 'section', 'article', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'i', 'b', 'strong', 'u', 's', 'sub', 'sup',
  'small', 'br', 'hr', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'img', 'figure', 'figcaption', 'a', 'pre', 'code', 'cite', 'q', 'abbr', 'center', 'aside', 'header', 'footer', 'nav', 'main']);

/** Copia solo etiquetas y atributos seguros; las imágenes pasan a blob: del propio libro. */
async function cleanChapter(book, ch, blobs) {
  const doc = parseXml(await book.text(ch.path));
  const body = doc.body || doc.querySelector('body') || doc.documentElement;
  const out = document.createElement('div');
  const dir = dirOf(ch.path);
  const walk = async (src, dst) => {
    for (const n of src.childNodes) {
      if (n.nodeType === 3) { dst.append(n.data); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'head' || tag === 'title' || tag === 'link' || tag === 'meta') continue;
      if (tag === 'svg') {
        const im = n.querySelector('image');
        const href = im && (im.getAttribute('href') || im.getAttribute('xlink:href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href'));
        if (href) dst.append(await image(resolve(dir, href)));
        continue;
      }
      if (tag === 'img') { const s = n.getAttribute('src'); if (s) dst.append(await image(resolve(dir, s), n.getAttribute('alt') || '')); continue; }
      const el = document.createElement(KEEP.has(tag) ? (tag === 'a' ? 'span' : tag) : 'span');
      if (tag === 'a' && n.getAttribute('href')) el.className = 'EpubLink';
      for (const a of ['colspan', 'rowspan']) if (n.hasAttribute(a)) el.setAttribute(a, n.getAttribute(a));
      // conservar alineación centrada (títulos, separadores)
      const cls = (n.getAttribute('class') || '').toLowerCase();
      if (/center/.test(cls) || /text-align:\s*center/i.test(n.getAttribute('style') || '')) el.style.textAlign = 'center';
      await walk(n, el);
      dst.append(el);
    }
  };
  const image = async (path, alt = '') => {
    let url = blobs.get(path);
    if (!url) {
      const f = book.zip.get(path);
      if (!f) return document.createTextNode('');
      const ext = (path.split('.').pop() || '').toLowerCase();
      const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' }[ext] || 'application/octet-stream';
      url = URL.createObjectURL(new Blob([await f()], { type: mime }));
      blobs.set(path, url);
    }
    const im = document.createElement('img');
    im.src = url; im.alt = alt; im.className = 'EpubImg';
    return im;
  };
  await walk(body, out);
  return out.innerHTML;
}

/** Nodos de texto en orden con su posición en el texto del capítulo. */
function textNodes(root) {
  const list = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0, n;
  while ((n = w.nextNode())) { list.push({ node: n, start: pos }); pos += n.data.length; }
  return list;
}

/** Envuelve [s, e) del texto del capítulo con elementos `make()` (uno por nodo de texto). */
function wrapRange(root, s, e, make) {
  const out = [];
  for (const { node, start } of textNodes(root)) {
    const end = start + node.data.length;
    if (end <= s || start >= e) continue;
    if (!node.data.trim() && !(start >= s && end <= e)) continue;
    let t = node;
    const a = Math.max(0, s - start), b = Math.min(node.data.length, e - start);
    if (b < t.data.length) t.splitText(b);
    if (a > 0) t = t.splitText(a);
    const m = make();
    t.parentNode.insertBefore(m, t);
    m.append(t);
    out.push(m);
  }
  return out;
}

/** Posición de (nodo, offset) dentro del texto del capítulo. */
function offsetOf(root, node, off) {
  if (node.nodeType !== 3) {
    // contenedor: contar el texto de los hijos anteriores
    const r = document.createRange(); r.setStart(root, 0); r.setEnd(node, off);
    return r.toString().length;
  }
  for (const t of textNodes(root)) if (t.node === node) return t.start + off;
  return 0;
}

// ---------------- Panel ----------------

/** Abre el EPUB en el panel de la derecha (el mismo lugar que el PDF). */
export async function openEpub(app, fileId, name, { ann = null, ch = null, anchor = null } = {}) {
  const info = rememberAnchor(app, fileId, anchor, name);
  name = name || info.name || 'EPUB';
  if (app.pdfPanel && app.pdfPanel.fileId === fileId) { app.pdfPanel.goTo({ ann, ch }); return app.pdfPanel; }
  if (app.pdfPanel) app.pdfPanel.close();
  app.closePeek && app.closePeek(true);
  const panel = new EpubPanel(app, fileId, name);
  app.pdfPanel = panel;
  await panel.load();
  await panel.goTo({ ann, ch });
  return panel;
}

export function openEpubLink(app, href) {
  const l = parseEpubLink(href);
  if (!l) return false;
  openEpub(app, l.fileId, null, { ann: l.ann, ch: l.ch }).catch(e => toast(tr('No se pudo abrir el EPUB: ') + e));
  return true;
}

class EpubPanel {
  constructor(app, fileId, name) {
    this.app = app; this.fileId = fileId; this.name = name;
    this.anns = []; this.ch = 0; this.blobs = new Map(); this.html = []; this.texts = [];
    this.title = h('span', { class: 'PdfPanel-title', text: name });
    this.pageInfo = h('span', { class: 'PdfPanel-page' });
    const btn = (icon, title, fn, text) => h('button', { class: 'PdfPanel-btn', title, onclick: fn, html: (icons[icon] || '') + (text ? `<span>${text}</span>` : '') });
    this.chSel = h('select', { class: 'EpubChapters', title: tr('Capítulos'), onchange: () => this.showChapter(Number(this.chSel.value)) });
    this.fontSize = app.settings.epubFont || 18;
    this.body = h('div', { class: 'PdfPanel-pages EpubBody', tabIndex: -1 });
    this.page = h('div', { class: 'EpubPage' });
    this.body.append(this.page);
    this.progress = h('div', { class: 'EpubProgress-bar' });
    this.findBar = new FindBar({ onSearch: (q, o) => this.search(q, o), onMove: (d) => this.findMove(d), onClose: () => this.body.focus() });
    this.citasHidden = new Set();
    this.citas = h('div', { class: 'Citas u-hidden' });
    this.tabPages = h('span', { class: 'ReaderTabs-tab is-active', text: tr('Libro'), onclick: () => this.showTab('pages') });
    this.tabCitas = h('span', { class: 'ReaderTabs-tab', text: tr('Citas'), onclick: () => this.showTab('citas') });
    this.el = h('aside', { class: 'PdfPanel EpubPanel' },
      h('div', { class: 'PdfPanel-resizer', title: tr('Arrastrá para cambiar el ancho') }),
      h('div', { class: 'PdfPanel-header' }, this.title, this.pageInfo,
        h('span', { class: 'PdfPanel-tools' },
          btn('search', tr('Buscar en el libro (Ctrl+F)'), () => this.openFind()),
          btn('link', tr('Crear un ítem con un enlace al capítulo que estás leyendo'), () => this.linkChapter(this.ch + 1), tr('Enlazar capítulo')),
          btn('', tr('Letra más chica'), () => this.setFont(this.fontSize - 1), 'A−'),
          btn('', tr('Letra más grande'), () => this.setFont(this.fontSize + 1), 'A+'),
          h('span', { class: 'PdfPanel-close', text: '×', title: tr('Cerrar el libro (Esc)'), onclick: () => this.close() }))),
      h('div', { class: 'EpubProgress', title: tr('Avance en el libro') }, this.progress),
      h('div', { class: 'ReaderTabs' }, this.tabPages, this.tabCitas, h('span', { class: 'FindBar-spacer' }),
        btn('', tr('Capítulo anterior'), () => this.showChapter(this.ch - 1), '‹'), this.chSel, btn('', tr('Capítulo siguiente'), () => this.showChapter(this.ch + 1), '›')),
      this.findBar.el, this.body, this.citas);
    this.el.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); this.openFind(); }
      else if (e.key === 'Escape' && this.findBar.isOpen) { e.preventDefault(); e.stopPropagation(); this.findBar.close(); }
    });
    this.body.addEventListener('mousedown', () => { if (!this.body.contains(document.activeElement)) this.body.focus({ preventScroll: true }); });
    this.body.addEventListener('scroll', () => { this.updateProgress(); this.savePosSoon(); }, { passive: true });
    this.el.style.width = Math.max(320, Math.min(window.innerWidth - 360, app.settings.pdfWidth || Math.round(window.innerWidth * 0.48))) + 'px';
    this.page.style.fontSize = this.fontSize + 'px';
    document.getElementById('app').append(this.el);
    document.body.classList.add('has-pdf');
    this.bindResize();
    this.bindMouse();
  }

  async load() {
    this.page.append(h('div', { class: 'PdfPanel-msg', text: tr('Abriendo el libro…') }));
    try {
      const res = await fetch(api.imageUrl(this.fileId));
      if (!res.ok) throw new Error(tr('no se encontró el archivo'));
      this.book = await loadBook(await res.arrayBuffer());
    } catch (e) {
      this.page.textContent = '';
      this.page.append(h('div', { class: 'PdfPanel-msg', text: tr('No se pudo abrir el EPUB: ') + (e && e.message || e) }));
      throw e;
    }
    if (!this.book.chapters.length) throw new Error(tr('el EPUB no tiene capítulos'));
    if (this.book.title) this.title.textContent = this.book.title;
    this.chSel.textContent = '';
    for (const c of this.book.chapters) this.chSel.append(h('option', { value: c.n - 1, text: this.chapterName(c.n) }));
    this.anns = (await api.pdfAnnotations(this.fileId).catch(() => [])).filter(a => a.kind === 'epub');
    this.updateCitas();
  }

  chapterName(n) {
    const c = this.book.chapters[n - 1];
    return c && c.title ? c.title : tr('Capítulo {0}', n);
  }

  async chapterHtml(i) {
    if (this.html[i] == null) this.html[i] = await cleanChapter(this.book, this.book.chapters[i], this.blobs);
    return this.html[i];
  }

  async chapterText(i) {
    if (this.texts[i] == null) { const d = document.createElement('div'); d.innerHTML = await this.chapterHtml(i); this.texts[i] = d.textContent; }
    return this.texts[i];
  }

  async showChapter(i, { scroll = 0 } = {}) {
    if (!this.book) return;
    i = Math.max(0, Math.min(this.book.chapters.length - 1, i));
    const html = await this.chapterHtml(i);
    this.ch = i;
    this.shown = true;
    this.chSel.value = String(i);
    this.page.innerHTML = html;
    this.texts[i] = this.page.textContent;
    this.decorate();
    this.body.scrollTop = scroll;
    this.pageInfo.textContent = `${i + 1} / ${this.book.chapters.length}`;
    this.updateProgress();
    this.savePosSoon();
  }

  /** Dibuja los resaltados y las coincidencias de la búsqueda en el capítulo actual. */
  decorate() {
    this.page.querySelectorAll('mark').forEach(m => m.replaceWith(...m.childNodes));
    this.page.normalize();
    for (const a of this.visibleAnns()) {
      if (a.page !== this.ch + 1 || a.color === 'page') continue;
      const r = rangeOf(a);
      wrapRange(this.page, r.s, r.e, () => h('mark', { class: `EpubHl c-${a.color || 'yellow'}`, 'data-ann': a.id }));
    }
    const f = this.find;
    if (f && f.q) {
      f.matches.forEach((m, i) => {
        if (m.ch !== this.ch) return;
        wrapRange(this.page, m.s, m.e, () => h('mark', { class: 'EpubFind' + (i === f.cur ? ' is-current' : '') }));
      });
    }
  }

  visibleAnns() {
    return this.anns.filter((a) => { const st = this.app.stores && this.app.stores.get(a.doc_id); return !st || !!st.get(a.node_id); });
  }

  refresh() { if (this.tab !== 'citas') this.decorate(); this.updateCitas(); }
  refreshSoon() { clearTimeout(this.refreshTimer); this.refreshTimer = setTimeout(() => this.refresh(), 60); }

  updateProgress() {
    const n = this.book ? this.book.chapters.length : 1;
    const max = Math.max(1, this.body.scrollHeight - this.body.clientHeight);
    const frac = (this.ch + Math.min(1, this.body.scrollTop / max)) / n;
    this.progress.style.width = (frac * 100).toFixed(1) + '%';
    this.progress.parentElement.title = tr('Avance en el libro: {0}%', Math.round(frac * 100));
  }

  savePosSoon() {
    clearTimeout(this.posTimer);
    this.posTimer = setTimeout(() => {
      const all = { ...(this.app.settings.epubPos || {}) };
      all[this.fileId] = { ch: this.ch, y: Math.round(this.body.scrollTop) };
      this.app.setSetting('epubPos', all);
    }, 800);
  }

  setFont(px) {
    this.fontSize = Math.max(12, Math.min(30, px));
    this.page.style.fontSize = this.fontSize + 'px';
    this.app.setSetting('epubFont', this.fontSize);
    this.updateProgress();
  }

  /** Lleva a un resaltado (y lo hace titilar), a un capítulo o a donde se dejó de leer. */
  async goTo({ ann = null, ch = null } = {}) {
    const a = ann && this.anns.find(x => x.id === ann);
    if (this.tab === 'citas') this.showTab('pages');
    if (a) {
      if (a.page - 1 !== this.ch || !this.shown) await this.showChapter(a.page - 1);
      else this.decorate();
      const els = [...this.page.querySelectorAll(`.EpubHl[data-ann="${a.id}"]`)];
      if (a.color === 'page') this.body.scrollTop = 0;
      else if (els[0]) {
        const b = this.body.getBoundingClientRect(), r = els[0].getBoundingClientRect();
        this.body.scrollTop += r.top - b.top - 80;
        els.forEach(el => { el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash'); });
      }
      return;
    }
    if (ch) { await this.showChapter(ch - 1); return; }
    if (!this.shown) {
      const pos = (this.app.settings.epubPos || {})[this.fileId];
      await this.showChapter(pos ? pos.ch : 0);
      if (pos) this.body.scrollTop = pos.y;
      this.updateProgress();
    }
  }

  // ---------------- Selección y resaltado ----------------

  /** Un ítem con un enlace al capítulo entero (sin texto marcado), listo para escribir la nota. */
  async linkChapter(ch) {
    if (!ch) return;
    const id = uid();
    const node = await this.addAnnotation({ id, page: ch, kind: 'epub', rects: { s: 0, e: 0 }, text: '', color: 'page' },
      `[cap. ${ch}](${epubLink(this.fileId, id, ch)}) `);
    if (node) this.app.outline.edit(node.id, 'content', 'end');
  }

  bindMouse() {
    this.body.addEventListener('contextmenu', (e) => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return; // con texto marcado, el menú de siempre
      e.preventDefault();
      const ch = this.ch + 1;
      showMenu([
        { label: tr('Enlazar este capítulo'), icon: 'link', action: () => this.linkChapter(ch) },
        { label: tr('Copiar enlace al capítulo'), action: () => {
          navigator.clipboard.writeText(`[${this.chapterName(ch).replace(/[\[\]]/g, '')}](${epubLink(this.fileId, null, ch)})`).catch(() => {});
          toast(tr('Enlace copiado'));
        } },
      ], { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 });
    });
    this.body.addEventListener('mousedown', () => { this.closeBar(); });
    this.body.addEventListener('mouseup', () => {
      setTimeout(() => {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.rangeCount && this.page.contains(sel.anchorNode)) this.showBar(sel);
      }, 0);
    });
    this.body.addEventListener('click', (e) => {
      const m = e.target.closest('.EpubHl');
      const sel = window.getSelection();
      if (!m || (sel && !sel.isCollapsed)) return;
      const a = this.anns.find(x => x.id === m.dataset.ann);
      if (a) this.app.goTo(a.doc_id, a.node_id);
    });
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
    let s = offsetOf(this.page, range.startContainer, range.startOffset);
    let e = offsetOf(this.page, range.endContainer, range.endOffset);
    if (e < s) [s, e] = [e, s];
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    sel.removeAllRanges();
    this.closeBar();
    if (!text || e - s < 1) return;
    const ch = this.ch + 1;
    const id = uid();
    const quote = text.replace(/[\[\]]/g, (c) => c === '[' ? '(' : ')');
    await this.addAnnotation({ id, page: ch, kind: 'epub', rects: { s, e }, text, color }, `${quote} [cap. ${ch}](${epubLink(this.fileId, id, ch)})`);
  }

  async addAnnotation(a, content) {
    const app = this.app;
    const anchor = await findAnchor(app, this.fileId);
    const s = app.store;
    if (!s) return;
    const out = app.outline;
    if (out.editing) out.exitEdit();
    const parent = anchor || (out.rootId && s.get(out.rootId) ? out.rootId : s.id);
    const label = (PDF_COLORS.find(c => c[0] === a.color) || [])[2] || 0;
    const node = out.op(() => {
      if (parent !== s.id && s.get(parent).collapsed) s.update(parent, { collapsed: false });
      return s.create(parent, -1, { content, color: a.color === 'page' ? 0 : label });
    });
    const ann = { ...a, rects: JSON.stringify(a.rects), file_id: this.fileId, node_id: node.id, doc_id: s.id, created: Date.now() };
    this.anns.push(ann);
    await api.savePdfAnnotation(ann).catch(e => toast(tr('No se pudo guardar el resaltado: ') + e));
    const y = this.body.scrollTop;
    this.decorate();
    this.body.scrollTop = y;
    this.updateCitas();
    const el = out.selfOf(node.id);
    if (el) { el.scrollIntoView({ block: 'nearest' }); el.animate([{ background: 'var(--select)' }, { background: 'transparent' }], { duration: 1000 }); }
    return node;
  }

  // ---------------- Búsqueda ----------------

  openFind() {
    if (this.tab === 'citas') this.showTab('pages');
    const sel = window.getSelection();
    const pre = sel && !sel.isCollapsed && this.page.contains(sel.anchorNode) ? sel.toString().trim().slice(0, 80) : '';
    this.findBar.open(pre);
  }

  async search(q, opts) {
    const token = (this.findToken = (this.findToken || 0) + 1);
    this.find = { q, opts, matches: [], cur: 0 };
    if (!q) { this.decorate(); this.findBar.setCount(0, 0); return; }
    let first = -1;
    for (let i = 0; i < this.book.chapters.length; i++) {
      const t = await this.chapterText(i);
      if (token !== this.findToken) return;
      for (const [s, e] of findAll(t, q, opts)) this.find.matches.push({ ch: i, s, e });
      if (first < 0) { first = this.find.matches.findIndex(m => m.ch >= this.ch); if (first >= 0) { this.find.cur = first; await this.showMatch(); } }
    }
    if (first < 0 && this.find.matches.length) { this.find.cur = 0; await this.showMatch(); }
    else this.decorate();
    this.findBar.setCount(this.find.cur, this.find.matches.length);
  }

  async findMove(d) {
    const f = this.find;
    if (!f || !f.matches.length) return;
    f.cur = (f.cur + d + f.matches.length) % f.matches.length;
    await this.showMatch();
    this.findBar.setCount(f.cur, f.matches.length);
  }

  async showMatch() {
    const m = this.find.matches[this.find.cur];
    if (!m) return;
    if (m.ch !== this.ch) await this.showChapter(m.ch); else this.decorate();
    const cur = this.page.querySelector('.EpubFind.is-current');
    if (cur) {
      const b = this.body.getBoundingClientRect(), r = cur.getBoundingClientRect();
      if (r.top < b.top + 30 || r.bottom > b.bottom - 30) this.body.scrollTop += r.top - b.top - b.height / 3;
    }
  }

  // ---------------- Citas por capítulo ----------------

  showTab(tab) {
    this.tab = tab;
    this.tabPages.classList.toggle('is-active', tab === 'pages');
    this.tabCitas.classList.toggle('is-active', tab === 'citas');
    this.body.classList.toggle('u-hidden', tab !== 'pages');
    this.citas.classList.toggle('u-hidden', tab !== 'citas');
    if (tab === 'citas') { this.findBar.close(); this.updateCitas(); }
  }

  updateCitas() {
    const anns = this.visibleAnns();
    this.tabCitas.textContent = anns.length ? tr('Citas ({0})', anns.length) : tr('Citas');
    if (this.tab !== 'citas') return;
    const items = anns.map((a) => {
      const st = this.app.stores && this.app.stores.get(a.doc_id);
      const n = st && st.get(a.node_id);
      const kids = n ? st.children(n.id).length : 0;
      return { id: a.id, group: a.page, groupLabel: this.chapterName(a.page), order: a.color === 'page' ? -1 : rangeOf(a).s, color: a.color || 'yellow', kind: a.color === 'page' ? 'page' : 'text',
        label: a.color === 'page' ? [tr('Capítulo entero'), n ? citaLabel(n.content) : ''].filter(Boolean).join(' · ') : (n ? citaLabel(n.content) : '') || a.text,
        sub: n && n.note ? citaLabel(n.note).slice(0, 90) : '', doc: a.doc_id, node: a.node_id,
        notes: kids ? st.children(n.id).map(k => citaLabel(st.get(k).content)).filter(Boolean) : [] };
    });
    renderCitas(this.citas, items, {
      colors: PDF_COLORS, hidden: this.citasHidden,
      empty: anns.length ? tr('No hay citas con estos colores.') : tr('Todavía no hay citas. Seleccioná texto en el libro y elegí un color.'),
      onToggle: (c) => { this.citasHidden.has(c) ? this.citasHidden.delete(c) : this.citasHidden.add(c); this.updateCitas(); },
      onPick: (it) => this.goTo({ ann: it.id }),
      onOpen: (it) => this.app.goTo(it.doc, it.node),
      onNote: (it, text) => addCitaNote(this.app, it, text),
      onExport: (vis, fmt) => exportCitas(this.title.textContent || this.name, vis, fmt),
    });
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
    this.closeBar();
    clearTimeout(this.posTimer);
    this.el.remove();
    for (const u of this.blobs.values()) URL.revokeObjectURL(u);
    document.body.classList.remove('has-pdf');
    if (this.app.pdfPanel === this) this.app.pdfPanel = null;
  }
}

function rangeOf(a) {
  try { const r = typeof a.rects === 'string' ? JSON.parse(a.rects) : a.rects; return { s: r.s | 0, e: r.e | 0 }; } catch { return { s: 0, e: 0 }; }
}
