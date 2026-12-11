// Atajos configurables: las acciones generales de la app se pueden cambiar en Configuración → Atajos.
// Los del editor (negrita, indentar, mover ítems…) quedan fijos: si elegís uno de esos, avisa.
import { h, toast } from './ui.js';
import { t as tr } from './i18n.js';
import { copyMirror, pasteMirror, currentItem } from './mirror.js';
import { makeGroup, ungroup } from './protect.js';

/** Acciones con atajo cambiable. run(app) devuelve false si no aplica (el evento sigue su curso). */
export const ACTIONS = [
  { id: 'palette', label: tr('Comandos'), def: 'Ctrl+Shift+P', run: (a) => a.cmd.palette() },
  { id: 'files', label: tr('Panel de archivos'), def: 'Ctrl+Shift+F', run: (a) => a.togglePane('files') },
  { id: 'bookmarks', label: tr('Panel de marcadores'), def: 'Ctrl+Shift+B', run: (a) => a.togglePane('bookmarks') },
  { id: 'index', label: tr('Índice del documento'), def: 'Ctrl+Shift+I', run: (a) => a.togglePane('index') },
  { id: 'tasks', label: tr('Panel de tareas'), def: 'Ctrl+Shift+K', run: (a) => a.togglePane('tasks') },
  { id: 'journal', label: tr('Diario: hoy'), def: 'Ctrl+Shift+J', run: (a) => a.cmd.journal() },
  { id: 'chrono', label: tr('Cronología'), def: 'Ctrl+Shift+T', run: (a) => a.openChronology() },
  { id: 'scratch', label: tr('Anotador del documento'), def: 'Ctrl+Shift+N', run: (a) => a.scratch.toggle() },
  { id: 'focus', label: tr('Modo foco'), def: 'F11', run: (a) => a.cmd.focus() },
  { id: 'theme', label: tr('Tema claro/oscuro'), def: 'Ctrl+Shift+D', run: (a) => a.toggleTheme() },
  { id: 'searchAll', label: tr('Buscar en todos los documentos'), def: 'Ctrl+Shift+O', run: (a) => a.itemFinder('') },
  { id: 'openDoc', label: tr('Abrir documento'), def: 'Ctrl+O', run: (a) => a.fileFinder() },
  { id: 'findDoc', label: tr('Buscar en el documento'), def: 'Ctrl+F', run: (a) => { if (!a.store) return false; a.outline.openSearch(); } },
  { id: 'help', label: tr('Mostrar ayuda'), def: 'Ctrl+/', run: (a) => a.toggleHelp() },
  { id: 'settings', label: tr('Configuración'), def: 'Ctrl+,', run: (a) => a.openSettings() },
  { id: 'databases', label: tr('Bases de datos'), def: 'Ctrl+Alt+O', run: (a) => a.openDatabases() },
  { id: 'mirrorCopy', label: tr('Copiar ítem como espejo'), def: 'Ctrl+Alt+C', run: (a) => copyMirror(a, currentItem(a)) },
  { id: 'group', label: tr('Agrupar los ítems seleccionados'), def: 'Ctrl+G', run: (a) => { if (!a.store) return false; const o = a.outline; makeGroup(o, o.selection.length ? o.selection.slice() : (o.editing ? [o.editing.id] : [])); } },
  { id: 'ungroup', label: tr('Desagrupar'), def: 'Ctrl+Shift+G', run: (a) => { const id = currentItem(a); if (!id) return false; ungroup(a.outline, id); } },
  { id: 'mirrorPaste', label: tr('Pegar espejo aquí'), def: 'Ctrl+Alt+V', run: (a) => (currentItem(a) || a.store ? pasteMirror(a, currentItem(a)) : false) },
];

/** Atajos fijos (editor y sistema): no se pueden usar para otra cosa. */
const FIXED = {
  'Ctrl+B': tr('Negrita'), 'Ctrl+I': tr('Itálica'), 'Ctrl+U': tr('Resaltado'), 'Ctrl+`': tr('Código'), 'Ctrl+K': tr('Enlace'), 'Ctrl+D': tr('Fecha'),
  'Ctrl+Z': tr('Deshacer'), 'Ctrl+Y': tr('Rehacer'), 'Ctrl+Shift+Z': tr('Rehacer'), 'Ctrl+S': tr('Guardar versión del ítem'),
  'Ctrl+C': tr('Copiar'), 'Ctrl+V': tr('Pegar'), 'Ctrl+X': tr('Cortar'), 'Ctrl+A': tr('Seleccionar todo'),
  'Ctrl+Enter': tr('Completar ítem'), 'Ctrl+.': tr('Expandir/colapsar'), 'Ctrl+Shift+.': tr('Colapsar todo'),
  'Ctrl+]': tr('Zoom'), 'Ctrl+[': tr('Salir del zoom'), 'Ctrl+Shift+M': tr('Mover ítem a…'), 'Ctrl+Shift+C': tr('Checkbox'),
  'Ctrl+Shift+X': tr('Lista numerada'), 'Ctrl+Shift+H': tr('Cambiar título'), 'Ctrl+Shift+L': tr('Color'),
  'Ctrl+ArrowUp': tr('Subir ítem'), 'Ctrl+ArrowDown': tr('Bajar ítem'), 'Ctrl+Shift+Backspace': tr('Eliminar ítem'),
  'Ctrl+0': tr('Zoom normal'), 'Ctrl+=': tr('Acercar'), 'Ctrl+-': tr('Alejar'), 'Ctrl+Alt+Space': tr('Captura rápida (global)'),
  'Tab': tr('Indentar'), 'Shift+Tab': tr('Desindentar'), 'Enter': tr('Nuevo ítem'), 'Shift+Enter': tr('Nota del ítem'), 'Escape': tr('Salir'),
};

const CODE_KEYS = { Slash: '/', Comma: ',', Period: '.', BracketLeft: '[', BracketRight: ']', Backquote: '`', Minus: '-', Equal: '=',
  Semicolon: ';', Quote: "'", Backslash: '\\', Space: 'Space', Enter: 'Enter', Tab: 'Tab', Escape: 'Escape', Backspace: 'Backspace', Delete: 'Delete',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown' };

/** "Ctrl+Shift+F" a partir del evento (Cmd cuenta como Ctrl; la tecla según su lugar en el teclado). */
export function comboOf(e) {
  let k = null;
  const c = e.code || '';
  if (/^Key[A-Z]$/.test(c)) k = c.slice(3);
  else if (/^Digit\d$/.test(c)) k = c.slice(5);
  else if (/^Numpad\d$/.test(c)) k = c.slice(6);
  else if (/^F\d{1,2}$/.test(c)) k = c;
  else if (CODE_KEYS[c]) k = CODE_KEYS[c];
  else if (e.key && e.key.length === 1) k = e.key.toUpperCase();
  if (!k || ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+');
}

export function keyFor(app, id) {
  const custom = (app.settings.shortcuts || {})[id];
  const a = ACTIONS.find(x => x.id === id);
  return custom || (a ? a.def : '');
}

/** El atajo que hay que mostrar para uno que en el código figura con su valor por defecto. */
export function shownKey(app, def) {
  const a = ACTIONS.find(x => x.def === def);
  return a ? keyFor(app, a.id) : def;
}

/** Si el evento es el atajo de una acción, la ejecuta. Devuelve true si la usó. */
export function runShortcut(app, e) {
  const combo = comboOf(e);
  if (!combo) return false;
  // signos según el carácter (en teclados como el español "/" es Shift+7): Ctrl+/ igual funciona
  const bySign = e.key && e.key.length === 1 && !/[\p{L}\p{N}\s]/u.test(e.key)
    ? [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.key].filter(Boolean).join('+') : null;
  const a = ACTIONS.find(x => keyFor(app, x.id) === combo) || (bySign && ACTIONS.find(x => keyFor(app, x.id) === bySign));
  if (!a) return false;
  if (a.run(app) === false) return false;
  e.preventDefault();
  return true;
}

/** Qué usa ya esa combinación (otra acción o un atajo fijo), o null. */
export function conflictOf(app, id, combo) {
  if (FIXED[combo]) return FIXED[combo];
  const other = ACTIONS.find(x => x.id !== id && keyFor(app, x.id) === combo);
  return other ? other.label : null;
}

export function setShortcut(app, id, combo) {
  const all = { ...(app.settings.shortcuts || {}) };
  const a = ACTIONS.find(x => x.id === id);
  if (!combo || (a && combo === a.def)) delete all[id]; else all[id] = combo;
  app.setSetting('shortcuts', all);
}

const nice = (k, mac) => mac ? k.replace(/Ctrl/g, '⌘') : k;

/** Filas de Configuración → Atajos. */
export function shortcutRows(app, row, isMac) {
  const rows = ACTIONS.map((a) => {
    const btn = h('button', { class: 'Btn KeyBtn', 'data-id': a.id, text: nice(keyFor(app, a.id), isMac) });
    btn.addEventListener('click', () => capture(app, a, btn, isMac));
    const reset = h('span', { class: 'KeyReset' + (keyFor(app, a.id) === a.def ? ' u-hidden' : ''), text: '↺', title: tr('Volver a {0}', a.def),
      onclick: () => { setShortcut(app, a.id, null); btn.textContent = nice(a.def, isMac); reset.classList.add('u-hidden'); } });
    btn.reset = reset;
    return row(a.label, h('span', { class: 'KeyCell' }, btn, reset));
  });
  return rows;
}

function capture(app, a, btn, isMac) {
  const prev = btn.textContent;
  btn.textContent = tr('Apretá la combinación… (Esc cancela)');
  btn.classList.add('is-capturing');
  const done = () => { document.removeEventListener('keydown', onKey, true); btn.classList.remove('is-capturing'); };
  const onKey = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { btn.textContent = prev; done(); return; }
    const combo = comboOf(e);
    if (!combo) return; // solo modificadores: esperar la tecla
    if (!/^(Ctrl|Alt|F\d)/.test(combo) && !/^Shift\+F\d/.test(combo)) { toast(tr('Usá Ctrl o Alt junto con otra tecla (o una tecla F).')); return; }
    const c = conflictOf(app, a.id, combo);
    if (c) { toast(tr('{0} ya se usa para "{1}".', nice(combo, isMac), c), 3000); return; }
    setShortcut(app, a.id, combo);
    btn.textContent = nice(combo, isMac);
    btn.reset && btn.reset.classList.toggle('u-hidden', combo === a.def);
    done();
  };
  document.addEventListener('keydown', onKey, true);
}
