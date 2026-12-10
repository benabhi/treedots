// Relaciones entre tags, escritas entre corchetes en cualquier parte del texto:
// "[@Aldric hijo de @Bran y @Elsa — adoptado]". El parser está en markup.js (parseRelations).
// No hay sintaxis nueva ni datos aparte: todo sale de los ítems, así se exporta como texto.
import { api } from './api.js';
import { h } from './ui.js';
import { tagTypeOf, parseRelations } from './markup.js';
import { canonTag } from './tagpage.js';
import { t as tr } from './i18n.js';

/** Todas las relaciones de la base: [{ from, label, to, note, doc, node }] con los tags ya canonizados. */
export async function allRelations(app) {
  if (!app.relCache || Date.now() - app.relCache.time > 30000) {
    const rows = [];
    const seen = new Set();
    for (const r of await api.searchMany('[').catch(() => [])) {
      const k = r.doc_id + '/' + r.node_id;
      if (seen.has(k)) continue;
      seen.add(k);
      rows.push({ doc: r.doc_id, node: r.node_id, content: r.content, note: r.note });
    }
    app.relCache = { time: Date.now(), rows };
  }
  const cur = app.store && app.docs.some(d => d.id === app.store.id) ? app.store : null;
  const out = [];
  // nombres al revés escritos en el texto ("hijo de/padre de"), además de los de Configuración
  const inv = new Map();
  const take = (doc, node, text) => {
    for (const rel of parseRelations(text)) {
      if (rel.inverse) { inv.set(rel.label, rel.inverse); inv.set(rel.inverse, rel.label); }
      // "[@Melkor y @Ulmo son %Ainur]": una relación por cada uno de la izquierda
      for (const f of rel.from) {
        const from = canonTag(app, f);
        const to = rel.to.map(t => canonTag(app, t)).filter(t => t !== from);
        if (to.length) out.push({ from, label: rel.label, to, note: rel.note, doc, node });
      }
    }
  };
  for (const r of app.relCache.rows) if (!cur || r.doc !== cur.id) { take(r.doc, r.node, r.content); take(r.doc, r.node, r.note); }
  if (cur) for (const id of cur.walk(cur.id)) { const n = cur.get(id); if (n) { take(cur.id, id, n.content); take(cur.id, id, n.note); } }
  app.textInverses = inv;
  return out;
}

// ---------------- Nombre al revés ("hijo de" ↔ "padre de") ----------------

/** Nombre al revés de una etiqueta, o '' (setting relInverses, guardado en los dos sentidos). */
export function inverseOf(app, label) {
  return ((app.settings.relInverses || {})[label] || (app.textInverses && app.textInverses.get(label)) || '').trim();
}

/** Guarda (o quita, con '') el par etiqueta ↔ al revés. Una relación simétrica usa la misma palabra. */
export function setInverse(app, label, inv) {
  const map = { ...(app.settings.relInverses || {}) };
  const old = map[label];
  if (old && map[old] === label) delete map[old];
  delete map[label];
  inv = (inv || '').trim().toLowerCase();
  if (inv) {
    const prev = map[inv];
    if (prev && map[prev] === inv) delete map[prev];
    map[label] = inv; map[inv] = label;
  }
  app.setSetting('relInverses', map);
}

/** Los pares como texto, uno por renglón: "hijo de = padre de". */
export function inversesText(app) {
  const map = app.settings.relInverses || {};
  const seen = new Set(), lines = [];
  for (const [a, b] of Object.entries(map)) {
    if (seen.has(a)) continue;
    seen.add(a); seen.add(b);
    lines.push(a + ' = ' + b);
  }
  return lines.sort((x, y) => x.localeCompare(y)).join('\n');
}

export function setInversesText(app, text) {
  const map = {};
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*(.+?)\s*(?:=|↔|<->)\s*(.+?)\s*$/.exec(line);
    if (!m) continue;
    const a = m[1].toLowerCase(), b = m[2].toLowerCase();
    map[a] = b; map[b] = a;
  }
  app.setSetting('relInverses', map);
}

/** Pide el nombre al revés de una etiqueta. */
export async function askInverse(app, label, after) {
  const { promptDialog } = await import('./ui.js');
  const v = await promptDialog(tr('Al revés de "{0}"', label), inverseOf(app, label), tr('Por ejemplo: padre de. Vacío: sin nombre al revés.'));
  if (v === null || v === undefined) return;
  setInverse(app, label, v);
  after && after();
}

/** Relaciones de un tag: salientes agrupadas por etiqueta y entrantes. */
export async function relationsOf(app, tag) {
  tag = canonTag(app, tag);
  const all = await allRelations(app);
  const out = new Map(), inc = new Map();
  for (const r of all) {
    if (r.from === tag) for (const t of r.to) { const g = out.get(r.label) || []; if (!g.some(x => x.tag === t)) g.push({ tag: t, rel: r, label: r.label }); out.set(r.label, g); }
    if (r.to.includes(tag)) {
      // con nombre al revés se lee desde este lado ("padre de @Aldric"); si no, entrante ("← hijo de")
      const inv = inverseOf(app, r.label);
      const map = inv ? out : inc, key = inv || r.label;
      const g = map.get(key) || [];
      if (!g.some(x => x.tag === r.from)) g.push({ tag: r.from, rel: r, label: r.label });
      map.set(key, g);
    }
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
    h('span', { class: 'RelRow-label' + (incoming ? ' is-in' : '') + (inverseOf(app, items[0].label) === items[0].label ? ' is-sym' : ''), text: (incoming ? '← ' : '') + label, title: tr('Clic: ir al ítem. Clic derecho: nombre al revés'),
      onclick: () => app.goTo(items[0].rel.doc, items[0].rel.node),
      oncontextmenu: (e) => { e.preventDefault(); askInverse(app, items[0].label, () => app.openTagPage(tag)); } }),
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
    this.labelSel = h('select', { class: 'RelPanel-label', title: tr('Mostrar solo una relación') });
    this.labelSel.addEventListener('change', () => { this.only = this.labelSel.value; this.draw(); });
    this.only = '';
    this.graph = h('div', { class: 'RelGraph' });
    this.el = h('aside', { class: 'PdfPanel RelPanel' },
      h('div', { class: 'PdfPanel-resizer', title: tr('Arrastrá para cambiar el ancho') }),
      h('div', { class: 'PdfPanel-header' },
        h('b', { class: 'RelPanel-kicker', text: tr('Relaciones') }), this.title,
        h('span', { class: 'PdfPanel-tools' }, this.labelSel, this.levelSel,
          h('span', { class: 'PdfPanel-close', text: '×', title: tr('Cerrar (Esc)'), onclick: () => this.close() }))),
      this.graph,
      h('div', { class: 'RelPanel-foot', text: tr('Se arma con lo que escribís entre corchetes, en cualquier parte del texto: [@Aldric hijo de @Bran]. Clic en un nodo: ir a su página.') }));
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
    this.fillLabels();
    this.draw();
  }

  /** Lista de etiquetas para filtrar ("hijo de" y "padre de" van juntas). */
  fillLabels() {
    const seen = new Map();
    for (const r of this.rels || []) {
      const inv = inverseOf(this.app, r.label);
      const key = inv && inv < r.label ? inv : r.label;
      if (!seen.has(key)) seen.set(key, inv && inv !== key ? key + ' / ' + inv : key);
    }
    if (this.only && !seen.has(this.only)) this.only = '';
    this.labelSel.textContent = '';
    this.labelSel.append(h('option', { value: '', text: tr('Todas las relaciones') }),
      ...[...seen].sort((a, b) => a[0].localeCompare(b[0])).map(([k, l]) => h('option', { value: k, text: l, selected: k === this.only ? 'selected' : null })));
  }

  refreshSoon() {
    clearTimeout(this.refT);
    this.refT = setTimeout(async () => { if (!this.el.isConnected) return; this.app.relCache = null; this.rels = await allRelations(this.app); this.fillLabels(); this.draw(); }, 600);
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
      if (!edges.has(k)) edges.set(k, { a, b, labels: [] });
      const L = edges.get(k).labels;
      if (!L.some(x => x.from === a && x.label === label)) L.push({ from: a, label });
      (nb.get(a) || nb.set(a, new Set()).get(a)).add(b);
      (nb.get(b) || nb.set(b, new Set()).get(b)).add(a);
    };
    const only = this.only;
    for (const r of this.rels) {
      if (only && r.label !== only && inverseOf(this.app, r.label) !== only) continue;
      for (const t of r.to) link(r.from, t, r.label);
    }
    const center = this.tag;
    const lvl1 = [...(nb.get(center) || [])].sort();
    if (!lvl1.length) {
      g.append(h('div', { class: 'Page-empty', html: tr('{0} todavía no tiene relaciones. Escribí, en cualquier ítem, algo como <code>[{0} hijo de @alguien]</code> o <code>[{0} vive en &amp;lugar]</code>.', center.replace(/[<&]/g, '')) }));
      return;
    }
    // Sin límites: el dibujo crece con la cantidad de relaciones y el panel lo muestra con zoom y arrastre.
    // El centro del dibujo es (0, 0).
    const pos = new Map([[center, { x: 0, y: 0, lvl: 0 }]]);
    const two = this.level === 2;
    // con nivel 2 los círculos son más chicos, así las líneas (y sus etiquetas) tienen lugar
    const nodeR = (p) => two ? (p.lvl === 0 ? 24 : p.lvl === 1 ? 18 : 14) : (p.lvl === 0 ? 28 : p.lvl === 1 ? 22 : 17);
    // los de nivel 2 de cada vecino (cada uno aparece una sola vez, junto al primero que lo nombra)
    const outerOf = new Map();
    if (two) {
      const taken = new Set([center, ...lvl1]);
      for (const t of lvl1) {
        const o = [...(nb.get(t) || [])].filter(x => !taken.has(x)).sort();
        o.forEach(x => taken.add(x));
        outerOf.set(t, o);
      }
    }
    // la misma disposición de siempre (vecinos repartidos parejo, en una elipse del tamaño del panel);
    // si no entran, la elipse crece y el panel se recorre con zoom y arrastre
    const m = 60, mxg = Math.min(130, W * 0.2);
    const baseX = W / 2 - mxg, baseY = H / 2 - m;
    const k1 = two ? 0.66 : 1;
    const n1 = lvl1.length;
    // unos 75 px entre vecinos (150 para los que tienen nodos afuera, que llevan su abanico)
    const need1 = lvl1.reduce((n, t) => n + ((outerOf.get(t) || []).length ? 150 : 75), 0) / (2 * Math.PI);
    const R1x = Math.max(baseX * k1, need1), R1y = Math.max(baseY * k1, need1);
    const spread = Math.min(0.9, (2 * Math.PI / n1) * 0.8);
    // nivel 2: si entran, en la elipse de afuera como siempre; si no, en un abanico pegado a su vecino
    const maxOuter = Math.max(0, ...lvl1.map(t => (outerOf.get(t) || []).length));
    const R2x = Math.max(baseX, R1x / k1), R2y = Math.max(baseY, R1y / k1);
    const fits2 = maxOuter <= 1 || (maxOuter - 1) * 55 <= spread * Math.min(R2x, R2y);
    lvl1.forEach((t, i) => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n1;
      const px = R1x * Math.cos(a), py = R1y * Math.sin(a);
      pos.set(t, { x: px, y: py, lvl: 1, a });
      const outer = outerOf.get(t) || [];
      outer.forEach((x, j) => {
        if (fits2) {
          const b = a + (outer.length === 1 ? 0 : (j / (outer.length - 1) - 0.5) * spread);
          pos.set(x, { x: R2x * Math.cos(b), y: R2y * Math.sin(b), lvl: 2, a: b });
          return;
        }
        // abanico hacia afuera, en filas de hasta 5 (cada fila un poco más lejos)
        const row = Math.floor(j / 5), inRow = Math.min(5, outer.length - row * 5), k = j % 5;
        const fan = Math.min(1.5, (inRow - 1) * 0.36);
        const b = a + (inRow === 1 ? 0 : (k / (inRow - 1) - 0.5) * fan);
        const d = 105 + row * 62;
        pos.set(x, { x: px + d * Math.cos(b), y: py + d * Math.sin(b), lvl: 2, a: b, ox: px, oy: py });
      });
    });
    // tamaño del dibujo (con lugar para los nombres)
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pos.values()) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    this.world = { minX: minX - 140, minY: minY - 60, maxX: maxX + 140, maxY: maxY + 60 };
    const s = svg('svg', { width: W, height: H, class: 'RelGraph-svg' });
    this.svgEl = s;
    const world = svg('g', { class: 'RelWorld' });
    this.worldEl = world;
    const eg = svg('g', { class: 'RelEdges' }), lg = svg('g', { class: 'RelLabels' }), ng = svg('g', { class: 'RelNodes' });
    const defs = svg('defs');
    const mk = svg('marker', { id: 'relArrow', viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse' });
    mk.append(svg('path', { d: 'M0,1 L9,5 L0,9 z', class: 'RelArrow' }));
    defs.append(mk);
    s.append(defs);
    const fits = []; // etiquetas para recortar cuando ya se pueden medir
    const radius = (p) => nodeR(p) + 3;
    for (const e of edges.values()) {
      const pa = pos.get(e.a), pb = pos.get(e.b);
      if (!pa || !pb) continue;
      const far = pa.lvl && pb.lvl;
      // se lee desde el nodo de adentro: "padre de" si hay nombre al revés; si no, la flecha entra
      const [pin, pout] = pa.lvl <= pb.lvl ? [pa, pb] : [pb, pa];
      const inName = pin === pa ? e.a : e.b;
      let fwd = false, back = false;
      const names = [];
      for (const x of e.labels) {
        const inv = inverseOf(this.app, x.label);
        if (inv === x.label) { names.push(x.label); continue; } // simétrica: sin punta
        if (x.from === inName) { names.push(x.label); fwd = true; }
        else if (inv) { names.push(inv); fwd = true; }
        else { names.push(x.label); back = true; }
      }
      // la línea va de borde a borde de los círculos, así las puntas se ven
      const dx = pout.x - pin.x, dy = pout.y - pin.y, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const x1 = pin.x + ux * radius(pin), y1 = pin.y + uy * radius(pin);
      const x2 = pout.x - ux * radius(pout), y2 = pout.y - uy * radius(pout);
      // una cuerda que pasa cerca del centro se curva, así no tapa el nodo del medio
      const cx0 = 0, cy0 = 0, clear = Math.max(72, Math.min(R1x, R1y) * 0.55);
      let mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      let d = null;
      if (pin.lvl > 0 && Math.hypot(mx - cx0, my - cy0) < clear) {
        let nx = mx - cx0, ny = my - cy0, nl = Math.hypot(nx, ny);
        if (nl < 1) { nx = -uy; ny = ux; if (ny < 0) { nx = -nx; ny = -ny; } nl = 1; }
        nx /= nl; ny /= nl;
        const tx = cx0 + nx * clear, ty = cy0 + ny * clear;
        const qx = 2 * tx - mx, qy = 2 * ty - my;
        // los extremos salen hacia el punto de control (para que la punta quede en el borde)
        const a1 = Math.atan2(qy - pin.y, qx - pin.x), a2 = Math.atan2(qy - pout.y, qx - pout.x);
        const sx = pin.x + Math.cos(a1) * radius(pin), sy = pin.y + Math.sin(a1) * radius(pin);
        const ex = pout.x + Math.cos(a2) * radius(pout), ey = pout.y + Math.sin(a2) * radius(pout);
        d = `M${sx.toFixed(1)},${sy.toFixed(1)} Q${qx.toFixed(1)},${qy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
        mx = tx; my = ty;
      }
      const attrs = { class: 'RelEdge' + (far ? ' is-far' : ''), fill: 'none', 'marker-end': fwd ? 'url(#relArrow)' : null, 'marker-start': back ? 'url(#relArrow)' : null };
      eg.append(d ? svg('path', { d, ...attrs }) : svg('line', { x1, y1, x2, y2, ...attrs }));
      // etiqueta a lo largo de la línea (siempre legible, de izquierda a derecha)
      const label = [...new Set(names)].join(' · ');
      let ang = Math.atan2(dy, dx) * 180 / Math.PI;
      if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
      const t = svg('text', { x: mx, y: my, dy: '-4', class: 'RelEdge-label', 'text-anchor': 'middle', transform: `rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})` });
      t.textContent = label.length > 30 ? label.slice(0, 29) + '…' : label;
      fits.push({ t, label, w: d ? 2 * clear : Math.hypot(x2 - x1, y2 - y1) - 4 });
      lg.append(t);
    }
    for (const [t, p] of pos) {
      const tt = tagTypeOf(t);
      const color = (tt && tt.color) || '#7a7a7a';
      const r = nodeR(p);
      const node = svg('g', { class: 'RelNode' + (p.lvl === 0 ? ' is-center' : ''), transform: `translate(${p.x},${p.y})`, tabindex: '0', role: 'button', 'aria-label': t, style: `--c:${color}` });
      node.append(svg('circle', { r }));
      // el nombre va del lado de afuera del nodo, donde no llegan las líneas que vienen del centro
      let lx = 0, ly = r + 14, anchor = 'middle';
      if (p.lvl > 0) {
        // en un abanico, hacia afuera de su vecino
        const vx = p.x - (p.ox || 0), vy = p.y - (p.oy || 0), vl = Math.hypot(vx, vy) || 1;
        const ux2 = vx / vl, uy2 = vy / vl;
        // con nodos más afuera (nivel 2), al costado: arriba o abajo lo cruzan sus líneas
        const side = p.lvl === 1 && this.level === 2 && [...(nb.get(t) || [])].some(x => pos.get(x) && pos.get(x).lvl === 2);
        if (!side && uy2 < -0.5) { ly = -r - 7; }
        else if (side || uy2 <= 0.5) { lx = (ux2 > 0 ? 1 : -1) * (r + 6); ly = 4; anchor = ux2 > 0 ? 'start' : 'end'; }
      }
      const label = svg('text', { x: lx, y: ly, 'text-anchor': anchor, class: 'RelNode-label' });
      label.textContent = t.length > 22 ? t.slice(0, 21) + '…' : t;
      const sym = svg('text', { y: 5, 'text-anchor': 'middle', class: 'RelNode-sym' });
      sym.textContent = t[0];
      node.append(sym, label);
      const titleEl = svg('title'); titleEl.textContent = t; node.append(titleEl);
      const go = () => { if (t === this.tag) { this.app.openTagPage(t); return; } this.show(t); this.app.openTagPage(t); };
      node.addEventListener('click', () => { if (!this.dragged) go(); });
      node.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      ng.append(node);
    }
    world.append(eg, lg, ng);
    s.append(world);
    g.append(s, this.zoomBar());
    // el mismo tag y nivel (por ejemplo, al guardar): se queda donde estaba; si no, todo a la vista
    const key = this.tag + '|' + this.level + '|' + this.only;
    if (this.viewKey !== key || !this.view) { this.viewKey = key; this.fit(W, H, true); } else this.applyView();
    this.bindPan(s);
    // cada etiqueta entra en su línea: se recorta midiendo el texto real
    for (const f of fits) {
      let txt = f.t.textContent;
      if (f.t.getComputedTextLength() <= f.w) continue;
      while (txt.length > 4 && f.t.getComputedTextLength() > f.w) { txt = txt.slice(0, -2); f.t.textContent = txt + '…'; }
      const tl = svg('title'); tl.textContent = f.label; f.t.append(tl);
    }
  }

  // ---------------- Zoom y arrastre ----------------

  /** Botones de abajo a la derecha: alejar, acercar, ajustar y ampliar el panel. */
  zoomBar() {
    const btn = (text, title, fn, cls = '') => h('button', { class: 'RelZoom-btn' + cls, text, title, 'aria-label': title, onclick: (e) => { e.stopPropagation(); fn(); } });
    const r = () => this.graph.getBoundingClientRect();
    return h('div', { class: 'RelZoom' },
      btn('−', tr('Alejar (rueda del mouse)'), () => this.zoomAt(1 / 1.25, r().width / 2, r().height / 2)),
      btn('+', tr('Acercar (rueda del mouse)'), () => this.zoomAt(1.25, r().width / 2, r().height / 2)),
      btn(tr('Ajustar'), tr('Ver todo el grafo'), () => this.fit(r().width, r().height), ' is-text'),
      btn(this.wide ? '⤡' : '⤢', this.wide ? tr('Volver al ancho de antes') : tr('Ampliar el panel'), () => this.toggleWide()));
  }

  /** Todo el dibujo a la vista (sin agrandar más de 1:1); al abrir, centrado en el tag y sin achicar demasiado. */
  fit(W, H, first = false) {
    const w = this.world;
    if (!w) return;
    let k = Math.min(1, W / (w.maxX - w.minX), H / (w.maxY - w.minY));
    let cx = (w.minX + w.maxX) / 2, cy = (w.minY + w.maxY) / 2;
    // al abrir: el tag en el medio y legible; si el grafo es enorme, el resto se recorre arrastrando
    if (first) { k = Math.max(k, 0.7); cx = 0; cy = 0; }
    this.view = { k, tx: W / 2 - cx * k, ty: H / 2 - cy * k };
    this.applyView();
  }

  applyView() {
    const v = this.view;
    if (!v || !this.worldEl) return;
    this.worldEl.setAttribute('transform', `translate(${v.tx.toFixed(1)},${v.ty.toFixed(1)}) scale(${v.k.toFixed(4)})`);
    this.graph.classList.toggle('is-small', v.k < 0.55);
  }

  /** Zoom manteniendo fijo el punto (x, y) del panel. */
  zoomAt(f, x, y) {
    const v = this.view;
    if (!v) return;
    const k = Math.max(0.15, Math.min(3, v.k * f));
    const r = k / v.k;
    this.view = { k, tx: x - (x - v.tx) * r, ty: y - (y - v.ty) * r };
    this.applyView();
  }

  /** Arrastrar el fondo mueve el dibujo; la rueda acerca o aleja. */
  bindPan(el) {
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      this.zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.view) return;
      const x0 = e.clientX, y0 = e.clientY, v0 = { ...this.view };
      this.dragged = false;
      const move = (ev) => {
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        if (!this.dragged && Math.hypot(dx, dy) < 4) return;
        if (!this.dragged) { this.dragged = true; this.graph.classList.add('is-panning'); }
        this.view = { k: v0.k, tx: v0.tx + dx, ty: v0.ty + dy };
        this.applyView();
      };
      const up = () => {
        document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
        this.graph.classList.remove('is-panning');
        // el clic que termina un arrastre no abre el nodo
        setTimeout(() => { this.dragged = false; }, 0);
      };
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
    });
  }

  /** "Ampliar": el panel ocupa casi toda la ventana (otra vez: vuelve al ancho de antes). */
  toggleWide() {
    if (this.wide) { this.el.style.width = this.wide; this.wide = null; }
    else {
      this.wide = this.el.style.width;
      // deja a la vista un poco del documento, como cualquier panel
      const left = document.getElementById('main').getBoundingClientRect().left;
      this.el.style.width = Math.max(320, Math.min(window.innerWidth - 360, window.innerWidth - left - 160)) + 'px';
    }
    this.viewKey = null; // al cambiar el tamaño, volver a ajustar
  }

  close() {
    this.ro.disconnect();
    this.el.remove();
    document.body.classList.remove('has-pdf');
    if (this.app.pdfPanel === this) this.app.pdfPanel = null;
  }
}

