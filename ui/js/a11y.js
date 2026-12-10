// Accesibilidad: todo con teclado y nombres/roles para lectores de pantalla (NVDA, Narrador).
// - F6 / Shift+F6 recorre las zonas: barra lateral, panel, documento y panel de la derecha.
// - En los paneles (archivos, marcadores, tags, índice, plantillas) las flechas mueven, Enter abre,
//   ←/→ pliegan carpetas, F2 renombra, Shift+F10 abre el menú.
// - Los botones que son solo un ícono reciben nombre (su título) y se pueden usar con Enter/Espacio.
// - Con "reducir movimiento" del sistema no hay animaciones.
import { t as tr } from './i18n.js';

/** Filas de las listas de los paneles. */
const ROWS = '.DocumentItem-header, .TagItem, .IndexDoc, .IndexItem';
/** Controles hechos con span/div que funcionan como botón. */
const BUTTONS = [
  '.RibbonButton', '.DocumentItem-menuTrigger', '.Pane-headerToolbar > span', '.Modal-close', '.Peek-close', '.PdfPanel-close',
  '.KeyReset', '.TagPage-aliasX', '.TagPage-addAlias', '.Citas-addNote', '.Page-back', '.DocumentTools > span',
  '.DocumentBreadcrumb a', '.SettingsNav-item', '.StatusBar [data-action]', '.Popup .Menu-color', '.Popup .Menu-heading', '.Lightbox',
].join(', ');

const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

function nameOf(el) {
  return el.getAttribute('aria-label') || el.getAttribute('title') || (el.dataset && el.dataset.tip) || '';
}

/** Da rol y nombre a los botones hechos a mano dentro de `root`. */
export function labelControls(root) {
  if (!root || !root.querySelectorAll) return;
  const list = root.matches && root.matches(BUTTONS) ? [root, ...root.querySelectorAll(BUTTONS)] : root.querySelectorAll(BUTTONS);
  for (const el of list) {
    if (!el.hasAttribute('role') && el.tagName !== 'BUTTON' && !(el.tagName === 'A' && el.hasAttribute('href'))) el.setAttribute('role', 'button');
    if (!el.hasAttribute('tabindex') && el.tagName !== 'BUTTON') el.tabIndex = 0;
    if (!el.hasAttribute('aria-label')) {
      const text = (el.textContent || '').trim();
      // "×", "↺", "+" y similares no dicen nada al lector: se usa el título
      if (!text || text.length <= 2) {
        const n = nameOf(el);
        if (n) el.setAttribute('aria-label', n);
        else if (text === '×') el.setAttribute('aria-label', tr('Cerrar'));
      }
    }
  }
  // botones de verdad que son solo un ícono
  for (const b of root.querySelectorAll('button[title]:not([aria-label])')) {
    if ((b.textContent || '').trim().length <= 2) b.setAttribute('aria-label', b.getAttribute('title'));
  }
  // filas de los paneles: se recorren con flechas (una sola entra con Tab)
  for (const r of root.querySelectorAll(ROWS)) {
    if (!r.hasAttribute('tabindex')) r.tabIndex = -1;
    if (!r.hasAttribute('role')) r.setAttribute('role', r.classList.contains('DocumentItem-header') && r.dataset.id ? 'treeitem' : 'option');
  }
  const content = root.querySelector ? (root.classList && root.classList.contains('Pane-content') ? root : root.querySelector('.Pane-content')) : null;
  if (content) fixRoving(content);
}

/** En la lista del panel, una sola fila tiene tabindex 0 (la activa o la primera). */
function fixRoving(content) {
  const rows = [...content.querySelectorAll(ROWS)];
  if (!rows.length) { content.removeAttribute('role'); return; }
  content.setAttribute('role', rows[0].getAttribute('role') === 'treeitem' ? 'tree' : 'listbox');
  content.setAttribute('aria-label', (document.querySelector('.Pane-headerText') || {}).textContent || tr('Panel'));
  if (rows.some(r => r.tabIndex === 0 && r.isConnected)) return;
  const pick = rows.find(r => r.classList.contains('is-active') || r.classList.contains('is-current')) || rows[0];
  pick.tabIndex = 0;
}

const visible = (el) => !!(el && el.offsetParent !== null && !el.closest('.u-hidden'));

function focusRow(row) {
  if (!row) return;
  const content = row.closest('.Pane-content');
  if (content) content.querySelectorAll(ROWS).forEach(r => { r.tabIndex = r === row ? 0 : -1; });
  row.focus();
  row.scrollIntoView({ block: 'nearest' });
}

/** Zonas para F6, en orden. */
function regions(app) {
  const out = [];
  out.push({ id: 'ribbon', el: document.getElementById('ribbon') });
  const pane = document.getElementById('pane');
  if (visible(pane) && pane.offsetWidth > 20) out.push({ id: 'pane', el: pane });
  out.push({ id: 'main', el: document.getElementById('main') });
  for (const sel of ['.PdfPanel', '.Peek', '.HelpPane:not(.u-hidden)', '.Scratch.is-open', '.ScratchWindow']) {
    const el = document.querySelector(sel);
    if (el && visible(el)) out.push({ id: sel, el });
  }
  return out;
}

function focusRegion(app, r) {
  if (r.id === 'ribbon') { const b = r.el.querySelector('.RibbonButton'); b && b.focus(); return; }
  if (r.id === 'pane') {
    const c = r.el.querySelector('.Pane-content');
    labelControls(r.el);
    const row = c && (c.querySelector(`${ROWS.split(',').map(s => s.trim() + '[tabindex="0"]').join(',')}`) || c.querySelector(ROWS));
    if (row) { focusRow(row); return; }
    const any = r.el.querySelector('input, button, [tabindex="0"]');
    any && any.focus();
    return;
  }
  if (r.id === 'main') {
    if (app.page) {
      const f = app.page.querySelector('input, button, select, a[href], [tabindex="0"]');
      if (f) { f.focus(); return; }
    }
    const out = app.outline;
    if (out && app.store) {
      const last = out.lastFocusId && app.store.get(out.lastFocusId) ? out.lastFocusId : null;
      const id = last || app.store.children(out.rootId)[0] || null;
      if (id) out.edit(id, 'content', 'end');
    }
    return;
  }
  const f = r.el.querySelector('input, textarea, button, select, a[href], [tabindex="0"], [tabindex="-1"]');
  if (f) f.focus(); else { r.el.tabIndex = -1; r.el.focus(); }
}

export function cycleRegion(app, back = false) {
  const list = regions(app);
  const a = document.activeElement;
  let cur = list.findIndex(r => r.el && a && r.el.contains(a));
  if (cur < 0) cur = list.findIndex(r => r.id === 'main');
  const next = list[(cur + (back ? -1 : 1) + list.length) % list.length];
  focusRegion(app, next);
}

function onPaneKey(app, e, row) {
  const content = row.closest('.Pane-content');
  const rows = [...content.querySelectorAll(ROWS)].filter(visible);
  const i = rows.indexOf(row);
  const k = e.key;
  const folder = row.dataset.id && row.querySelector('.DocumentItem-arrow svg');
  const collapsed = folder && row.querySelector('.DocumentItem-arrow').classList.contains('is-collapsed');
  const keep = (sel) => setTimeout(() => { const r = sel && content.querySelector(sel); if (r) focusRow(r); }, 30);
  const sel = row.dataset.id ? `[data-id="${CSS.escape(row.dataset.id)}"]` : row.dataset.tag ? `[data-tag="${CSS.escape(row.dataset.tag)}"]` : null;
  if (k === 'ArrowDown') focusRow(rows[Math.min(rows.length - 1, i + 1)]);
  else if (k === 'ArrowUp') focusRow(rows[Math.max(0, i - 1)]);
  else if (k === 'Home') focusRow(rows[0]);
  else if (k === 'End') focusRow(rows[rows.length - 1]);
  else if (k === 'ArrowRight' && folder && collapsed) { row.click(); keep(sel); }
  else if (k === 'ArrowLeft' && folder && !collapsed) { row.click(); keep(sel); }
  else if (k === 'Enter' || k === ' ') {
    row.click();
    if (folder) keep(sel);
    // abrir un documento: el foco pasa al documento (si nadie lo tomó)
    else setTimeout(() => {
      const a = document.activeElement;
      if (!a || a === document.body || !a.isConnected || (row.dataset.id && a === row)) focusRegion(app, { id: 'main' });
    }, 120);
  }
  else if (k === 'F2' && row.dataset.id) row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  else if ((k === 'F10' && e.shiftKey) || k === 'ContextMenu') {
    const r = row.getBoundingClientRect();
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 24, clientY: r.bottom }));
  } else return false;
  return true;
}

export function installA11y(app) {
  document.documentElement.lang = (localStorage.getItem('treedots-lang') || document.documentElement.lang || 'es').slice(0, 2);
  // nombres y roles de las zonas fijas
  const set = (sel, attrs) => { const el = document.querySelector(sel); if (el) for (const k in attrs) el.setAttribute(k, attrs[k]); };
  set('#ribbon', { 'aria-label': tr('Barra lateral') });
  set('#pane', { 'aria-label': tr('Panel') });
  set('#main', { 'aria-label': tr('Documento') });
  set('#status', { 'aria-label': tr('Barra de estado') });
  set('.DocumentSearchBar-input', { 'aria-label': tr('Buscar en el documento') });
  set('#layer', { 'aria-live': 'polite' });
  labelControls(document.body);

  // lo que se agrega después (paneles, menús, ventanas). Lo de adentro del documento se arma ya etiquetado.
  const mo = new MutationObserver((recs) => {
    const seen = new Set();
    for (const r of recs) {
      const tgt = r.target;
      if (tgt.closest && tgt.closest('.Document')) continue;
      for (const n of r.addedNodes) if (n.nodeType === 1 && !seen.has(n)) { seen.add(n); labelControls(n); }
      if (tgt.classList && tgt.classList.contains('Pane-content')) fixRoving(tgt);
    }
  });
  mo.observe(document.body, { childList: true, subtree: true });

  // "reducir movimiento": también las animaciones hechas con element.animate
  const origAnimate = Element.prototype.animate;
  Element.prototype.animate = function (k, o) {
    if (reduce.matches) o = typeof o === 'number' ? 1 : { ...(o || {}), duration: 1 };
    return origAnimate.call(this, k, o);
  };

  document.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    if (e.key === 'F6' && !e.ctrlKey && !e.altKey) {
      if (document.querySelector('.Modal-backdrop')) return;
      e.preventDefault(); e.stopPropagation();
      if (app.outline && app.outline.editing) app.outline.lastFocusId = app.outline.editing.id;
      cycleRegion(app, e.shiftKey);
      return;
    }
    if (!a || a === document.body) return;
    // menú del ítem con el teclado (Shift+F10 o la tecla de menú)
    const out = app.outline;
    if (((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') && out && out.editing && a === out.editing.el) {
      e.preventDefault(); e.stopPropagation();
      const self = out.selfOf(out.editing.id);
      const r = (self && self.querySelector('.Node-bullet') || a).getBoundingClientRect();
      out.openNodeMenu(out.editing.id, r);
      return;
    }
    // filas de los paneles
    const row = a.matches && a.matches(ROWS) && a.closest('#pane') ? a : null;
    if (row && !e.ctrlKey && !e.altKey && !e.metaKey && onPaneKey(app, e, row)) { e.preventDefault(); e.stopPropagation(); return; }
    // índice de Configuración
    if (a.classList && a.classList.contains('SettingsNav-item') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const items = [...a.parentElement.querySelectorAll('.SettingsNav-item')];
      const n = items[items.indexOf(a) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (n) { n.focus(); n.click(); }
      e.preventDefault(); e.stopPropagation();
      return;
    }
    // botones hechos con span/div
    if ((e.key === 'Enter' || e.key === ' ') && a.getAttribute('role') === 'button' && a.tagName !== 'BUTTON' && !a.isContentEditable) {
      e.preventDefault(); e.stopPropagation();
      a.click();
    }
  }, true);
}
