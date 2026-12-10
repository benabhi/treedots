// Piezas comunes de los lectores (PDF y EPUB): la barra de búsqueda dentro del libro y la
// lista de citas ordenadas por página o capítulo.
import { h } from './ui.js';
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
export function renderCitas(box, items, { colors, hidden, onToggle, onPick, onOpen, empty }) {
  box.textContent = '';
  const bar = h('div', { class: 'Citas-filters' }, h('span', { text: tr('Mostrar:') }));
  for (const [key, label] of colors) {
    bar.append(h('button', { class: `Citas-color c-${key}` + (hidden.has(key) ? ' is-off' : ''), title: tr('{0}: mostrar u ocultar', label), onclick: () => onToggle(key) }));
  }
  box.append(bar);
  const vis = items.filter(it => !hidden.has(it.color)).sort((a, b) => a.group - b.group || a.order - b.order);
  if (!vis.length) { box.append(h('div', { class: 'Citas-empty', text: empty })); return; }
  let g = null;
  for (const it of vis) {
    if (it.group !== g) { g = it.group; box.append(h('div', { class: 'Citas-group', text: it.groupLabel })); }
    box.append(h('div', { class: 'Citas-item', 'data-ann': it.id, onclick: () => onPick(it) },
      h('span', { class: `Citas-bar c-${it.color}` }),
      h('div', { class: 'Citas-text' },
        h('div', { text: it.label || (it.kind === 'area' ? tr('Recorte') : '…') }),
        it.sub ? h('small', { text: it.sub }) : null),
      h('button', { class: 'Citas-go', title: tr('Ir al ítem'), html: icons.open || '↗', onclick: (e) => { e.stopPropagation(); onOpen(it); } })));
  }
}
