// Piezas comunes de los lectores (PDF y EPUB): la barra de búsqueda dentro del libro y la
// lista de citas ordenadas por página o capítulo.
import { h, showMenu, toast } from './ui.js';
import { api } from './api.js';
import { icons } from './icons.js';
import { plain } from './markup.js';
import { t as tr } from './i18n.js';

/** Pasa a minúsculas y quita los acentos letra por letra (el largo no cambia: sirve para ubicar coincidencias). */
export function fold(s) {
  let out = '';
  for (const c of s) { const b = c.normalize('NFD')[0] || c; out += b.length === c.length ? b.toLowerCase() : c.toLowerCase(); }
  return out.length === s.length ? out : s.toLowerCase();
}

const WORD = /[\p{L}\p{N}_]/u;

/** Posiciones [inicio, fin) de `q` dentro de `text` (sin distinguir acentos ni mayúsculas, salvo caseSens). */
export function findAll(text, q, { caseSens = false, whole = false } = {}) {
  if (!q) return [];
  const T = caseSens ? text : fold(text), Q = caseSens ? q : fold(q);
  const out = [];
  let i = T.indexOf(Q);
  while (i >= 0) {
    const e = i + Q.length;
    if (!whole || ((i === 0 || !WORD.test(text[i - 1])) && (e >= text.length || !WORD.test(text[e])))) out.push([i, e]);
    i = T.indexOf(Q, i + Math.max(1, Q.length));
  }
  return out;
}

/** Barra "Buscar en el libro": avisa los cambios; el lector busca y dice cuántas hay. */
export class FindBar {
  constructor({ onSearch, onMove, onClose, placeholder }) {
    this.opts = { caseSens: false, whole: false };
    this.input = h('input', { class: 'FindBar-input', type: 'search', placeholder: placeholder || tr('Buscar en el libro…'), spellcheck: 'false' });
    this.count = h('span', { class: 'FindBar-count' });
    const tog = (key, text, title) => {
      const b = h('button', { class: 'PdfPanel-btn FindBar-opt', text, title, onclick: () => { this.opts[key] = !this.opts[key]; b.classList.toggle('is-active', this.opts[key]); this.fire(true); } });
      return b;
    };
    this.el = h('div', { class: 'FindBar u-hidden' },
      h('span', { class: 'FindBar-icon', html: icons.search }), this.input, this.count,
      h('button', { class: 'PdfPanel-btn', text: '▲', title: tr('Anterior (Shift+Enter)'), onclick: () => onMove(-1) }),
      h('button', { class: 'PdfPanel-btn', text: '▼', title: tr('Siguiente (Enter)'), onclick: () => onMove(1) }),
      tog('caseSens', 'Aa', tr('Distinguir mayúsculas')),
      tog('whole', tr('Palabra entera'), tr('Solo palabras enteras')),
      h('span', { class: 'FindBar-spacer' }),
      h('button', { class: 'PdfPanel-btn', text: '×', title: tr('Cerrar (Esc)'), onclick: () => this.close() }));
    this.onSearch = onSearch; this.onClose = onClose;
    let tmr = null;
    this.input.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(() => this.fire(), 220); });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tmr); if (this.last !== this.key()) this.fire(); else onMove(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); }
      e.stopPropagation();
    });
  }

  key() { return this.input.value + '|' + this.opts.caseSens + '|' + this.opts.whole; }
  fire(force) { const k = this.key(); if (!force && k === this.last) return; this.last = k; this.onSearch(this.input.value.trim(), { ...this.opts }); }
  get isOpen() { return !this.el.classList.contains('u-hidden'); }
  open(text) {
    this.el.classList.remove('u-hidden');
    if (text) { this.input.value = text; }
    this.input.focus(); this.input.select();
    if (text) this.fire(true);
  }
  close() {
    if (!this.isOpen) return;
    this.el.classList.add('u-hidden');
    this.last = null;
    this.onSearch('', { ...this.opts });
    this.onClose && this.onClose();
  }
  setCount(cur, total, busy) {
    if (!this.input.value.trim()) { this.count.textContent = ''; return; }
    this.count.textContent = total ? tr('{0} de {1}', cur + 1, total) + (busy ? '…' : '') : (busy ? '…' : tr('Sin resultados'));
    this.el.classList.toggle('is-empty', !total && !busy);
  }
}

/** Texto de una cita para la lista: el ítem sin el enlace a la página ni la imagen. */
export function citaLabel(content) {
  return plain((content || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[(?:p\.|cap\.)[^\]]*\]\(treedots:[^)]*\)/g, '')).replace(/\s+/g, ' ').trim();
}

/**
 * Lista de citas agrupadas (por página o capítulo).
 * items: [{ id, group, groupLabel, order, color, kind, label, sub }]
 */
export function renderCitas(box, items, { colors, hidden, onToggle, onPick, onOpen, onNote, onExport, empty }) {
  box.textContent = '';
  const vis = items.filter(it => !hidden.has(it.color)).sort((a, b) => a.group - b.group || a.order - b.order);
  const bar = h('div', { class: 'Citas-filters' }, h('span', { text: tr('Mostrar:') }));
  for (const [key, label] of colors) {
    bar.append(h('button', { class: `Citas-color c-${key}` + (hidden.has(key) ? ' is-off' : ''), title: tr('{0}: mostrar u ocultar', label), onclick: () => onToggle(key) }));
  }
  if (onExport && vis.length) {
    bar.append(h('span', { class: 'FindBar-spacer' }), h('button', { class: 'PdfPanel-btn Citas-export', html: icons.export + `<span>${tr('Exportar')}</span>`, title: tr('Exportar las citas que se ven, con tus notas'),
      onclick: (e) => showMenu([
        { label: tr('Markdown (.md)'), icon: 'doc', action: () => onExport(vis, 'md') },
        { label: tr('HTML (.html)'), icon: 'export', action: () => onExport(vis, 'html') },
      ], e.currentTarget.getBoundingClientRect()) }));
  }
  box.append(bar);
  if (!vis.length) { box.append(h('div', { class: 'Citas-empty', text: empty })); return; }
  let g = null;
  for (const it of vis) {
    if (it.group !== g) { g = it.group; box.append(h('div', { class: 'Citas-group', text: it.groupLabel })); }
    const text = h('div', { class: 'Citas-text' },
      h('div', { text: it.label || (it.kind === 'area' ? tr('Recorte') : '…') }),
      it.sub ? h('small', { text: it.sub }) : null,
      ...(it.notes || []).map(n => h('div', { class: 'Citas-note', text: n })));
    const row = h('div', { class: 'Citas-item', 'data-ann': it.id, onclick: (e) => { if (!e.target.closest('.Citas-noteInput')) onPick(it); } },
      h('span', { class: `Citas-bar c-${it.color}` }), text,
      onNote ? h('button', { class: 'Citas-go Citas-addNote', text: tr('+ nota'), title: tr('Escribir una nota debajo de esta cita'), onclick: (e) => { e.stopPropagation(); noteInput(text, it, onNote); } }) : null,
      h('button', { class: 'Citas-go', title: tr('Ir al ítem'), html: icons.open || '↗', onclick: (e) => { e.stopPropagation(); onOpen(it); } }));
    box.append(row);
  }
}

/** Campo para escribir una nota debajo de una cita (Enter guarda, Esc cancela). */
function noteInput(parent, it, onNote) {
  const old = parent.querySelector('.Citas-noteInput');
  if (old) { old.focus(); return; }
  const inp = h('textarea', { class: 'Citas-noteInput', rows: 2, placeholder: tr('Tu nota… (Enter guarda, Shift+Enter nueva línea)') });
  inp.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); inp.remove(); }
    else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const v = inp.value.trim();
      inp.remove();
      if (v) await onNote(it, v);
    }
  });
  inp.addEventListener('click', (e) => e.stopPropagation());
  parent.append(inp);
  inp.focus();
}

/** Crea la nota como hijo del ítem de la cita (abre su documento si hace falta). */
export async function addCitaNote(app, it, text) {
  if (!app.store || app.store.id !== it.doc) await app.openDoc(it.doc);
  const s = app.store;
  if (!s || s.id !== it.doc || !s.get(it.node)) return;
  const out = app.outline;
  if (out.editing) out.exitEdit();
  out.op(() => {
    if (s.get(it.node).collapsed) s.update(it.node, { collapsed: false });
    for (const line of text.split('\n').map(x => x.trim()).filter(Boolean)) s.create(it.node, -1, { content: line });
  });
}

const escH = (x) => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HEX = { yellow: '#ffd600', green: '#50c864', blue: '#4696ff', red: '#ff6478', purple: '#9664ff', page: '#9a9a9a' };

/** Texto del archivo con las citas (agrupadas por página o capítulo, con las notas debajo). */
export function citasText(title, items, fmt) {
  const date = new Date().toISOString().slice(0, 10);
  if (fmt === 'md') {
    let out = `# ${tr('Citas de {0}', title)}\n\n_${tr('{0} citas · exportado el {1}', items.length, date)}_\n`;
    let g = null;
    for (const it of items) {
      if (it.group !== g) { g = it.group; out += `\n## ${it.groupLabel}\n\n`; }
      out += '> ' + (it.label || tr('Recorte')).replace(/\n/g, '\n> ') + '\n';
      if (it.sub) out += '>\n> ' + it.sub + '\n';
      for (const n of it.notes || []) out += `\n- ${n}`;
      out += (it.notes && it.notes.length ? '\n' : '') + '\n';
    }
    return out;
  }
  let body = '';
  let g = null;
  for (const it of items) {
    if (it.group !== g) { g = it.group; body += `<h2>${escH(it.groupLabel)}</h2>`; }
    body += `<blockquote style="border-color:${HEX[it.color] || '#ffd600'}">${escH(it.label || tr('Recorte'))}${it.sub ? `<small>${escH(it.sub)}</small>` : ''}</blockquote>`;
    if (it.notes && it.notes.length) body += '<ul>' + it.notes.map(n => `<li>${escH(n)}</li>`).join('') + '</ul>';
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escH(tr('Citas de {0}', title))}</title><style>
body{font:16px/1.55 Georgia,serif;max-width:720px;margin:40px auto;padding:0 20px;color:#222}h1{font-size:28px}h2{font:600 13px system-ui,sans-serif;text-transform:uppercase;letter-spacing:.05em;color:#777;margin:28px 0 8px}
blockquote{margin:10px 0;padding:4px 0 4px 14px;border-left:4px solid}blockquote small{display:block;color:#777;font-size:13px}ul{margin:4px 0 14px 18px;font-family:system-ui,sans-serif;font-size:14px;color:#4e4e4e}.meta{color:#777;font-style:italic}
</style></head><body><h1>${escH(tr('Citas de {0}', title))}</h1><p class="meta">${escH(tr('{0} citas · exportado el {1}', items.length, date))}</p>${body}</body></html>`;
}

export async function exportCitas(title, items, fmt) {
  const safe = (title || 'libro').replace(/\.(pdf|epub)$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'libro';
  try {
    const p = await api.saveTextFile(`${tr('Citas')} - ${safe}.${fmt}`, citasText(title, items, fmt), fmt);
    if (p) toast(tr('Citas exportadas'));
  } catch (e) { toast(tr('No se pudo exportar: ') + e); }
}
