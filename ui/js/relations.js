// Relaciones entre tags, sacadas del texto: un ítem que empieza con un tag, unas pocas palabras
// y otro tag (o varios) es una relación. "@Aldric hijo de @Bran y @Elsa — adoptado".
// No hay sintaxis nueva ni datos aparte: todo sale de los ítems, así se exporta como texto.
import { api } from './api.js';
import { h } from './ui.js';
import { plain, tagSymbols, tagSymClass, tagTypeOf } from './markup.js';
import { canonTag } from './tagpage.js';
import { t as tr } from './i18n.js';

const MAX_WORDS = 5;
// conectores que solos no son una relación ("@A y @B llegan…")
const NOT_LABEL = new Set(['y', 'e', 'o', 'u', 'ni', 'con', 'and', 'or', 'with', 'et', 'ou', 'avec', 'und', 'oder', 'mit', 'ed', 'em', 'com']);
const LIST_SEP = /^\s*(?:,|y|e|and|et|und|ed|&)\s*$/i;

let reCache = null;
function regs() {
  const syms = tagSymbols();
  if (reCache && reCache.syms === syms) return reCache;
  const cls = tagSymClass();
  const tag = `${cls}[\\p{L}_][\\p{L}\\p{N}_\\-.\\/]*[\\p{L}\\p{N}_]|${cls}[\\p{L}_]`;
  reCache = {
    syms,
    // tag al principio, etiqueta, y el resto (otros tags y un comentario opcional)
    head: new RegExp(`^\\s*(?:[-*•]\\s+)?(${tag})\\s+([^\\n]*?)\\s*(?=${cls}[\\p{L}_])`, 'u'),
    tag: new RegExp(`^(${tag})`, 'u'),
  };
  return reCache;
}

/** Relación de un texto de ítem, o null. { from, label, to: [tags], note } (tags sin canonizar). */
export function parseRelation(content) {
  if (!content) return null;
  const line = plain(content.split('\n')[0]).trim();
  const r = regs();
  const m = r.head.exec(line);
  if (!m) return null;
  const label = m[2].replace(/[:,;–—-]+\s*$/, '').trim();
  const words = label.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > MAX_WORDS) return null;
  if (words.length === 1 && NOT_LABEL.has(words[0].toLowerCase())) return null;
  if (/[.!?()[\]]/.test(label)) return null;
  let rest = line.slice(m[0].length);
  const to = [];
  for (;;) {
    const t = r.tag.exec(rest);
    if (!t) break;
    to.push(t[1]);
    rest = rest.slice(t[1].length);
    const sep = /^(\s*(?:,|y|e|and|et|und|ed|&)\s*)(?=\S)/i.exec(rest);
    if (sep && r.tag.test(rest.slice(sep[1].length)) && LIST_SEP.test(sep[1])) { rest = rest.slice(sep[1].length); continue; }
    break;
  }
  if (!to.length) return null;
  // después: nada, o un comentario que empieza con — : - ( ·
  const tail = rest.trim();
  let note = '';
  if (tail) {
    const c = /^(?:—|–|-|:|·|\(|,)\s*(.*?)\)?$/.exec(tail);
    if (!c) return null;
    note = c[1].trim();
  }
  return { from: m[1].toLowerCase(), label: label.toLowerCase(), to: to.map(x => x.toLowerCase()), note };
}

/** Todas las relaciones de la base: [{ from, label, to, note, doc, node }] con los tags ya canonizados. */
export async function allRelations(app) {
  if (!app.relCache || Date.now() - app.relCache.time > 30000) {
    const rows = [];
    const seen = new Set();
    for (const q of tagSymbols()) {
      for (const r of await api.searchMany(q).catch(() => [])) {
        const k = r.doc_id + '/' + r.node_id;
        if (seen.has(k)) continue;
        seen.add(k);
        rows.push({ doc: r.doc_id, node: r.node_id, content: r.content });
      }
    }
    app.relCache = { time: Date.now(), rows };
  }
  const cur = app.store && app.docs.some(d => d.id === app.store.id) ? app.store : null;
  const out = [];
  const take = (doc, node, content) => {
    const rel = parseRelation(content);
    if (!rel) return;
    const from = canonTag(app, rel.from);
    const to = rel.to.map(t => canonTag(app, t)).filter(t => t !== from);
    if (to.length) out.push({ from, label: rel.label, to, note: rel.note, doc, node });
  };
  for (const r of app.relCache.rows) if (!cur || r.doc !== cur.id) take(r.doc, r.node, r.content);
  if (cur) for (const id of cur.walk(cur.id)) { const n = cur.get(id); if (n && n.content) take(cur.id, id, n.content); }
  return out;
}

/** Relaciones de un tag: salientes agrupadas por etiqueta y entrantes. */
export async function relationsOf(app, tag) {
  tag = canonTag(app, tag);
  const all = await allRelations(app);
  const out = new Map(), inc = new Map();
  for (const r of all) {
    if (r.from === tag) for (const t of r.to) { const g = out.get(r.label) || []; if (!g.some(x => x.tag === t)) g.push({ tag: t, rel: r }); out.set(r.label, g); }
    if (r.to.includes(tag)) { const g = inc.get(r.label) || []; if (!g.some(x => x.tag === r.from)) g.push({ tag: r.from, rel: r }); inc.set(r.label, g); }
  }
  return { out, inc };
}

// ---------------- Sección "Relaciones" en la página del tag ----------------

export async function relationsSection(app, tag, openTag) {
  const { out, inc } = await relationsOf(app, tag);
  if (!out.size && !inc.size) return null;
  const chip = (t) => {
    const tt = tagTypeOf(t);
    return h('span', { class: 'RelChip node-tag', 'data-tag': t, style: { '--tag-c': tt ? tt.color : '' }, text: t, onclick: () => openTag(t) });
  };
  const row = (label, items, incoming) => h('div', { class: 'RelRow' },
    h('span', { class: 'RelRow-label' + (incoming ? ' is-in' : ''), text: (incoming ? '← ' : '') + label, title: tr('Ir al ítem'),
      onclick: () => app.goTo(items[0].rel.doc, items[0].rel.node) }),
    h('span', { class: 'RelRow-tags' }, ...items.flatMap((x, i) => [i ? ', ' : null, chip(x.tag)]).filter(Boolean),
      items.find(x => x.rel.note) ? h('small', { class: 'RelRow-note', text: ' · ' + items.find(x => x.rel.note).rel.note }) : null));
  return h('div', { class: 'TagPage-relations' },
    h('div', { class: 'TagPage-relHead' },
      h('span', { class: 'TagPage-relTitle', text: tr('Relaciones') }),
      h('button', { class: 'TagPage-filter', text: tr('Ver como grafo'), onclick: () => openRelations(app, tag) })),
    ...[...out].map(([l, items]) => row(l, items, false)),
    ...[...inc].map(([l, items]) => row(l, items, true)));
}

// ---------------- Panel con el grafo ----------------

const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); return e; };

export async function openRelations(app, tag) {
  tag = canonTag(app, tag);
  if (app.pdfPanel && app.pdfPanel.isRelations) { app.pdfPanel.show(tag); return app.pdfPanel; }
  if (app.pdfPanel) app.pdfPanel.close();
  app.closePeek && app.closePeek(true);
  const p = new RelPanel(app);
  app.pdfPanel = p;
  await p.show(tag);
  return p;
}

class RelPanel {
  constructor(app) {
    this.app = app;
    this.isRelations = true;
    this.fileId = null;
    this.level = Number(app.settings.relLevel) || 1;
    this.title = h('span', { class: 'PdfPanel-title' });
    this.levelSel = h('select', { class: 'RelPanel-level', title: tr('Cuántos pasos de distancia se muestran') },
      [[1, tr('Nivel 1')], [2, tr('Nivel 2')]].map(([v, l]) => h('option', { value: String(v), text: l, selected: v === this.level ? 'selected' : null })));
    this.levelSel.addEventListener('change', () => { this.level = Number(this.levelSel.value); app.setSetting('relLevel', this.level); this.show(this.tag); });
    this.graph = h('div', { class: 'RelGraph' });
    this.el = h('aside', { class: 'PdfPanel RelPanel' },
      h('div', { class: 'PdfPanel-resizer', title: tr('Arrastrá para cambiar el ancho') }),
      h('div', { class: 'PdfPanel-header' },
        h('b', { class: 'RelPanel-kicker', text: tr('Relaciones') }), this.title,
        h('span', { class: 'PdfPanel-tools' }, this.levelSel,
          h('span', { class: 'PdfPanel-close', text: '×', title: tr('Cerrar (Esc)'), onclick: () => this.close() }))),
      this.graph,
      h('div', { class: 'RelPanel-foot', text: tr('Se arma solo con lo que escribiste: un ítem como "@Aldric hijo de @Bran" es una relación. Clic en un nodo: ir a su página.') }));
    this.el.style.width = Math.max(320, Math.min(window.innerWidth - 360, app.settings.relWidth || Math.round(window.innerWidth * 0.42))) + 'px';
    document.getElementById('app').append(this.el);
    document.body.classList.add('has-pdf');
    this.bindResize();
    this.ro = new ResizeObserver(() => { clearTimeout(this.rt); this.rt = setTimeout(() => this.draw(), 80); });
    this.ro.observe(this.graph);
  }

  bindResize() {
    const rz = this.el.querySelector('.PdfPanel-resizer');
    rz.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const startX = e.clientX, startW = this.el.getBoundingClientRect().width;
      document.body.classList.add('is-resizing');
      const move = (ev) => { this.el.style.width = Math.max(320, Math.min(window.innerWidth - 360, startW - (ev.clientX - startX))) + 'px'; };
      const up = () => {
        document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
        document.body.classList.remove('is-resizing');
        this.app.setSetting('relWidth', Math.round(this.el.getBoundingClientRect().width));
      };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
  }

  async show(tag) {
    this.tag = tag;
    this.title.textContent = tr('de {0}', tag);
    this.rels = await allRelations(this.app);
    this.draw();
  }

  refreshSoon() {
    clearTimeout(this.refT);
    this.refT = setTimeout(async () => { if (!this.el.isConnected) return; this.app.relCache = null; this.rels = await allRelations(this.app); this.draw(); }, 600);
  }

  goTo() { /* sin uso: el panel no tiene anotaciones */ }

  /** Grafo radial: el tag en el centro, sus relaciones alrededor y (nivel 2) las de ellas más afuera. */
  draw() {
    const g = this.graph;
    if (!this.tag || !this.rels) return;
    const W = Math.max(280, g.clientWidth), H = Math.max(280, g.clientHeight);
    g.textContent = '';
    // vecinos con etiqueta
    const edges = new Map(); // "a|b" -> label (a→b)
    const nb = new Map();
    const link = (a, b, label) => {
      if (a === b) return;
      const k = a < b ? a + '|' + b : b + '|' + a;
      if (!edges.has(k)) edges.set(k, { a, b, labels: new Set() });
      edges.get(k).labels.add(label);
      (nb.get(a) || nb.set(a, new Set()).get(a)).add(b);
      (nb.get(b) || nb.set(b, new Set()).get(b)).add(a);
    };
    for (const r of this.rels) for (const t of r.to) link(r.from, t, r.label);
    const center = this.tag;
    const lvl1 = [...(nb.get(center) || [])].sort().slice(0, 24);
    if (!lvl1.length) {
      g.append(h('div', { class: 'Page-empty', html: tr('{0} todavía no tiene relaciones. Escribí un ítem como <code>{0} hijo de @alguien</code> o <code>{0} vive en &amp;lugar</code>.', center.replace(/[<&]/g, '')) }));
      return;
    }
    const pos = new Map([[center, { x: W / 2, y: H / 2, lvl: 0 }]]);
    // elipse que aprovecha el panel (suele ser más alto que ancho)
    const m = 60;
    const k1 = this.level === 2 ? 0.6 : 1;
    const R1x = (W / 2 - m) * k1, R1y = (H / 2 - m) * k1;
    lvl1.forEach((t, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / lvl1.length; pos.set(t, { x: W / 2 + R1x * Math.cos(a), y: H / 2 + R1y * Math.sin(a), lvl: 1, a }); });
    if (this.level === 2) {
      const R2x = W / 2 - m, R2y = H / 2 - m;
      for (const t of lvl1) {
        const outer = [...(nb.get(t) || [])].filter(x => !pos.has(x)).sort().slice(0, 6);
        const base = pos.get(t).a, spread = Math.min(0.9, (2 * Math.PI / lvl1.length) * 0.8);
        outer.forEach((x, j) => {
          if (pos.has(x)) return;
          const a = base + (outer.length === 1 ? 0 : (j / (outer.length - 1) - 0.5) * spread);
          pos.set(x, { x: W / 2 + R2x * Math.cos(a), y: H / 2 + R2y * Math.sin(a), lvl: 2, a });
        });
      }
    }
    const s = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'RelGraph-svg' });
    const eg = svg('g', { class: 'RelEdges' }), lg = svg('g', { class: 'RelLabels' }), ng = svg('g', { class: 'RelNodes' });
    for (const e of edges.values()) {
      const pa = pos.get(e.a), pb = pos.get(e.b);
      if (!pa || !pb) continue;
      const far = pa.lvl && pb.lvl;
      eg.append(svg('line', { x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, class: 'RelEdge' + (far ? ' is-far' : '') }));
      const label = [...e.labels].join(' · ');
      // la etiqueta más cerca del nodo de afuera, así no tapa el nombre del centro
      const [pin, pout] = pa.lvl <= pb.lvl ? [pa, pb] : [pb, pa];
      const f = pin.lvl === pout.lvl ? 0.5 : 0.6;
      const t = svg('text', { x: pin.x + (pout.x - pin.x) * f, y: pin.y + (pout.y - pin.y) * f - 4, class: 'RelEdge-label', 'text-anchor': 'middle' });
      t.textContent = label.length > 26 ? label.slice(0, 25) + '…' : label;
      lg.append(t);
    }
    for (const [t, p] of pos) {
      const tt = tagTypeOf(t);
      const color = (tt && tt.color) || '#7a7a7a';
      const r = p.lvl === 0 ? 28 : p.lvl === 1 ? 22 : 17;
      const node = svg('g', { class: 'RelNode' + (p.lvl === 0 ? ' is-center' : ''), transform: `translate(${p.x},${p.y})`, tabindex: '0', role: 'button', 'aria-label': t, style: `--c:${color}` });
      node.append(svg('circle', { r }));
      const label = svg('text', { y: r + 13, 'text-anchor': 'middle', class: 'RelNode-label' });
      label.textContent = t.length > 22 ? t.slice(0, 21) + '…' : t;
      const sym = svg('text', { y: 5, 'text-anchor': 'middle', class: 'RelNode-sym' });
      sym.textContent = t[0];
      node.append(sym, label);
      const titleEl = svg('title'); titleEl.textContent = t; node.append(titleEl);
      const go = () => { if (t === this.tag) { this.app.openTagPage(t); return; } this.show(t); this.app.openTagPage(t); };
      node.addEventListener('click', go);
      node.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      ng.append(node);
    }
    s.append(eg, lg, ng);
    g.append(s);
  }

  close() {
    this.ro.disconnect();
    this.el.remove();
    document.body.classList.remove('has-pdf');
    if (this.app.pdfPanel === this) this.app.pdfPanel = null;
  }
}

