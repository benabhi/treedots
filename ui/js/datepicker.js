// Selector de fecha (se abre al escribir "!" o al hacer clic en una fecha).
import { h, place } from './ui.js';
import { MONTHS, DOW_SHORT, toToken, parseNatural, parseDateToken, formatDate } from './dates.js';
import { t as tr } from './i18n.js';

let current = null;

export function closeDatePicker() {
  if (current) { current.destroy(); current = null; }
}
export function isDatePickerOpen() { return !!current; }

/**
 * Abre el selector. onPick(token|null) recibe "YYYY-MM-DD" o "YYYY-MM-DD HH:MM" (null = cancelado).
 */
export function openDatePicker(rect, { initial = null, onPick }) {
  closeDatePicker();
  const init = initial ? parseDateToken(initial) : null;
  let sel = init ? init.date : null;
  let withTime = init ? init.time : false;
  let view = new Date((sel || new Date()).getFullYear(), (sel || new Date()).getMonth(), 1);
  const input = h('input', { class: 'DatePicker-input', placeholder: tr('hoy, mañana, lunes, 15/3, 2026-03-15 10:30…'), value: initial || '' });
  const hint = h('span', { class: 'DatePicker-hint' });
  const title = h('span');
  const grid = h('div', { class: 'DatePicker-grid' });
  const el = h('div', { class: 'Popup DatePicker' },
    input,
    h('div', { class: 'DatePicker-head' },
      h('span', { class: 'DatePicker-nav', text: '‹', onclick: () => { view.setMonth(view.getMonth() - 1); draw(); } }),
      title,
      h('span', { class: 'DatePicker-nav', text: '›', onclick: () => { view.setMonth(view.getMonth() + 1); draw(); } })),
    grid,
    h('div', { class: 'DatePicker-foot' },
      h('a', { text: tr('Hoy'), onclick: () => finish({ date: new Date(), time: false }) }),
      hint),
  );
  el.addEventListener('mousedown', e => { if (e.target !== input) e.preventDefault(); });

  function draw() {
    title.textContent = `${MONTHS[view.getMonth()][0].toUpperCase()}${MONTHS[view.getMonth()].slice(1)} ${view.getFullYear()}`;
    grid.innerHTML = '';
    DOW_SHORT.forEach(d => grid.append(h('div', { class: 'DatePicker-dow', text: d })));
    const first = new Date(view);
    const start = new Date(first); start.setDate(1 - first.getDay());
    const today = new Date(); today.setHours(0, 0, 0, 0);
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const cls = ['DatePicker-day'];
      if (d.getMonth() !== view.getMonth()) cls.push('is-other');
      if (+d === +today) cls.push('is-today');
      if (sel && d.toDateString() === sel.toDateString()) cls.push('is-selected');
      grid.append(h('div', { class: cls.join(' '), text: d.getDate(), onclick: () => {
        const nd = new Date(d);
        if (withTime && sel) nd.setHours(sel.getHours(), sel.getMinutes());
        finish({ date: nd, time: withTime });
      } }));
    }
  }

  function finish(p) {
    const tok = p ? toToken(p.date, p.time) : null;
    const cb = onPick;
    closeDatePicker();
    cb(tok);
  }

  input.addEventListener('input', () => {
    const p = parseNatural(input.value);
    if (p) { sel = p.date; withTime = p.time; view = new Date(sel.getFullYear(), sel.getMonth(), 1); hint.textContent = formatDate(p); }
    else hint.textContent = input.value ? '¿?' : '';
    draw();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); const p = parseNatural(input.value) || (sel ? { date: sel, time: withTime } : { date: new Date(), time: false }); finish(p); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
  });
  const onDown = (e) => { if (!el.contains(e.target)) finish(null); };
  setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);

  draw();
  place(el, rect, { side: 'below' });
  setTimeout(() => { input.focus(); input.select(); }, 0);
  current = { destroy: () => { el.remove(); document.removeEventListener('mousedown', onDown, true); } };
}
