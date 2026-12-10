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
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) { if (sv) el.style.setProperty(sk, sv); } else el.style[sk] = sv; } }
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
// Si lo último fue el teclado, los menús que se abren reciben el foco (para el lector de pantalla).
let viaKeyboard = false;
document.addEventListener('keydown', (e) => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) viaKeyboard = true; }, true);
document.addEventListener('pointerdown', () => { viaKeyboard = false; }, true);
export const lastInputWasKeyboard = () => viaKeyboard;

let menuRestore = null;

export function showMenu(items, rect, opts = {}) {
  if (!opts.sub) {
    closeMenus();
    // a dónde vuelve el foco al cerrar (con el cursor donde estaba)
    const prev = document.activeElement;
    const sel = window.getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    menuRestore = () => {
      if (!prev || !prev.isConnected || !openMenusHadFocus) return;
      prev.focus({ preventScroll: true });
      if (range && prev.isContentEditable) { const s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(range); }
    };
    openMenusHadFocus = false;
  }
  const el = h('div', { class: 'Popup Menu', role: 'menu' });
  let subOpen = null;
  const closeSub = () => { if (subOpen) { subOpen.remove(); openMenus = openMenus.filter(m => m !== subOpen); subOpen = null; } };
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { el.append(h('div', { class: 'Menu-sep', role: 'separator' })); continue; }
    if (it.custom) { el.append(it.custom); continue; }
    const row = h('div', { class: 'Menu-item' + (it.disabled ? ' is-disabled' : ''), role: 'menuitem', tabindex: '-1',
      'aria-disabled': it.disabled ? 'true' : null, 'aria-haspopup': it.submenu ? 'menu' : null },
      h('span', { class: 'Menu-icon', html: it.icon ? (icons[it.icon] || '') : '' }),
      h('span', { class: 'Menu-label', text: it.label }),
      it.shortcut ? h('span', { class: 'Menu-shortcut', text: it.shortcut }) : null,
      it.submenu ? h('span', { class: 'Menu-arrow', text: '▸', 'aria-hidden': 'true' }) : null,
    );
    row.openSub = () => {
      closeSub();
      if (it.submenu && !it.disabled) { subOpen = showMenu(it.submenu, row.getBoundingClientRect(), { sub: true, side: 'right' }); subOpen.parentRow = row; }
      return subOpen;
    };
    row.addEventListener('mouseenter', () => row.openSub());
    row.addEventListener('mousedown', e => e.preventDefault());
    row.addEventListener('click', e => {
      e.stopPropagation();
      if (it.disabled) return;
      if (it.submenu) { const sm = row.openSub(); if (sm && viaKeyboard) focusMenuItem(sm, 0); return; }
      closeMenus();
      it.action && it.action();
    });
    el.append(row);
  }
  el.addEventListener('mousedown', e => e.preventDefault());
  el.addEventListener('focusin', () => { openMenusHadFocus = true; });
  place(el, rect, { side: opts.side || 'below', align: opts.align || 'left' });
  openMenus.push(el);
  if (!opts.sub) {
    const onDown = (e) => { if (!openMenus.some(m => m.contains(e.target))) closeMenus(); };
    const onKey = (e) => {
      // el menú que tiene el foco (o el último abierto)
      const a = document.activeElement;
      const cur = openMenus.find(m => m.contains(a)) || openMenus[openMenus.length - 1];
      const rows = [...cur.querySelectorAll(':scope > .Menu-item:not(.is-disabled)')];
      const i = rows.indexOf(a);
      const k = e.key;
      const stop = () => { e.stopPropagation(); e.preventDefault(); };
      if (k === 'Escape' || (k === 'ArrowLeft' && cur.parentRow)) {
        stop();
        if (cur.parentRow) { const pr = cur.parentRow; cur.remove(); openMenus = openMenus.filter(m => m !== cur); pr.focus(); }
        else if (k === 'Escape') closeMenus();
      } else if (k === 'ArrowDown' || k === 'ArrowUp') {
        stop();
        if (!rows.length) return;
        const n = i < 0 ? (k === 'ArrowDown' ? 0 : rows.length - 1) : (i + (k === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
        rows[n].focus();
      } else if (k === 'Home' || k === 'End') {
        stop(); if (rows.length) rows[k === 'Home' ? 0 : rows.length - 1].focus();
      } else if (k === 'ArrowRight' && i >= 0 && rows[i].openSub) {
        const sm = rows[i].getAttribute('aria-haspopup') ? rows[i].openSub() : null;
        if (sm) { stop(); focusMenuItem(sm, 0); }
      } else if ((k === 'Enter' || k === ' ') && i >= 0) {
        stop(); rows[i].click();
      } else if (k === 'Tab') {
        stop(); closeMenus();
      }
    };
    setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);
    document.addEventListener('keydown', onKey, true);
    menuCleanup = () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      const r = menuRestore; menuRestore = null;
      r && r();
      opts.onClose && opts.onClose();
    };
    if (viaKeyboard) focusMenuItem(el, 0);
  }
  return el;
}

let openMenusHadFocus = false;

function focusMenuItem(menu, idx) {
  const rows = [...menu.querySelectorAll(':scope > .Menu-item:not(.is-disabled)')];
  if (rows.length) rows[Math.max(0, Math.min(idx, rows.length - 1))].focus({ preventScroll: true });
}

// ---------------- Modales ----------------

let modalSeq = 0;
export function modal({ title, body, buttons = [], width, onClose }) {
  const prev = document.activeElement;
  const backdrop = h('div', { class: 'Modal-backdrop' });
  const close = () => {
    const hadFocus = backdrop.contains(document.activeElement) || document.activeElement === document.body;
    backdrop.remove(); document.removeEventListener('keydown', onKey, true); onClose && onClose();
    // el foco vuelve a donde estaba (si nadie lo movió)
    if (hadFocus && prev && prev.isConnected && (document.activeElement === document.body || !document.activeElement)) prev.focus({ preventScroll: true });
  };
  const focusables = () => [...box.querySelectorAll('input:not([type=hidden]):not([disabled]), textarea, select, button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
  const onKey = (e) => {
    if (e.key === 'Escape' && !isMenuOpen()) { e.preventDefault(); e.stopPropagation(); close(); return; }
    // Tab no se escapa de la ventana
    if (e.key === 'Tab' && backdrop.isConnected && backdrop === layer().querySelector('.Modal-backdrop:last-of-type')) {
      const f = focusables();
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
    }
  };
  const titleId = 'modal-title-' + (++modalSeq);
  const box = h('div', { class: 'Modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, style: width ? { width: width + 'px' } : null },
    h('div', { class: 'Modal-header' }, h('span', { id: titleId, text: title || '' }), h('span', { class: 'Modal-close', text: '×', role: 'button', tabindex: '0', 'aria-label': tr('Cerrar'), onclick: close })),
    h('div', { class: 'Modal-body' }, body),
    buttons.length ? h('div', { class: 'Modal-footer' }, buttons.filter(Boolean).map(b =>
      h('button', { class: 'Btn' + (b.primary ? ' is-primary' : '') + (b.danger ? ' is-danger' : ''), text: b.label, onclick: () => { if (b.action && b.action() === false) return; close(); } }))) : null,
  );
  backdrop.append(box);
  backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey, true);
  layer().append(backdrop);
  // foco adentro: lo que el que abrió la ventana enfoque, o el primer campo, o el botón principal
  setTimeout(() => {
    if (!backdrop.isConnected || box.contains(document.activeElement)) return;
    const f = box.querySelector('.Modal-body input:not([type=hidden]), .Modal-body textarea, .Modal-body select') || box.querySelector('.Btn.is-primary') || focusables()[0];
    if (f) f.focus({ preventScroll: true });
  }, 0);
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
export function toast(msg, ms = 2200, action = null) {
  document.querySelectorAll('.Toast').forEach(t => t.remove());
  const t = h('div', { class: 'Toast' + (action ? ' has-action' : ''), role: 'status', 'aria-live': 'polite' }, h('span', { text: msg }),
    action ? h('button', { class: 'Toast-action', text: action.label || tr('Deshacer'), onclick: () => { t.remove(); action.run(); } }) : null);
  if (action) ms = Math.max(ms, 6000);
  layer().append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), ms);
}

let tip;
export function tooltip(el, text) {
  if (typeof text === 'string' && !el.hasAttribute('aria-label')) el.setAttribute('aria-label', text);
  const show = () => {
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
  };
  el.addEventListener('mouseenter', show);
  // con el teclado también aparece (solo cuando el foco se ve)
  el.addEventListener('focus', () => { if (el.matches(':focus-visible')) show(); });
  el.addEventListener('blur', () => { tip && tip.remove(); tip = null; });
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
