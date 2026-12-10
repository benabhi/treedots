// Utilidades de interfaz: menús, popups, modales, avisos.
import { icons } from './icons.js';
import { esc } from './markup.js';
import { t as tr } from './i18n.js';

const layer = () => document.getElementById('layer');

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(c));
  return el;
}

/** Ubica un popup junto a un rectángulo, sin salirse de la ventana. */
export function place(el, rect, { side = 'below', align = 'left', gap = 2 } = {}) {
  el.style.left = '0px'; el.style.top = '0px'; el.style.visibility = 'hidden';
  layer().append(el);
  const r = el.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight;
  let x, y;
  if (side === 'right') { x = rect.right + gap; y = rect.top; }
  else if (side === 'left') { x = rect.left - r.width - gap; y = rect.top; }
  else { x = align === 'right' ? rect.right - r.width : rect.left; y = rect.bottom + gap; }
  if (side === 'below' && y + r.height > H - 6 && rect.top - r.height - gap > 6) y = rect.top - r.height - gap;
  if (side === 'right' && x + r.width > W - 6) x = rect.left - r.width - gap;
  if (side === 'left' && x < 6) x = rect.right + gap;
  x = Math.max(6, Math.min(x, W - r.width - 6));
  y = Math.max(6, Math.min(y, H - r.height - 6));
  el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.visibility = '';
  return el;
}

// ---------------- Menús ----------------

let openMenus = [];
let menuCleanup = null;

export function closeMenus() {
  openMenus.forEach(m => m.remove());
  openMenus = [];
  if (menuCleanup) { const f = menuCleanup; menuCleanup = null; f(); }
}

export function isMenuOpen() { return openMenus.length > 0; }

/**
 * items: [{ label, icon, shortcut, action, disabled, submenu: [...] } | '-' | { custom: Element }]
 */
export function showMenu(items, rect, opts = {}) {
  if (!opts.sub) closeMenus();
  const el = h('div', { class: 'Popup Menu' });
  let subOpen = null;
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { el.append(h('div', { class: 'Menu-sep' })); continue; }
    if (it.custom) { el.append(it.custom); continue; }
    const row = h('div', { class: 'Menu-item' + (it.disabled ? ' is-disabled' : '') },
      h('span', { class: 'Menu-icon', html: it.icon ? (icons[it.icon] || '') : '' }),
      h('span', { class: 'Menu-label', text: it.label }),
      it.shortcut ? h('span', { class: 'Menu-shortcut', text: it.shortcut }) : null,
      it.submenu ? h('span', { class: 'Menu-arrow', text: '▸' }) : null,
    );
    row.addEventListener('mouseenter', () => {
      if (subOpen) { subOpen.remove(); openMenus = openMenus.filter(m => m !== subOpen); subOpen = null; }
      if (it.submenu && !it.disabled) subOpen = showMenu(it.submenu, row.getBoundingClientRect(), { sub: true, side: 'right' });
    });
    row.addEventListener('mousedown', e => e.preventDefault());
    row.addEventListener('click', e => {
      e.stopPropagation();
      if (it.disabled || it.submenu) return;
      closeMenus();
      it.action && it.action();
    });
    el.append(row);
  }
  el.addEventListener('mousedown', e => e.preventDefault());
  place(el, rect, { side: opts.side || 'below', align: opts.align || 'left' });
  openMenus.push(el);
  if (!opts.sub) {
    const onDown = (e) => { if (!openMenus.some(m => m.contains(e.target))) closeMenus(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeMenus(); } };
    setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);
    document.addEventListener('keydown', onKey, true);
    menuCleanup = () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      opts.onClose && opts.onClose();
    };
  }
  return el;
}

// ---------------- Modales ----------------

export function modal({ title, body, buttons = [], width, onClose }) {
  const backdrop = h('div', { class: 'Modal-backdrop' });
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape' && !isMenuOpen()) { e.preventDefault(); e.stopPropagation(); close(); } };
  const box = h('div', { class: 'Modal', style: width ? { width: width + 'px' } : null },
    h('div', { class: 'Modal-header' }, h('span', { text: title || '' }), h('span', { class: 'Modal-close', text: '×', onclick: close })),
    h('div', { class: 'Modal-body' }, body),
    buttons.length ? h('div', { class: 'Modal-footer' }, buttons.filter(Boolean).map(b =>
      h('button', { class: 'Btn' + (b.primary ? ' is-primary' : '') + (b.danger ? ' is-danger' : ''), text: b.label, onclick: () => { if (b.action && b.action() === false) return; close(); } }))) : null,
  );
  backdrop.append(box);
  backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey, true);
  layer().append(backdrop);
  return { close, el: box };
}

export function confirmDialog(message, { okLabel = tr('Aceptar'), danger = false } = {}) {
  return new Promise(resolve => {
    let done = false;
    modal({
      title: tr('Confirmar'),
      body: h('div', { text: message }),
      buttons: [
        { label: tr('Cancelar'), action: () => { done = true; resolve(false); } },
        { label: okLabel, primary: !danger, danger, action: () => { done = true; resolve(true); } },
      ],
      width: 420,
      onClose: () => { if (!done) resolve(false); },
    });
  });
}

export function promptDialog(title, value = '', placeholder = '') {
  return new Promise(resolve => {
    let done = false;
    const input = h('input', { class: 'Finder-input', value, placeholder });
    const m = modal({
      title, body: input, width: 440,
      buttons: [
        { label: tr('Cancelar'), action: () => { done = true; resolve(null); } },
        { label: tr('Aceptar'), primary: true, action: () => { done = true; resolve(input.value); } },
      ],
      onClose: () => { if (!done) resolve(null); },
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); done = true; resolve(input.value); m.close(); } });
    setTimeout(() => { input.focus(); input.select(); }, 0);
  });
}

// ---------------- Avisos ----------------

let toastTimer;
export function toast(msg, ms = 2200) {
  document.querySelectorAll('.Toast').forEach(t => t.remove());
  const t = h('div', { class: 'Toast', text: msg });
  layer().append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), ms);
}

let tip;
export function tooltip(el, text) {
  el.addEventListener('mouseenter', () => {
    tip && tip.remove();
    tip = h('div', { class: 'Tooltip', text: typeof text === 'function' ? text() : text });
    document.body.append(tip);
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let x = r.left + r.width / 2 - tr.width / 2;
    let y = r.bottom + 6;
    if (r.left < 60) { x = r.right + 8; y = r.top + r.height / 2 - tr.height / 2; }
    tip.style.left = Math.max(4, Math.min(x, innerWidth - tr.width - 4)) + 'px';
    tip.style.top = y + 'px';
  });
  el.addEventListener('mouseleave', () => { tip && tip.remove(); tip = null; });
  el.addEventListener('mousedown', () => { tip && tip.remove(); tip = null; });
}

export function lightbox(src) {
  const lb = h('div', { class: 'Lightbox', onclick: () => lb.remove() }, h('img', { src }));
  const onKey = (e) => { if (e.key === 'Escape') { lb.remove(); document.removeEventListener('keydown', onKey, true); } };
  document.addEventListener('keydown', onKey, true);
  layer().append(lb);
}

export { esc };
