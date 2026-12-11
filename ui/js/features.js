// treedots — paleta de comandos, copias automáticas, historial, modo foco, plantillas,
// diario, captura rápida y exportación a HTML/PDF.

import { api, isTauri } from './api.js';
import { icons } from './icons.js';
import { DocStore, uid } from './store.js';
import { render, plain, mdHeading, esc } from './markup.js';
import { MONTHS, toToken } from './dates.js';
import { drawMermaidNow } from './mermaid.js';
import { drawAnnotationsNow } from './annoverlay.js';
import { h, modal, toast, confirmDialog } from './ui.js';
import { t as tr, lang, locale } from './i18n.js';
import { shownKey } from './keys.js';
import { copyMirror, pasteMirror, canPasteMirror, showMirrorPlaces, unlinkMirror } from './mirror.js';
import { setBookDate } from './chrono.js';
import { ex, newKey, seal, askPassword } from './protect.js';

const isMac = navigator.platform.includes('Mac');
const sc = (k) => isMac ? k.replace(/Ctrl/g, '⌘') : k;

// ---------------- Utilidades ----------------

/** Devuelve (o crea) un documento por título. */
async function docByTitle(app, title) {
  let d = app.docs.find(x => x.kind === 'doc' && x.title === title);
  if (!d) {
    const sibs = app.childrenDocs(null);
    d = { id: uid(), parent_id: null, kind: 'doc', title, position: Math.max(0, ...sibs.map(x => x.position)) + 1, collapsed: false, created: Date.now(), modified: Date.now() };
    await api.saveDoc(d);
    await app.reloadDocs();
    app.renderPane();
    d = app.docs.find(x => x.id === d.id) || d;
  }
  return d;
}

/** Store de un documento (el abierto, uno ya cargado o lo carga). */
export async function storeOf(app, docId) {
  let s = app.stores.get(docId);
  if (!s) {
    const d = app.docs.find(x => x.id === docId);
    if (!d) return null;
    s = new DocStore(d, await api.loadDoc(docId));
    s.onSaveState = (st, err) => app.setSaveState(st, err);
    app.stores.set(docId, s);
  }
  return s;
}

// ---------------- 1. Paleta de comandos ----------------

function commands(app) {
  const out = app.outline;
  const ed = out && out.editing;
  const cur = ed && ed.id !== out.rootId && app.store && ed.id !== app.store.id ? ed.id
    : (out && out.selection && out.selection.length === 1 ? out.selection[0] : null);
  const has = !!app.store;
  const list = [
    { label: tr('Nuevo documento'), run: () => app.newDoc('doc') },
    { label: tr('Abrir documento…'), key: 'Ctrl+O', run: () => app.fileFinder() },
    { label: tr('Buscar en todos los documentos…'), key: 'Ctrl+Shift+O', run: () => app.itemFinder('') },
    { label: tr('Buscar en este documento'), key: 'Ctrl+F', when: has, run: () => out.openSearch() },
    { label: tr('Diario: ir a hoy'), key: 'Ctrl+Shift+J', run: () => openJournal(app) },
    { label: tr('Cronología'), key: 'Ctrl+Shift+T', run: () => app.openChronology() },
    { label: tr('Captura rápida'), key: 'Ctrl+Alt+Espacio', run: () => quickCapture(app) },
    { label: tr('Guía de bienvenida'), run: () => openWelcome(app) },
    { label: tr('Modo foco'), key: 'F11', run: () => toggleFocus(app) },
    { label: tr('Cambiar tema claro/oscuro'), key: 'Ctrl+Shift+D', run: () => app.toggleTheme() },
    { label: tr('Panel de archivos'), key: 'Ctrl+Shift+F', run: () => app.togglePane('files') },
    { label: tr('Panel de marcadores'), key: 'Ctrl+Shift+B', run: () => app.togglePane('bookmarks') },
    { label: tr('Panel de tags'), run: () => app.togglePane('tags') },
    { label: tr('Bases de datos…'), run: () => app.openDatabases() },
    { label: tr('Índice del documento'), key: 'Ctrl+Shift+I', run: () => app.togglePane('index') },
    { label: tr('Atajos y formato'), key: 'Ctrl+/', run: () => app.toggleHelp() },
    { label: tr('Configuración'), key: 'Ctrl+,', run: () => app.openSettings() },
    { label: tr('Colapsar todo'), when: has, run: () => out.setCollapsedDeep(out.rootId, true) },
    { label: tr('Expandir todo'), when: has, run: () => out.setCollapsedDeep(out.rootId, false) },
    { label: tr('Salir del zoom'), key: 'Ctrl+[', when: has && out.rootId !== app.store.id, run: () => out.zoomOut() },
    { label: tr('Historial del ítem…'), when: !!cur, run: () => showHistory(app, cur) },
    { label: tr('Guardar versión del ítem ahora'), key: 'Ctrl+S', when: !!cur, run: () => app.store.flush().then(() => app.outline.saveVersionNow()).then(ok => toast(ok ? tr('Versión agregada al historial del ítem') : tr('No hay ítem para guardar'))) },
    { label: tr('Guardar ítem como plantilla'), when: !!cur && !isTemplate(app, cur), run: () => toggleTemplate(app, cur) },
    { label: tr('Quitar ítem de plantillas'), when: !!cur && isTemplate(app, cur), run: () => removeTemplate(app, cur) },
    { label: tr('Panel de plantillas'), run: () => app.togglePane('templates') },
    ...(app.settings.templates || []).map(t => ({ label: tr("Usar plantilla: {0}", t.name), when: has, run: () => useTemplate(app, t) })),
    ...(app.settings.templates || []).map(t => ({ label: tr("Quitar plantilla: {0}", t.name), run: () => removeTemplate(app, t.node) })),
    { label: tr('Agregar ítem a marcadores'), when: !!cur && !app.isBookmarked(cur), run: () => app.addBookmark(app.store.id, cur) },
    { label: tr('Quitar ítem de marcadores'), when: !!cur && app.isBookmarked(cur), run: () => app.removeBookmark(cur) },
    { label: tr('Pasar ítem a documento nuevo'), when: !!cur, run: () => app.itemToNewDoc(cur) },
    { label: tr('Mover ítem a…'), key: 'Ctrl+Shift+M', when: !!cur, run: () => app.moveTo([cur]) },
    { label: tr('Duplicar ítem'), when: !!cur, run: () => out.duplicate([cur]) },
    { label: tr('Copiar enlace al ítem'), when: !!cur, run: () => out.copyLink(cur) },
    { label: tr('Ver referencias del ítem'), when: !!cur, run: () => app.showReferences(app.store.id, cur) },
    { label: tr('Fecha en la cronología…'), when: !!cur, run: () => setBookDate(out, cur) },
    { label: tr('Copiar ítem como espejo'), key: 'Ctrl+Alt+C', when: !!cur, run: () => copyMirror(app, cur) },
    { label: tr('Pegar espejo aquí'), key: 'Ctrl+Alt+V', when: has && canPasteMirror(app), run: () => pasteMirror(app, cur) },
    { label: tr('Otros lugares del espejo…'), when: !!cur && !!(app.store.get(cur) || {}).mirror, run: () => { const el = out.selfOf(cur); showMirrorPlaces(app, cur, el ? el.getBoundingClientRect() : { left: 300, right: 300, top: 120, bottom: 120 }); } },
    { label: tr('Desvincular espejo'), when: !!cur && !!(app.store.get(cur) || {}).mirror, run: () => unlinkMirror(app, cur) },
    { label: tr('Configurar atajos de teclado'), run: () => app.openSettings().then(() => { const a = document.querySelector('.SettingsNav-item[data-sec="shortcuts"]'); a && a.click(); }) },
    { label: tr('Exportar documento a HTML'), when: has, run: () => exportHtml(app) },
    { label: tr('Exportar a HTML con contraseña…'), when: has, run: () => exportHtml(app, null, { password: true }) },
    { label: tr('Mostrar u ocultar todos los spoilers'), when: has, run: () => app.outline.toggleSpoilersShown() },
    { label: tr('Imprimir o guardar como PDF'), when: has, run: () => printPdf(app) },
    { label: tr('Exportar (Markdown, texto, OPML)…'), when: has, run: () => app.exportDialog(app.store.doc, out.rootId) },
    { label: tr('Abrir o cerrar el anotador del documento'), when: has, run: () => app.scratch.toggle() },
    { label: tr('Buscar actualizaciones'), run: () => checkForUpdates(app, true) },
    { label: tr('Hacer una copia de seguridad ahora'), run: () => runBackup(app, true) },
    { label: tr('Abrir carpeta de copias de seguridad'), when: isTauri, run: () => openBackupFolder(app) },
  ];
  return list.filter(c => c.when !== false);
}

/** Coincidencia difusa simple: todas las letras de la búsqueda en orden. Devuelve un puntaje o -1. */
function fuzzy(text, q) {
  const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  q = q.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!q) return 0;
  const i = t.indexOf(q);
  if (i >= 0) return 100 - i;
  let pos = 0, score = 0;
  for (const ch of q) {
    const j = t.indexOf(ch, pos);
    if (j < 0) return -1;
    score -= j - pos;
    pos = j + 1;
  }
  return score;
}

export async function openPalette(app) {
  if (document.querySelector('.Palette')) return;
  const all = commands(app);
  // cambiar de base desde acá: "Base: Campañas de rol"
  const dbs = await api.listDatabases().catch(() => []);
  if (document.querySelector('.Palette')) return;
  for (const d of dbs) {
    if (d.current || !d.exists) continue;
    const name = d.name || d.path.split(/[\\/]/).pop().replace(/\.db$/i, '');
    all.push({ label: tr('Base: {0}', name), run: () => app.switchDb(() => api.switchDatabase(d.path)) });
  }
  const input = h('input', { class: 'Finder-input', placeholder: tr('Escribí un comando…') });
  const list = h('div', { class: 'Palette-list' });
  let items = [], idx = 0;
  const draw = () => {
    const q = input.value.trim();
    items = all.map(c => ({ c, s: fuzzy(c.label, q) })).filter(x => x.s >= (q ? -50 : 0)).sort((a, b) => b.s - a.s).map(x => x.c);
    idx = Math.min(idx, Math.max(0, items.length - 1));
    list.innerHTML = '';
    if (!items.length) list.append(h('div', { class: 'Autocomplete-empty', text: tr('Ningún comando coincide') }));
    items.forEach((c, i) => {
      const row = h('div', { class: 'Finder-item' + (i === idx ? ' is-active' : '') }, h('span', { class: 'hit', text: c.label }), c.key ? h('kbd', { text: sc(shownKey(app, c.key)) }) : null);
      row.addEventListener('mousedown', (e) => { e.preventDefault(); run(i); });
      list.append(row);
    });
    const act = list.querySelector('.is-active'); act && act.scrollIntoView({ block: 'nearest' });
  };
  const run = (i) => { const c = items[i]; if (!c) return; m.close(); setTimeout(() => c.run(), 0); };
  const m = modal({ title: tr('Comandos'), body: h('div', { class: 'Palette' }, input, list), width: 520 });
  input.addEventListener('input', () => { idx = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    if (e.key === 'Enter') { e.preventDefault(); run(idx); }
  });
  draw();
  setTimeout(() => input.focus(), 0);
}

// ---------------- 2. Copias de seguridad automáticas ----------------

const DAY = 24 * 3600 * 1000;

export async function runBackup(app, manual = false) {
  const s = app.settings;
  try {
    if (app.store) await app.store.flush();
    const path = await api.autoBackup(s.backupDir || '', Number(s.backupKeep) || 10);
    app.setSetting('lastBackup', Date.now());
    if (manual) toast(tr('Copia guardada: ') + path, 3500);
    return path;
  } catch (e) {
    if (manual) toast(tr('No se pudo hacer la copia: ') + e, 4000);
    else console.warn(tr('copia automática'), e);
    return null;
  }
}

/** Al iniciar y cada hora: si pasó un día desde la última copia, hace otra. */
export function startAutoBackup(app) {
  const check = () => {
    if (app.settings.autoBackup === false) return;
    if (Date.now() - (Number(app.settings.lastBackup) || 0) >= DAY) runBackup(app);
  };
  setTimeout(check, 5000);
  setInterval(check, 3600 * 1000);
}

export async function backupFolder(app) {
  if (app.settings.backupDir) return app.settings.backupDir;
  const info = await api.getInfo().catch(() => ({ data_dir: '' }));
  return info.data_dir ? info.data_dir.replace(/[\\/]$/, '') + (info.data_dir.includes('\\') ? '\\' : '/') + 'copias' : '';
}

async function openBackupFolder(app) {
  const dir = await backupFolder(app);
  if (dir) api.openFolder(dir).catch(e => toast(tr('No se pudo abrir: ') + e));
}

/** Filas para la sección "Copias de seguridad" de la configuración. */
export function backupSettingsRows(app, row) {
  const s = app.settings;
  const onOff = h('select', {}, [['1', tr('Activadas (una por día)')], ['0', tr('Desactivadas')]].map(([v, l]) => h('option', { value: v, text: l, selected: ((s.autoBackup !== false) ? '1' : '0') === v ? 'selected' : null })));
  onOff.addEventListener('change', () => app.setSetting('autoBackup', onOff.value === '1'));
  const keep = h('select', {}, ['5', '10', '30', '90'].map(v => h('option', { value: v, text: tr("Últimas {0}", v), selected: String(s.backupKeep || 10) === v ? 'selected' : null })));
  keep.addEventListener('change', () => app.setSetting('backupKeep', Number(keep.value)));
  const dirLabel = h('small', { text: '…' });
  backupFolder(app).then(d => { dirLabel.textContent = d || tr('(carpeta de datos)'); });
  const pick = h('button', { class: 'Btn', text: tr('Elegir…'), onclick: async () => {
    const d = await api.pickFolder().catch(() => null);
    if (d) { app.setSetting('backupDir', d); dirLabel.textContent = d; }
  } });
  const now = h('button', { class: 'Btn', text: tr('Copiar ahora'), onclick: () => runBackup(app, true) });
  const last = s.lastBackup ? new Date(Number(s.lastBackup)).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) : tr('nunca');
  return [
    row(tr('Copias automáticas'), onOff, tr("Última: {0}", last)),
    row(h('span', {}, tr('Carpeta'), h('br'), dirLabel), h('span', { style: { display: 'flex', gap: '6px' } }, pick, isTauri ? h('button', { class: 'Btn', text: tr('Abrir'), onclick: () => openBackupFolder(app) }) : null)),
    row(tr('Cuántas conservar'), keep),
    row(tr('Copia manual'), now),
  ];
}

// ---------------- 3. Historial por ítem ----------------

export async function showHistory(app, nodeId) {
  const s = app.store;
  if (!s || !s.get(nodeId)) return;
  if (app.outline.editing && app.outline.editing.id === nodeId) app.outline.exitEdit();
  await s.flush();
  const versions = await api.nodeHistory(nodeId).catch(() => []);
  const ctx = app.outline.imageCtx();
  const body = h('div', { class: 'History' });
  const cur = s.get(nodeId);
  body.append(h('div', { class: 'History-item is-current' },
    h('div', { class: 'History-head' }, h('span', { class: 'History-date', text: tr('Versión actual') })),
    h('div', { class: 'History-content', html: render(mdHeading(cur.content)[1], ctx) || '<i>' + tr('(vacío)') + '</i>' }),
    cur.note ? h('div', { class: 'History-note', html: render(cur.note, ctx) }) : null));
  body.append(h('div', { class: 'History-hint', text: versions.length
    ? tr('Versiones anteriores: se guarda una cada vez que terminás de editar el ítem, y con Ctrl+S guardás la actual cuando quieras.')
    : tr('Todavía no hay versiones anteriores. Se guarda una cada vez que terminás de editar el ítem (al salir de él o pasar a otro). Con Ctrl+S guardás la versión actual cuando quieras.') }));
  let m;
  for (const v of versions) {
    const when = new Date(v.ts).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
    const restore = h('button', { class: 'Btn', text: tr('Restaurar'), onclick: () => {
      // la versión actual también queda en el historial, para poder volver
      api.addVersion(nodeId, s.id, cur.content, cur.note).catch(() => {});
      app.outline.op(() => s.update(nodeId, { content: v.content, note: v.note }));
      m.close();
      toast(tr('Versión restaurada (Ctrl+Z para deshacer)'));
    } });
    body.append(h('div', { class: 'History-item' + (v.manual ? ' is-manual' : '') },
      h('div', { class: 'History-head' }, h('span', { class: 'History-date' }, when, v.manual ? h('span', { class: 'History-tag', text: tr('Guardado a mano') }) : null), restore),
      h('div', { class: 'History-content', html: render(mdHeading(v.content)[1], ctx) || '<i>' + tr('(vacío)') + '</i>' }),
      v.note ? h('div', { class: 'History-note', html: render(v.note, ctx) }) : null));
  }
  m = modal({ title: tr('Historial del ítem'), body, width: 560 });
}

// ---------------- 4. Modo foco ----------------

export function toggleFocus(app, on = !document.body.classList.contains('is-focus')) {
  document.body.classList.toggle('is-focus', on);
  if (on) toast(tr('Modo foco: F11 o Esc para salir'), 1800);
  app.outline && app.outline.scheduleThread();
}

// ---------------- 5. Plantillas ----------------

export function isTemplate(app, nodeId) {
  return (app.settings.templates || []).some(t => t.node === nodeId);
}

function templatesChanged(app, nodeId) {
  if (app.outline && app.store && app.store.get(nodeId)) app.outline.rerenderNode(nodeId);
  if (app.settings.paneOpen && app.settings.pane === 'templates') app.renderPane();
}

export function toggleTemplate(app, nodeId) {
  const s = app.store;
  const list = (app.settings.templates || []).slice();
  const i = list.findIndex(t => t.node === nodeId);
  if (i >= 0) { removeTemplate(app, nodeId); return; }
  const name = plain(mdHeading(s.get(nodeId).content)[1]).trim().slice(0, 60) || tr('Plantilla');
  list.push({ doc: s.id, node: nodeId, name });
  app.setSetting('templates', list);
  templatesChanged(app, nodeId);
  toast(tr("Plantilla \"{0}\": escribí /{1} en un ítem vacío para usarla", name, name.split(/\s+/)[0].toLowerCase()), 4000);
}

/** Quita una plantilla de la lista (el ítem original queda como estaba). */
export function removeTemplate(app, nodeId) {
  const t = (app.settings.templates || []).find(x => x.node === nodeId);
  app.setSetting('templates', (app.settings.templates || []).filter(x => x.node !== nodeId));
  templatesChanged(app, nodeId);
  toast((t ? tr('Plantilla "{0}" quitada (el ítem original no se borra)', t.name) : tr('Plantilla quitada (el ítem original no se borra)')));
}

/** Inserta una plantilla en el documento abierto: en el ítem vacío que se edita o debajo del ítem actual. */
export async function useTemplate(app, t) {
  const out = app.outline, s = app.store;
  if (!s) { toast(tr('Abrí un documento para usar la plantilla')); return; }
  const ed = out.editing;
  const cur = ed && ed.id !== out.rootId && s.get(ed.id) ? ed.id : (out.selection && out.selection.length === 1 ? out.selection[0] : null);
  let target = null;
  if (cur && !s.get(cur).content.trim() && !s.get(cur).note && !s.children(cur).length) target = cur;
  else out.op(() => {
    const parent = cur ? s.parentOf(cur) : out.rootId;
    const at = cur ? s.indexOf(cur) + 1 : s.children(out.rootId).length;
    target = s.create(parent, at, {}).id;
  });
  await insertTemplate(app, t, target);
}

export function templateItems(app, q) {
  q = (q || '').toLowerCase();
  return (app.settings.templates || [])
    .filter(t => !q || t.name.toLowerCase().includes(q))
    .slice(0, 12)
    .map(t => ({ label: t.name, sub: 'plantilla', template: t }));
}

/** Filas de Configuración: lista de plantillas con botón para quitarlas. */
export function templateSettingsRows(app, row) {
  const list = app.settings.templates || [];
  if (!list.length) return [row(tr('Sin plantillas'), h('span'), tr('Para crear una: menú del punto de un ítem → Guardar como plantilla'))];
  return list.map(t => {
    const b = h('button', { class: 'Btn', text: tr('Quitar') });
    const r = row(t.name, b, tr('Se usa escribiendo /') + t.name.split(/\s+/)[0].toLowerCase() + tr(' en un ítem vacío'));
    b.addEventListener('click', () => { removeTemplate(app, t.node); r.remove(); });
    return r;
  });
}

/** Reemplaza el ítem `targetId` (que tiene el "/nombre") por los hijos de la plantilla. */
export async function insertTemplate(app, t, targetId) {
  const out = app.outline;
  const s = app.store;
  const src = await storeOf(app, t.doc);
  const n = src && src.get(t.node);
  if (!n) {
    toast(tr('La plantilla ya no existe'));
    app.setSetting('templates', (app.settings.templates || []).filter(x => x.node !== t.node));
    return;
  }
  const kids = src.children(t.node);
  const trees = kids.length ? kids.map(k => src.cloneTree(k)) : [{ content: n.content, note: n.note, children: [] }];
  const fix = (t) => { if (!t.checkbox && /^\[ ?\] /.test(t.content || '')) Object.assign(t, withCheckbox(t.content)); (t.children || []).forEach(fix); };
  trees.forEach(fix);
  let first = null;
  out.op(() => {
    const parent = s.parentOf(targetId);
    const at = s.indexOf(targetId);
    s.remove(targetId);
    trees.forEach((tr, i) => { const c = s.insertTree(parent, at + i, tr); if (!first) first = c; });
  });
  if (first) out.edit(first.id, 'content', 'end');
}

// ---------------- 6. Diario ----------------

const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);

export async function openJournal(app, date = new Date()) {
  const d = await docByTitle(app, tr('Diario'));
  const s = await storeOf(app, d.id);
  const find = (pid, test) => s.children(pid).find(id => test(s.get(id).content));
  const y = String(date.getFullYear());
  const month = cap(MONTHS[date.getMonth()]);
  const token = `!(${toToken(date)})`;
  let yearId = find(s.id, c => c.trim() === y || c.trim() === '## ' + y);
  if (!yearId) yearId = s.create(s.id, s.children(s.id).length, { content: '## ' + y }).id;
  let monthId = find(yearId, c => plain(mdHeading(c)[1]).trim().toLowerCase() === month.toLowerCase());
  if (!monthId) monthId = s.create(yearId, s.children(yearId).length, { content: '### ' + month }).id;
  let dayId = find(monthId, c => c.startsWith(token));
  if (!dayId) dayId = s.create(monthId, s.children(monthId).length, { content: token }).id;
  if (!s.children(dayId).length) s.create(dayId, 0, {});
  for (const a of [yearId, monthId, dayId]) if (s.get(a).collapsed) s.update(a, { collapsed: false });
  await app.openDoc(d.id, { zoom: null });
  app.outline.zoom(dayId);
  const first = s.children(dayId)[0];
  if (first) app.outline.edit(first, 'content', 'end');
}

// ---------------- 7. Captura rápida ----------------

/** Agrega un ítem al final de "Bandeja de entrada" (props: checkbox, etc.). */
/** "[] texto" / "[ ] texto" → { content: 'texto', checkbox: true }; si no, { content }. Igual que al escribirlo en el editor. */
export function withCheckbox(text) {
  const m = /^\[ ?\] (.*)$/s.exec(text || '');
  return m ? { content: m[1], checkbox: true, checked: false } : { content: text };
}

export async function addToInbox(app, text, props = {}) {
  const d = await docByTitle(app, tr('Bandeja de entrada'));
  const s = await storeOf(app, d.id);
  const add = () => s.create(s.id, s.children(s.id).length, { ...withCheckbox(text), ...props });
  if (app.store === s) app.outline.op(add); else { add(); await s.flush(); }
}

export function quickCapture(app) {
  if (document.querySelector('.QuickCapture')) { document.querySelector('.QuickCapture textarea').focus(); return; }
  const ta = h('textarea', { class: 'QuickCapture-text', placeholder: tr('Escribí algo… (Enter guarda, Shift+Enter nueva línea, Esc cancela)'), rows: 3 });
  const save = async () => {
    const text = ta.value.replace(/\r/g, '').trim();
    if (!text) { m.close(); return; }
    const d = await docByTitle(app, tr('Bandeja de entrada'));
    const s = await storeOf(app, d.id);
    const isOpen = app.store === s;
    const add = () => text.split('\n').filter(l => l.trim()).forEach(l => s.create(s.id, s.children(s.id).length, withCheckbox(l.trim())));
    if (isOpen) app.outline.op(add); else { add(); await s.flush(); }
    m.close();
    toast(tr('Guardado en "Bandeja de entrada"'));
  };
  const m = modal({
    title: tr('Captura rápida'),
    body: h('div', { class: 'QuickCapture' }, ta, h('small', { class: 'QuickCapture-hint', text: tr('Va al final del documento "Bandeja de entrada". Desde cualquier programa: Ctrl+Alt+Espacio.') })),
    width: 520,
    buttons: [{ label: tr('Cancelar') }, { label: tr('Guardar'), primary: true, action: () => { save(); return false; } }],
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); }
  });
  setTimeout(() => ta.focus(), 0);
}

// ---------------- 8. Exportar a HTML / PDF ----------------

async function toDataUrl(url) {
  try {
    const r = await fetch(url);
    const b = await r.blob();
    return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(''); fr.readAsDataURL(b); });
  } catch { return ''; }
}

const EXPORT_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { font-family: "Source Sans 3", "Segoe UI", system-ui, sans-serif; color: #222; background: #fff; margin: 0; font-size: 16px; line-height: 1.45; }
a { color: inherit; }
.bar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; background: #fcfcfc; border-bottom: 1px solid #eee; font-size: 14px; color: #7a7a7a; }
.crumbs { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.crumbs a { text-decoration: none; color: #7a7a7a; } .crumbs a:hover { color: #222; text-decoration: underline; }
.crumbs .sep { margin: 0 6px; color: #bbb; }
.bar button { font: inherit; font-size: 13px; color: #555; background: none; border: 1px solid transparent; border-radius: 4px; padding: 2px 8px; cursor: pointer; }
.bar button:hover { background: #f0f0f0; border-color: #e3e3e3; }
.badge { font-size: 12px; color: #999; border: 1px solid #e3e3e3; border-radius: 10px; padding: 0 8px; }
.page { max-width: 820px; margin: 0 auto; padding: 28px 24px 80px; }
h1.title { font-size: 28px; line-height: 34px; font-weight: 600; margin: 0 0 4px; }
.title-note { color: #4e4e4e; font-size: 15px; margin-bottom: 14px; white-space: pre-wrap; }
ul { list-style: none; margin: 0; padding: 0; }
li ul { margin-left: 10px; padding-left: 20px; border-left: 1px solid #eee; }
li { position: relative; padding-left: 0; }
.row { position: relative; display: flex; align-items: flex-start; padding: 2px 0 3px; }
.tog { position: absolute; left: -20px; top: 4px; width: 18px; height: 18px; cursor: pointer; opacity: 0; display: flex; align-items: center; justify-content: center; color: #999; }
.tog::before { content: ""; border: 5px solid transparent; border-top-color: currentColor; margin-top: 5px; }
li.is-collapsed > .row .tog::before { border-top-color: transparent; border-left-color: currentColor; margin: 0 0 0 5px; }
li.has-kids > .row:hover .tog { opacity: 1; }
.tog:hover { color: #222; }
.bul { flex: 0 0 18px; height: 22px; display: flex; align-items: center; justify-content: center; margin-right: 4px; text-decoration: none; cursor: pointer; }
.bul::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #4b4b4b; }
li.is-collapsed.has-kids > .row .bul::before { box-shadow: 0 0 0 4px #dcdcdc; }
.bul:hover::before { background: #000; }
.c { flex: 1; min-width: 0; white-space: pre-wrap; word-wrap: break-word; font-size: 18px; line-height: 22px; }
.n { color: #4e4e4e; font-size: 15px; line-height: 18px; white-space: pre-wrap; margin: 0 0 4px 22px; }
li.is-collapsed > ul { display: none; }
.h1 > .row .c { font-size: 1.33em; line-height: 1.3; font-weight: 700; } .h2 > .row .c { font-size: 1.15em; line-height: 1.3; font-weight: 700; } .h3 > .row .c { font-weight: 700; }
.done > .row .c { text-decoration: line-through; color: #999; }
.cb { margin: 4px 6px 0 0; pointer-events: none; }
.cl1 > .row .c { background: #f9d0c4; } .cl2 > .row .c { background: #fed8b1; } .cl3 > .row .c { background: #fef2c0; } .cl4 > .row .c { background: #c8e3c0; } .cl5 > .row .c { background: #c5def5; } .cl6 > .row .c { background: #d4c5f9; }
b, strong { font-weight: 700; } .node-tag { color: #7a7a7a; }
.node-link { color: #3a7bd5; text-decoration: none; } .node-link:hover { text-decoration: underline; }
.node-inline-code { font-family: Consolas, monospace; color: #c7254e; background: #f5f5f5; padding: 1px 4px; border-radius: 3px; font-size: .88em; }
.node-codeblock { position: relative; display: block; font-family: Consolas, monospace; font-size: 14px; line-height: 1.45; background: #f7f7f7; border: 1px solid #e8e8e8; border-radius: 4px; padding: 8px 10px; white-space: pre; overflow-x: auto; margin: 2px 0; }
.node-codeblock code.hljs { padding: 0; background: none; display: inline; } .node-strike { text-decoration: line-through; } i { font-style: italic; }
.node-codeblock-copy { display: none; } .node-codeblock-lang { position: absolute; right: 8px; bottom: 4px; font-size: 11px; color: #aaa; }
.node-highlight, mark { background: #fff3a3; }
.node-image { max-width: 100%; border-radius: 3px; display: block; margin: 4px 0; cursor: zoom-in; }
.node-annwrap { position: relative; display: inline-block; max-width: 100%; }
.node-annwrap > .node-ann { position: absolute; left: 0; right: 0; top: 4px; bottom: 4px; width: 100%; height: calc(100% - 8px); pointer-events: none; }
.node-mermaid svg { max-width: 100%; height: auto; }
.node-time { border: 1px solid #ddd; border-radius: 3px; padding: 0 4px; font-size: .9em; white-space: nowrap; }
svg.icon, .node-time svg, .node-file svg, .node-embed-caption svg { width: 13px; height: 13px; vertical-align: -2px; margin-right: 3px; }
.node-file { display: inline-flex; align-items: center; border: 1px solid #ddd; border-radius: 3px; padding: 0 6px; font-size: .88em; text-decoration: none; cursor: pointer; background: #fafafa; }
.node-file:hover { border-color: #bbb; background: #f2f2f2; }
.node-embed { display: block; margin: 4px 0 2px; max-width: 100%; }
.node-embed-caption { display: flex; align-items: center; gap: 4px; font-size: 13px; color: #7a7a7a; margin-bottom: 2px; }
.node-embed-caption a { color: #7a7a7a; text-decoration: none; margin-left: 6px; } .node-embed-caption a:hover { color: #222; text-decoration: underline; }
.node-embed video, .node-embed iframe { width: 100%; max-width: 100%; border: 1px solid #eee; border-radius: 3px; }
.node-embed iframe { height: 480px; } .node-embed audio { width: 100%; max-width: 480px; }
.foot { margin-top: 40px; font-size: 12px; color: #aaa; }
.node-math { white-space: normal; } .node-math.is-display { display: block; text-align: center; margin: 4px 0; overflow-x: auto; } .node-math.is-display .katex-display { margin: 0; }
.node-todo { display: inline-block; padding: 0 5px; border-radius: 3px; font-size: .72em; font-weight: 700; letter-spacing: .04em; color: var(--todo-c); border: 1px solid var(--todo-c); vertical-align: 1px; }
.node-quote { margin: 2px 0; padding: 1px 0 1px 12px; border-left: 3px solid #d0d0d0; color: #555; font-style: italic; white-space: pre-wrap; }
.node-bookdate { display: inline-block; padding: 0 6px; border-radius: 10px; background: #fef2c0; color: #6b5300; font-size: .88em; line-height: 1.35; white-space: nowrap; }
a.node-link:not([href]) { color: inherit; cursor: default; } a.node-link:not([href]):hover { text-decoration: none; }
li.mirror > .row .bul::before { width: 8px; height: 8px; background: transparent; box-shadow: inset 0 0 0 2px #4b4b4b; }
/* grupos, spoilers, bloqueo y contraseña */
li.grp::after { content: ""; position: absolute; right: -18px; top: 0; bottom: 0; width: 8px; border-right: 1.5px solid var(--gcol, #b5b5b5); pointer-events: none; }
li.g-first::after { top: 5px; border-top: 1.5px solid var(--gcol, #b5b5b5); border-top-right-radius: 7px; }
li.g-last::after { bottom: 4px; border-bottom: 1.5px solid var(--gcol, #b5b5b5); border-bottom-right-radius: 7px; }
.glabel { position: absolute; right: -18px; top: -9px; font-size: 9.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--gcol, #9a9a9a); white-space: nowrap; line-height: 12px; }
li.spoiler:not(.shown) > .row .c, li.spoiler:not(.shown) > .n, li.spoiler:not(.shown) > ul .c, li.spoiler:not(.shown) > ul .n { color: transparent; background: #222; border-radius: 3px; -webkit-box-decoration-break: clone; box-decoration-break: clone; cursor: pointer; user-select: none; }\nli.spoiler:not(.shown) :is(.c, .n) * { color: transparent !important; background: transparent !important; border-color: transparent !important; }\nli.spoiler:not(.shown) > ul img { visibility: hidden; }
.node-spoiler:not(.shown) { color: transparent; background: #222; cursor: pointer; border-radius: 3px; padding: 0 2px; }\n.node-spoiler:not(.shown) * { color: transparent !important; background: transparent !important; }
svg.lock { width: 12px; height: 12px; vertical-align: -1px; color: #999; }
li.sealed > .row .c { color: #999; font-style: italic; }
#gatebox { max-width: 320px; margin: 18vh auto 0; text-align: center; color: #555; }
#gatebox input { width: 100%; font: inherit; padding: 6px 10px; border: 1px solid #ccc; border-radius: 4px; margin: 12px 0 8px; }
#gatebox button { font: inherit; padding: 5px 16px; border: 0; border-radius: 4px; background: #3d8fd6; color: #fff; cursor: pointer; }
#gatebox .err { color: #c0392b; font-size: 13px; min-height: 18px; margin-top: 6px; }
@media print { li.spoiler > .row .c, li.spoiler > .n, li.spoiler > ul, .node-spoiler { filter: none !important; } }

/* zoom */
body.zoomed #tree li { display: none; }
body.zoomed #tree li.z-anc, body.zoomed #tree li.z-root, body.zoomed #tree li.z-root li { display: block; }
body.zoomed #tree li.z-anc > .row, body.zoomed #tree li.z-anc > .n, body.zoomed #tree li.z-root > .row, body.zoomed #tree li.z-root > .n { display: none; }
body.zoomed #tree li.z-anc > ul, body.zoomed #tree li.z-root > ul { margin: 0; padding: 0; border: 0; display: block; }
/* visor */
.lb { position: fixed; inset: 0; z-index: 20; background: rgba(20,20,20,.82); display: none; flex-direction: column; align-items: center; justify-content: center; padding: 50px 30px 30px; }
.lb.open { display: flex; }
.lb-top { position: absolute; top: 0; left: 0; right: 0; height: 44px; display: flex; align-items: center; gap: 10px; padding: 0 16px; color: #eee; font-size: 14px; }
.lb-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lb-top a, .lb-top button { color: #eee; font: inherit; background: rgba(255,255,255,.12); border: 0; border-radius: 4px; padding: 4px 10px; text-decoration: none; cursor: pointer; }
.lb-top a:hover, .lb-top button:hover { background: rgba(255,255,255,.22); }
.lb-body { max-width: 100%; max-height: 100%; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
.lb-body img, .lb-body video { max-width: 100%; max-height: 100%; background: #fff; }
.lb-body iframe { width: min(1000px, 100%); height: 100%; border: 0; background: #fff; }
@media print {
  .bar, .tog, .lb { display: none !important; }
  li.is-collapsed > ul { display: block; }
  .page { padding-top: 0; } li { break-inside: avoid; }
  .node-embed iframe { display: none; }
}
`;

// Script del archivo exportado: zoom, colapsar, visor y descargas. Sin dependencias.
const EXPORT_JS = `
(function () {
  var docTitle = document.body.dataset.title;
  var titleEl = document.querySelector('h1.title'), noteEl = document.querySelector('.title-note');
  var rootTitle = titleEl.innerHTML, rootNote = noteEl ? noteEl.innerHTML : '';
  var crumbs = document.querySelector('.crumbs');
  // los archivos embebidos pasan a URLs de blob (necesario para PDF y descargas grandes)
  function toBlob(u) {
    var m = /^data:([^;,]*)(;base64)?,(.*)$/.exec(u); if (!m) return u;
    var bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([arr], { type: m[1] || 'application/octet-stream' }));
  }
  var cache = {};
  function blobUrl(u) { return cache[u] || (cache[u] = toBlob(u)); }
  document.querySelectorAll('iframe[data-src], video[src^="data:"], audio[src^="data:"], a[href^="data:"]').forEach(function (el) {
    if (el.tagName === 'A') el.href = blobUrl(el.getAttribute('href'));
    else if (el.tagName === 'IFRAME') el.src = blobUrl(el.dataset.src);
    else el.src = blobUrl(el.getAttribute('src'));
  });
  function plain(li) { var c = li.querySelector(':scope > .row > .c'); return c ? c.textContent.trim() : ''; }
  function esc(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function zoom(id) {
    document.querySelectorAll('.z-root, .z-anc').forEach(function (e) { e.classList.remove('z-root', 'z-anc'); });
    var li = id && document.querySelector('li[data-id="' + id.replace(/"/g, '') + '"]');
    document.body.classList.toggle('zoomed', !!li);
    var parts = ['<a href="#">' + esc(docTitle) + '</a>'];
    if (li) {
      li.classList.add('z-root');
      var anc = [], p = li.parentElement.closest('li');
      while (p) { p.classList.add('z-anc'); anc.unshift(p); p = p.parentElement.closest('li'); }
      anc.forEach(function (a) { parts.push('<a href="#' + a.dataset.id + '">' + esc(plain(a).slice(0, 60) || '…') + '</a>'); });
      titleEl.innerHTML = li.querySelector(':scope > .row > .c').innerHTML;
      var n = li.querySelector(':scope > .n');
      if (noteEl) { noteEl.innerHTML = n ? n.innerHTML : ''; noteEl.style.display = n ? '' : 'none'; }
      document.title = plain(li) + ' - ' + docTitle;
    } else {
      titleEl.innerHTML = rootTitle;
      if (noteEl) { noteEl.innerHTML = rootNote; noteEl.style.display = rootNote ? '' : 'none'; }
      document.title = docTitle;
    }
    crumbs.innerHTML = parts.join('<span class="sep">›</span>');
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', function () { zoom(decodeURIComponent(location.hash.slice(1))); });
  zoom(decodeURIComponent(location.hash.slice(1)));
  // visor
  var lb = document.querySelector('.lb'), lbBody = lb.querySelector('.lb-body'), lbName = lb.querySelector('.lb-name'), lbDl = lb.querySelector('.lb-dl');
  function kindOf(name) {
    var m = /\\.([a-z0-9]{2,5})$/i.exec(name || ''), e = m ? m[1].toLowerCase() : '';
    if (/^(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/.test(e)) return 'image';
    if (/^(mp4|m4v|webm|ogv|mov|mkv)$/.test(e)) return 'video';
    if (/^(mp3|wav|ogg|oga|opus|m4a|aac|flac)$/.test(e)) return 'audio';
    if (e === 'pdf') return 'pdf';
    return '';
  }
  function view(url, name, kind) {
    var el;
    if (kind === 'image') { el = document.createElement('img'); el.src = url; }
    else if (kind === 'video' || kind === 'audio') { el = document.createElement(kind); el.src = url; el.controls = true; el.autoplay = true; }
    else { el = document.createElement('iframe'); el.src = url; }
    lbBody.innerHTML = ''; lbBody.appendChild(el);
    lbName.textContent = name || ''; lbDl.href = url; lbDl.setAttribute('download', name || 'archivo');
    lb.classList.add('open');
  }
  function closeView() { lb.classList.remove('open'); lbBody.innerHTML = ''; }
  lb.addEventListener('click', function (e) { if (e.target === lb || e.target === lbBody || e.target.closest('.lb-close')) closeView(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeView(); });
  function setAll(collapsed) {
    document.querySelectorAll('li.has-kids').forEach(function (li) { li.classList.toggle('is-collapsed', collapsed); });
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('.tog')) { t.closest('li').classList.toggle('is-collapsed'); return; }
    var sp = t.closest('.node-spoiler:not(.shown), li.spoiler:not(.shown)');
    if (sp) { e.preventDefault(); sp.classList.add('shown'); return; }
    if (t.closest('[data-act="expand"]')) return setAll(false);
    if (t.closest('[data-act="collapse"]')) return setAll(true);
    var img = t.closest('#tree img.node-image, .title img.node-image');
    if (img) { view(img.src, img.alt, 'image'); return; }
    var f = t.closest('a.node-file');
    if (f && !e.ctrlKey && !e.metaKey) {
      var k = kindOf(f.getAttribute('download'));
      if (k) { e.preventDefault(); view(f.href, f.getAttribute('download'), k); }
    }
  });
})();
`;

export async function buildExportHtml(app, docId = app.store && app.store.id, rootId = null) {
  const s = await storeOf(app, docId);
  if (!s) return null;
  if (app.store === s) await s.flush();
  rootId = rootId || (app.store === s ? app.outline.rootId : s.id);
  const d = app.docs.find(x => x.id === docId) || s.doc;
  // archivos de la base embebidos en el archivo
  const ids = new Set();
  const walkIds = (pid) => s.children(pid).forEach(id => {
    const n = s.get(id);
    for (const m of (n.content + '\n' + n.note).matchAll(/tdimg:([A-Za-z0-9_-]+)/g)) ids.add(m[1]);
    walkIds(id);
  });
  if (rootId !== s.id) { const r = s.get(rootId); for (const m of (r.content + '\n' + r.note).matchAll(/tdimg:([A-Za-z0-9_-]+)/g)) ids.add(m[1]); }
  walkIds(rootId);
  const data = new Map();
  await Promise.all([...ids].map(async id => data.set(id, await toDataUrl(api.imageUrl(id)))));
  const ctx = { imageUrl: (id) => data.get(id) || '' };
  const tctx = { ...ctx, todo: true };
  const showChecked = app.settings.showChecked !== false;
  const inExport = new Set();
  const lockSvg = '<svg class="lock" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/></svg>';
  const build = (pid) => {
    const kids = s.children(pid).filter(id => showChecked || !s.get(id).checked);
    if (!kids.length) return '';
    const gOf = (id) => ex(s.get(id)).g || '';
    return '<ul>' + kids.map((id, i) => {
      inExport.add(id);
      const n = s.get(id);
      const e = ex(n);
      // grupos: corchete a la derecha (cada ítem dibuja su tramo)
      let gcls = '', gattr = '', glabel = '';
      if (e.g) {
        const first = i === 0 || gOf(kids[i - 1]) !== e.g, last = i === kids.length - 1 || gOf(kids[i + 1]) !== e.g;
        gcls = ' grp' + (first ? ' g-first' : '') + (last ? ' g-last' : '');
        if (e.gc) gattr = ` style="--gcol:${['', '#d9826a', '#d99a4e', '#c9a92a', '#6aa86f', '#5b93cc', '#8f78cf'][e.gc] || ''}"`;
        if (first) glabel = `<span class="glabel">${esc(e.gn || tr('GRUPO'))}</span>`;
      }
      // con contraseña (cerrado o abierto en esta sesión): nunca sale el contenido
      if (e.sec || e.open) return `<li class="it sealed${gcls}"${gattr} data-id="${esc(id)}">${glabel}<div class="row"><span class="tog"></span><span class="bul"></span><div class="c">${lockSvg} ${esc(tr('Protegido con contraseña'))}</div></div></li>`;
      const [md, text] = mdHeading(n.content);
      const lvl = n.heading || md;
      const sub = build(id);
      const cls = ['it', n.mirror ? 'mirror' : '', sub ? 'has-kids' : '', sub && n.collapsed ? 'is-collapsed' : '', lvl ? 'h' + lvl : '', n.checked ? 'done' : '', n.color ? 'cl' + n.color : '', e.sp ? 'spoiler' : ''].filter(Boolean).join(' ') + gcls;
      const cb = n.checkbox ? `<input type="checkbox" class="cb"${n.checked ? ' checked' : ''} disabled>` : '';
      return `<li class="${cls}"${gattr} data-id="${esc(id)}">${glabel}<div class="row"><span class="tog" title="${tr('Colapsar / expandir')}"></span><a class="bul" href="#${esc(id)}" title="${tr('Entrar')}"></a>${cb}<div class="c">${render(text, tctx)}${e.lock ? ' ' + lockSvg : ''}</div></div>${n.note ? `<div class="n">${render(n.note, ctx)}</div>` : ''}${sub}</li>`;
    }).join('') + '</ul>';
  };
  const root = rootId === s.id ? null : s.get(rootId);
  const title = root ? plain(mdHeading(root.content)[1]) : (d.title || tr('Sin título'));
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;left:-99999px;top:0;width:800px';
  wrap.innerHTML = build(rootId);
  document.body.append(wrap);
  try { await drawMermaidNow(wrap); await drawAnnotationsNow(wrap); } finally { wrap.remove(); }
  // enlaces: web hacia afuera, a ítems del mismo documento por zoom, el resto sin destino
  wrap.querySelectorAll('.node-link').forEach(a => {
    const href = a.dataset.href || '';
    const m = /^treedots:\/\/node\/([^?#\s]+)/.exec(href);
    if (m) { if (inExport.has(m[1])) a.setAttribute('href', '#' + m[1]); else a.removeAttribute('href'); }
    else if (href.startsWith('treedots://')) a.removeAttribute('href');
    else { a.setAttribute('href', /^[a-z]+:/i.test(href) ? href : 'https://' + href); a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); }
  });
  // adjuntos: enlace de descarga (y vista previa con el script)
  wrap.querySelectorAll('.node-file').forEach(f => {
    const src = f.dataset.src || '', name = f.dataset.name || 'archivo';
    const url = src.startsWith('tdimg:') ? (data.get(src.slice(6)) || '') : src;
    const a = document.createElement('a');
    a.className = 'node-file'; a.innerHTML = f.innerHTML; a.href = url; a.setAttribute('download', name);
    a.title = 'Clic: ver o descargar · Ctrl+clic: descargar';
    f.replaceWith(a);
  });
  wrap.querySelectorAll('.node-embed').forEach(e => {
    const src = e.dataset.src || '', name = e.dataset.name || 'archivo';
    const url = src.startsWith('tdimg:') ? (data.get(src.slice(6)) || '') : src;
    const cap = e.querySelector('.node-embed-caption');
    if (cap) { cap.removeAttribute('title'); if (url && !/youtube/.test(url)) cap.insertAdjacentHTML('beforeend', `<a href="${esc(url)}" download="${esc(name)}">${tr('Descargar')}</a>`); }
    const fr = e.querySelector('iframe');
    if (fr && fr.getAttribute('src') && fr.getAttribute('src').startsWith('data:')) { fr.dataset.src = fr.getAttribute('src'); fr.removeAttribute('src'); }
  });
  wrap.querySelectorAll('[loading="lazy"]').forEach(e => e.removeAttribute('loading'));
  let hl = '';
  try { hl = await (await fetch('vendor/hl-light.css')).text(); } catch { /* sin resaltado */ }
  // la fuente va dentro del archivo, así se ve igual en cualquier PC (solo los cortes que se usan)
  let fontCss = '';
  // fórmulas: el CSS de KaTeX con sus fuentes adentro (solo si el documento tiene alguna)
  if (wrap.querySelector('.katex')) {
    try {
      let css = await (await fetch('vendor/katex/katex.min.css')).text();
      const names = [...new Set([...css.matchAll(/url\(fonts\/([^)]+\.woff2)\)/g)].map(m => m[1]))];
      for (const n of names) {
        const url = await toDataUrl('vendor/katex/fonts/' + n);
        if (url && url.startsWith('data:')) css = css.split(`url(fonts/${n})`).join(`url(${url})`);
      }
      fontCss += css;
    } catch { /* sin fórmulas lindas */ }
  }
  for (const [w, st] of [[400, 'normal'], [400, 'italic'], [700, 'normal'], [700, 'italic']]) {
    const url = await toDataUrl(`fonts/source-sans-3-latin-${w}-${st}.woff2`);
    if (url && url.startsWith('data:')) fontCss += `@font-face{font-family:"Source Sans 3";font-style:${st};font-weight:${w};src:url(${url}) format("woff2");}`;
  }
  const when = new Date().toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' }).replace(/\.$/, '');
  const titleHtml = root ? render(mdHeading(root.content)[1], ctx) : esc(title);
  return `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="treedots">
<title>${esc(title)}</title><style>${fontCss}${EXPORT_CSS}${hl}</style></head>
<body data-title="${esc(title)}">
<div class="bar"><div class="crumbs"></div><span class="badge">${tr('Solo lectura')}</span><button data-act="expand" title="${tr('Expandir todo')}">${tr('Expandir todo')}</button><button data-act="collapse" title="${tr('Colapsar todo')}">${tr('Colapsar todo')}</button></div>
<div class="page"><h1 class="title">${titleHtml}</h1><div class="title-note"${root && root.note ? '' : ' style="display:none"'}>${root && root.note ? render(root.note, ctx) : ''}</div>
<div id="tree">${wrap.innerHTML}</div>
<div class="foot">${esc(tr('Exportado de treedots el {0}. Clic en un punto para entrar; la flecha a la izquierda colapsa.', when))}</div></div>
<div class="lb"><div class="lb-top"><span class="lb-name"></span><a class="lb-dl" href="#">${tr('Descargar')}</a><button class="lb-close" title="${tr('Cerrar (Esc)')}">${tr('Cerrar')}</button></div><div class="lb-body"></div></div>
<script>${EXPORT_JS}</script>
</body></html>`;
}

function fileName(app, docId) {
  const d = app.docs.find(x => x.id === docId);
  const t = (d && d.title) || (app.store && app.store.doc.title) || 'documento';
  return t.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'documento';
}

/** Cifra el contenido del HTML exportado: al abrirlo pide la contraseña (en el navegador, sin treedots). */
export async function lockExportHtml(html, pw) {
  const a = html.indexOf('<div class="bar">'), b = html.indexOf('<script>');
  const inner = html.slice(a, b);
  const sec = await seal(inner, await newKey(pw));
  const gate = `<div id="gatebox"><h1 class="title" style="font-size:22px">${esc(tr('Documento protegido'))}</h1><div>${esc(tr('Escribí la contraseña para verlo.'))}</div><form id="gate"><input type="password" autofocus placeholder="${esc(tr('Contraseña'))}"><button>${esc(tr('Abrir'))}</button><div class="err"></div></form></div>`;
  const js = `var SEC=${JSON.stringify(sec)};function RUN(){${EXPORT_JS}}
(function(){var f=document.getElementById('gate');function u(s){var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a}
f.addEventListener('submit',function(e){e.preventDefault();var pw=f.querySelector('input').value;
crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']).then(function(base){
return crypto.subtle.deriveKey({name:'PBKDF2',salt:u(SEC.s),iterations:210000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt'])}).then(function(key){
return crypto.subtle.decrypt({name:'AES-GCM',iv:u(SEC.i)},key,u(SEC.d))}).then(function(pt){
var html=JSON.parse(new TextDecoder().decode(pt));document.getElementById('gatebox').remove();var d=document.createElement('div');d.innerHTML=html;
while(d.firstChild)document.body.appendChild(d.firstChild);RUN();}).catch(function(){f.querySelector('.err').textContent=${JSON.stringify(tr('Contraseña incorrecta'))};});});})();`;
  return html.slice(0, a) + gate + '<script>' + js + '</script>\n</body></html>';
}

export async function exportHtml(app, docId, { password = false } = {}) {
  let pw = null;
  if (password) {
    pw = await askPassword({ title: tr('Exportar a HTML con contraseña'), confirm: true,
      warn: tr('Elegí una contraseña nueva para este archivo (no la tuya). Quien lo reciba la necesita para abrirlo en el navegador.') });
    if (!pw) return;
  }
  let html = await buildExportHtml(app, docId || (app.store && app.store.id));
  if (!html) return;
  if (pw) html = await lockExportHtml(html, pw);
  try {
    const p = await api.saveTextFile(fileName(app, docId) + '.html', html, 'html');
    if (p) toast(tr('Exportado: ') + p, 3000);
  } catch (e) { toast(tr('Error al exportar: ') + e, 4000); }
}

export async function printPdf(app, docId) {
  const html = await buildExportHtml(app, docId || (app.store && app.store.id));
  if (!html) return;
  const frame = h('iframe', { class: 'PrintFrame' });
  document.body.append(frame);
  frame.addEventListener('load', () => {
    setTimeout(() => {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { toast(tr('No se pudo imprimir: ') + e); }
      setTimeout(() => frame.remove(), 60000);
    }, 300);
  }, { once: true });
  frame.srcdoc = html;
  toast(tr('En el diálogo de impresión elegí "Guardar como PDF"'), 3500);
}

// ---------------- 9. Guía de bienvenida ----------------

export const WELCOME_TITLE = tr('Bienvenida a treedots');

// [texto, nota, hijos, extras]
const WELCOME = [
  [tr('treedots es un outliner rápido, local y sin cuentas'), tr('Esta guía es un documento común: editala o borrala. Si la necesitás de nuevo, está en Comandos (Ctrl+Shift+P) → Guía de bienvenida.'), [
    [tr('Cada línea es un **ítem**. Los ítems se anidan sin límite.')],
    [tr('Probá acá: hacé clic al final de esta línea y apretá Enter'), '', [], { checkbox: true }],
  ]],
  [tr('## Lo básico'), '', [
    [tr('`Enter` crea un ítem, `Tab` lo indenta y `Shift+Tab` lo desindenta')],
    [tr('`Shift+Enter` agrega una nota debajo del ítem'), tr('Así se ve una nota. Sirve para detalles que no querés ver como ítem.')],
    [tr('Hacé clic en un punto para entrar en el ítem (zoom)'), '', [
      [tr('Adentro solo ves esta rama')],
      [tr('`Ctrl+[` vuelve hacia afuera')],
    ]],
    [tr('`Ctrl+Enter` marca el ítem como completado'), '', [], { checked: true }],
    [tr('`Ctrl+.` colapsa o expande los hijos')],
  ]],
  [tr('## Formato'), '', [
    [tr('**negrita**, __itálica__, ~~tachado~~, ==resaltado== y `código`')],
    [tr('Títulos con `#`, `##` o `###` al principio')],
    [tr('Etiquetas por tipo: @persona, #tema, &lugar, $objeto, %grupo y ?misterio (clic derecho: descripción). Fechas con `!` como !(2026-12-08)')],
    [tr('Colores con `Ctrl+Shift+L`'), '', [], { color: 4 }],
    [tr('Enlaces a otro ítem o documento con `[[` y enlaces web como [Tauri](https://tauri.app)'), tr('"↩ 2" al final de un ítem dice cuántos lugares lo enlazan: clic para verlos, o Ctrl con el mouse encima para una vista previa.')],
    [tr('Relaciones entre corchetes, en medio de cualquier frase: supimos que [@Aldric hijo de @Bran] y nadie lo sabía'), tr('Se ven en la página de los dos tags y en su grafo. En la página de @Bran, clic derecho sobre "hijo de" para darle nombre al revés ("padre de"); si los dos nombres son iguales es simétrica (↔).')],
    [tr('Varios a la vez y con nombre al revés: [@Melkor y @Ulmo son %Ainur], [@Aldric hijo de/padre de @Bran], [@Bran casado con/= @Elsa]'), tr('La parte "/padre de" se ve al pasar el mouse; "/=" quiere decir simétrica.')],
    [tr('Alias rápido: al principio @Eru=Ilúvatar=Único cantó'), tr('Se lee "@Eru"; desde ahí @Ilúvatar y @Único cuentan como @Eru. Al pasar el mouse se ven los alias.')],
    ['```js\n// ' + tr('Bloques de código con resaltado') + '\nconst ' + tr('hola') + ' = () => "treedots";\n```'],
    ['```mermaid\nflowchart LR\n  Idea --> Outline --> ' + tr('Hecho') + '\n```'],
    [tr('> Las citas empiezan con `> `, ideales para frases textuales')],
    [tr('Fórmulas con LaTeX: $E = mc^2$ en el texto, o centradas:'), '', [
      ['$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$'],
      ['$$\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}$$'],
    ]],
    [tr('Pegá o arrastrá imágenes y archivos: quedan guardados dentro de la base')],
  ]],
  [tr('## Para el día a día'), '', [
    [tr('`Ctrl+Shift+P` abre la paleta de comandos')],
    [tr('`Ctrl+Shift+J` abre el diario de hoy')],
    ['TODO ' + tr('abrir el panel de Tareas con `Ctrl+Shift+K`: junta los TODO, IDEA y PENDIENTE y las tareas con checkbox'), tr('Clic en "TODO" para marcarlo listo o convertirlo en tarea. `[] ` al principio de un ítem le pone checkbox.')],
    [tr('`Ctrl+Alt+Espacio` guarda una idea desde cualquier programa')],
    [tr('`F11` activa el modo foco')],
    [tr('Escribí `/` en un ítem vacío para usar una plantilla')],
    [tr('El menú del punto tiene historial, plantillas, mover y más')],
    [tr('**Espejos**: `Ctrl+Alt+C` copia un ítem y `Ctrl+Alt+V` lo pega en otro lugar; editás uno y cambian todos')],
    [tr('Sin mouse: `F6` pasa entre barra, panel y documento, y `Shift+F10` abre el menú del ítem')],
  ]],
  [tr('## Tus datos'), '', [
    [tr('Todo vive en un solo archivo en tu PC; se copia solo una vez por día')],
    [tr('Exportá a HTML, PDF, Markdown, OPML o JSON desde el menú del documento')],
  ]],
  [tr('`Ctrl+/` muestra todos los atajos. ¡A escribir!')],
];

/** Crea (o abre si ya existe) el documento de bienvenida. */
export async function openWelcome(app) {
  let d = app.docs.find(x => x.kind === 'doc' && x.title === WELCOME_TITLE);
  if (!d) {
    d = await docByTitle(app, WELCOME_TITLE);
    const s = await storeOf(app, d.id);
    const add = (pid, list) => list.forEach(([content, note = '', kids = [], extra = {}], i) => {
      const n = s.create(pid, i, { content, note, ...extra });
      add(n.id, kids);
    });
    add(s.id, WELCOME);
    await s.flush();
  }
  await app.openDoc(d.id, { zoom: null });
  return d;
}

// ---------------- 10. Aviso de versiones nuevas ----------------

export const REPO = 'benabhi/treedots';

function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

/** Consulta la última versión publicada en GitHub. Devuelve { version, url } o null. */
export async function latestRelease() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) return null;
  const j = await r.json();
  if (!j || !j.tag_name) return null;
  // instalador de Windows (NSIS) de esa versión
  const exe = (j.assets || []).find(a => /setup\.exe$/i.test(a.name)) || (j.assets || []).find(a => /\.exe$/i.test(a.name));
  return { version: j.tag_name.replace(/^v/, ''), url: j.html_url, exe: exe ? { url: exe.browser_download_url, name: exe.name } : null };
}

export async function checkForUpdates(app, manual = false) {
  let current = '';
  try { current = (await api.getInfo()).version; } catch { /* sin versión */ }
  let rel = null;
  try { rel = await latestRelease(); } catch (e) { if (manual) toast(tr('No se pudo consultar GitHub: ') + e, 3500); return; }
  app.setSetting('lastUpdateCheck', Date.now());
  if (!rel || !current || current === 'dev' || !newer(rel.version, current)) {
    if (manual) toast(current === 'dev' ? tr('Modo navegador: no hay versión para comparar') : tr("Tenés la última versión ({0})", current));
    return;
  }
  if (!manual && app.settings.skipVersion === rel.version) return;
  const canInstall = !!rel.exe && /Windows/i.test(navigator.userAgent);
  const install = async () => {
    toast(tr('Descargando la versión {0}… la app se va a cerrar para instalarla.', rel.version), 8000);
    try {
      if (app.store) await app.store.flush();
      if (app.scratch) await app.scratch.flush();
      await api.installUpdate(rel.exe.url, rel.exe.name);
    } catch (e) { toast(tr('No se pudo actualizar: ') + e, 5000); }
  };
  modal({
    title: tr('Hay una versión nueva de treedots'),
    body: h('div', {}, h('p', { text: tr("Versión {0} disponible (tenés la {1}).", rel.version, current) }),
      h('p', { style: { color: 'var(--muted)' }, text: canInstall ? tr('"Actualizar ahora" baja el instalador, cierra treedots y lo instala. Tus datos no se tocan.') : tr('Descargá el instalador desde GitHub. Tus datos no se tocan al actualizar.') })),
    width: 440,
    buttons: [
      { label: tr('Omitir esta versión'), action: () => app.setSetting('skipVersion', rel.version) },
      { label: tr('Más tarde') },
      { label: tr('Ver y descargar'), primary: !canInstall, action: () => api.openUrl(rel.url) },
      canInstall ? { label: tr('Actualizar ahora'), primary: true, action: install } : null,
    ],
  });
}

/** Revisa una vez por día, unos segundos después de abrir la app (solo en la app de escritorio). */
export function startUpdateChecks(app) {
  if (!isTauri) return;
  const run = () => {
    if (app.settings.checkUpdates === false) return;
    if (Date.now() - (Number(app.settings.lastUpdateCheck) || 0) < 20 * 3600 * 1000) return;
    checkForUpdates(app).catch(e => console.warn('actualizaciones:', e));
  };
  setTimeout(run, 8000);
  setInterval(run, 6 * 3600 * 1000);
}

export { confirmDialog };
