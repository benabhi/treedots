// Grupos, bloqueo, spoilers y contraseñas de ítems y documentos.
// Todo se guarda en la columna `extra` (JSON) del ítem o del documento:
//   g  id del grupo · gn nombre del grupo · gc color del grupo (1-6)
//   lock  bloqueado · sp  spoiler
//   sec   {v,s,i,d} contenido cifrado (AES-GCM, clave PBKDF2) · open  abierto con su contraseña
import { api } from './api.js';
import { icons } from './icons.js';
import { h, modal, toast, showMenu, closeMenus, promptDialog } from './ui.js';
import { uid } from './store.js';
import { t as tr } from './i18n.js';

// ---------------- extra ----------------

const cache = new Map();
/** Datos extra de un ítem o documento (objeto, nunca null). */
export function ex(o) {
  const s = o && o.extra;
  if (!s) return {};
  let v = cache.get(s);
  if (!v) {
    try { v = JSON.parse(s) || {}; } catch { v = {}; }
    if (cache.size > 5000) cache.clear();
    cache.set(s, v);
  }
  return v;
}
/** extra con cambios (las claves vacías se quitan). */
export function withEx(o, patch) {
  const v = { ...ex(o), ...patch };
  for (const k of Object.keys(v)) if (v[k] == null || v[k] === false || v[k] === '' || v[k] === 0) delete v[k];
  return Object.keys(v).length ? JSON.stringify(v) : '';
}

// ---------------- Cifrado ----------------

const enc = new TextEncoder();
const dec = new TextDecoder();
const ITER = 210000;
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }

export async function deriveKey(pw, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function newKey(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(pw, salt), salt };
}
export async function seal(obj, { key, salt }) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
  return { v: 1, s: b64(salt), i: b64(iv), d: b64(ct) };
}
/** Descifra; si la contraseña no es la correcta, lanza un error. */
export async function unseal(sec, pw) {
  const salt = unb64(sec.s);
  const key = await deriveKey(pw, salt);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sec.i) }, key, unb64(sec.d));
  return { obj: JSON.parse(dec.decode(pt)), k: { key, salt } };
}

/** Ventana para pedir una contraseña (dos veces si es nueva). Devuelve el texto o null. */
export function askPassword({ title, confirm = false, warn = '' }) {
  return new Promise(resolve => {
    let done = false;
    const a = h('input', { class: 'Finder-input', type: 'password', placeholder: tr('Contraseña'), autocomplete: 'off' });
    const b = confirm ? h('input', { class: 'Finder-input', type: 'password', placeholder: tr('Repetir la contraseña'), autocomplete: 'off', style: { marginTop: '6px' } }) : null;
    const err = h('div', { class: 'Protect-err' });
    const ok = () => {
      if (!a.value) { err.textContent = tr('Escribí una contraseña.'); return false; }
      if (b && a.value !== b.value) { err.textContent = tr('Las contraseñas no coinciden.'); return false; }
      done = true; resolve(a.value); return true;
    };
    const m = modal({
      title, width: 420,
      body: h('div', {}, a, b, warn ? h('div', { class: 'Protect-warn', text: warn }) : null, err),
      buttons: [
        { label: tr('Cancelar'), action: () => { done = true; resolve(null); } },
        { label: tr('Aceptar'), primary: true, action: () => ok() },
      ],
      onClose: () => { if (!done) resolve(null); },
    });
    for (const inp of [a, b].filter(Boolean)) inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (ok()) m.close(); } });
  });
}

// ---------------- Árbol de ítems (con los mismos ids) ----------------

const KEEP = ['content', 'note', 'checked', 'checkbox', 'color', 'heading', 'collapsed', 'numbered', 'mirror', 'extra', 'created', 'modified'];
function pack(s, id) {
  const n = s.get(id);
  const o = { id };
  for (const k of KEEP) o[k] = n[k];
  o.children = s.children(id).map(c => pack(s, c));
  return o;
}
function unpack(s, parentId, index, t) {
  const { children, ...f } = t;
  if (s.get(f.id)) f.id = uid(); // por las dudas: nunca pisar un ítem que existe
  const n = s.create(parentId, index, f);
  (children || []).forEach((c, i) => unpack(s, n.id, i, c));
}

// ---------------- Bloqueo ----------------

export function docLocked(app, doc) { return !!(doc && ex(doc).lock); }

/** ¿Se puede cambiar este ítem? (documento bloqueado, o el ítem o un ancestro bloqueado) */
export function isLocked(o, id) {
  if (!o.store) return false;
  if (docLocked(o.app, o.store.doc)) return true;
  const s = o.store;
  let x = id;
  while (x && x !== s.id) {
    const n = s.get(x);
    if (!n) break;
    if (ex(n).lock || ex(n).sec) return true;
    x = n.parent_id;
  }
  return false;
}

let lastWarn = 0;
/** true si alguno está bloqueado (y avisa). */
export function blocked(o, ids) {
  if (!o.store) return false;
  const locked = (ids || []).some(id => id !== o.store.id && isLocked(o, id));
  const docL = docLocked(o.app, o.store.doc);
  if (locked || (docL && (!ids || ids.length))) {
    if (Date.now() - lastWarn > 1500) { lastWarn = Date.now(); toast(docL ? tr('El documento está en solo lectura.') : tr('Ese ítem está bloqueado.')); }
    return true;
  }
  return false;
}

export function toggleLock(o, ids) {
  const s = o.store;
  const on = !ids.every(id => ex(s.get(id)).lock);
  o.op(() => ids.forEach(id => s.update(id, { extra: withEx(s.get(id), { lock: on ? 1 : null }) })));
  toast(on ? tr('Bloqueado: no se puede editar, mover ni borrar') : tr('Desbloqueado'));
}

export function toggleSpoiler(o, ids) {
  const s = o.store;
  const on = !ids.every(id => ex(s.get(id)).sp);
  o.op(() => ids.forEach(id => s.update(id, { extra: withEx(s.get(id), { sp: on ? 1 : null }) })));
}

export async function setDocLock(app, doc, on) {
  doc.extra = withEx(doc, { lock: on ? 1 : null });
  await api.saveDoc(doc);
  if (app.outline.editing) app.outline.exitEdit();
  app.outline.renderAll();
  app.renderFiles && app.renderFiles();
}

// ---------------- Grupos ----------------

export function groupOf(s, id) { const n = s.get(id); return n ? ex(n).g || '' : ''; }
export function groupMembers(s, id) {
  const g = groupOf(s, id);
  if (!g) return [id];
  return s.children(s.parentOf(id)).filter(k => groupOf(s, k) === g);
}
/** Agrega a la lista los otros ítems de cada grupo (en el orden de los hermanos). */
export function expandGroups(s, ids) {
  if (!ids.some(id => groupOf(s, id))) return ids;
  const set = new Set(ids);
  for (const id of ids) for (const m of groupMembers(s, id)) set.add(m);
  const out = [];
  const seen = new Set();
  for (const id of ids) {
    const p = s.parentOf(id);
    for (const k of s.children(p)) if (set.has(k) && !seen.has(k) && (groupMembers(s, id).includes(k) || k === id)) { seen.add(k); out.push(k); }
  }
  for (const id of set) if (!seen.has(id)) out.push(id);
  return out;
}

export function makeGroup(o, ids) {
  const s = o.store;
  ids = o.topLevel(ids).filter(id => id !== o.rootId);
  if (ids.length < 2) { toast(tr('Seleccioná dos o más ítems para agruparlos (Shift+↓ o arrastrando).')); return; }
  const parent = s.parentOf(ids[0]);
  if (ids.some(id => s.parentOf(id) !== parent)) { toast(tr('Para agrupar, los ítems tienen que estar al mismo nivel.')); return; }
  if (blocked(o, ids)) return;
  const g = uid();
  o.op(() => {
    // juntos y en orden, a partir del primero
    const sib = s.children(parent);
    const sorted = ids.slice().sort((a, b) => sib.indexOf(a) - sib.indexOf(b));
    let at = s.children(parent).indexOf(sorted[0]) + 1;
    for (const id of sorted.slice(1)) { const cur = s.children(parent).indexOf(id); if (cur !== at) s.move(id, parent, at); at = s.children(parent).indexOf(id) + 1; }
    for (const id of sorted) s.update(id, { extra: withEx(s.get(id), { g, gn: null, gc: null }) });
  });
  o.setSelection(ids[0], ids[ids.length - 1]);
  o.drawGroupsSoon();
}

export function ungroup(o, id) {
  const s = o.store;
  const mem = groupMembers(s, id);
  if (mem.length < 1 || !groupOf(s, id)) return;
  if (blocked(o, mem)) return;
  o.op(() => mem.forEach(m => s.update(m, { extra: withEx(s.get(m), { g: null, gn: null, gc: null }) })));
  o.drawGroupsSoon();
}

function setGroup(o, id, patch) {
  const s = o.store;
  const mem = groupMembers(s, id);
  o.op(() => mem.forEach(m => s.update(m, { extra: withEx(s.get(m), patch) })));
  o.drawGroupsSoon();
}

export function groupName(s, id) { return ex(s.get(id)).gn || ''; }

export async function renameGroup(o, id) {
  const cur = groupName(o.store, id);
  const v = await promptDialog(tr('Nombre del grupo'), cur, tr('GRUPO'));
  if (v == null) return;
  setGroup(o, id, { gn: v.trim().slice(0, 60) || null });
}

export function groupLink(o, id) {
  const s = o.store;
  const name = groupName(s, id) || tr('Grupo');
  return `[${name.replace(/[\[\]]/g, '')}](treedots://node/${id}?doc=${s.id}&group=1)`;
}

/** Menú del grupo (clic en el nombre o en el corchete). */
export function groupMenu(o, id, rect) {
  const s = o.store;
  const mem = groupMembers(s, id);
  const n = s.get(id);
  const locked = mem.every(m => ex(s.get(m)).lock);
  const colors = h('div', { class: 'Menu-colors' });
  for (let c = 1; c <= 6; c++) colors.append(h('span', { class: 'Menu-color' + (ex(n).gc === c ? ' is-on' : ''), style: { background: `var(--c${c})` }, text: 'A', onclick: () => { closeMenus(); setGroup(o, id, { gc: c }); } }));
  colors.append(h('span', { class: 'Menu-color' + (!ex(n).gc ? ' is-on' : ''), text: 'A', onclick: () => { closeMenus(); setGroup(o, id, { gc: null }); } }));
  const allCollapsed = mem.every(m => !s.hasChildren(m) || s.get(m).collapsed);
  showMenu([
    { custom: colors },
    { label: tr('Seleccionar el grupo'), icon: 'group', action: () => o.setSelection(mem[0], mem[mem.length - 1]) },
    { label: tr('Cambiar nombre…'), icon: 'edit', action: () => renameGroup(o, id) },
    { label: allCollapsed ? tr('Expandir el grupo') : tr('Colapsar el grupo'), icon: allCollapsed ? 'plus' : 'minus', action: () => o.op(() => mem.forEach(m => { if (s.hasChildren(m)) s.update(m, { collapsed: !allCollapsed }); })) },
    { label: locked ? tr('Desbloquear el grupo') : tr('Bloquear el grupo'), icon: locked ? 'unlock' : 'lock', action: () => { o.op(() => mem.forEach(m => s.update(m, { extra: withEx(s.get(m), { lock: locked ? null : 1 }) }))); toast(locked ? tr('Desbloqueado') : tr('Bloqueado: no se puede editar, mover ni borrar')); } },
    { label: tr('Copiar enlace al grupo'), icon: 'link', action: () => navigator.clipboard.writeText(groupLink(o, mem[0])).then(() => toast(tr('Enlace copiado: pegalo en cualquier ítem'))) },
    o.app.isBookmarked(mem[0])
      ? { label: tr('Quitar de marcadores'), icon: 'star', action: () => o.app.removeBookmark(mem[0]) }
      : { label: tr('Agregar a marcadores'), icon: 'star', action: () => o.app.addBookmark(s.id, mem[0], { group: true }) },
    '-',
    { label: tr('Desagrupar'), icon: 'group', shortcut: 'Ctrl+Shift+G', action: () => ungroup(o, id) },
  ], rect, { side: 'left' });
}

/** Dibuja los corchetes de los grupos visibles (al borde derecho del documento). */
export function drawGroups(o) {
  const docEl = o.docEl;
  let layer = docEl.querySelector(':scope > .GroupLayer');
  const s = o.store;
  const groups = new Map();
  if (s) {
    for (const [id, el] of o.nodeEls) {
      const n = s.get(id);
      if (!n || !n.extra || !el.isConnected) continue;
      const g = ex(n).g;
      if (!g) continue;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(id);
    }
  }
  if (!groups.size) { if (layer) layer.remove(); return; }
  if (!layer) { layer = h('div', { class: 'GroupLayer', 'aria-hidden': 'true' }); docEl.append(layer); }
  layer.innerHTML = '';
  const base = docEl.getBoundingClientRect();
  for (const [, ids] of groups) {
    const els = ids.map(id => o.nodeEls.get(id)).filter(el => el && el.offsetParent !== null);
    if (!els.length) continue;
    let top = Infinity, bottom = -Infinity;
    for (const el of els) { const r = el.getBoundingClientRect(); top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); }
    const first = ids[0];
    const n = s.get(first);
    const e = ex(n);
    const c = e.gc ? `var(--g${e.gc})` : null;
    const locked = ids.every(id => ex(s.get(id)).lock);
    const br = h('div', { class: 'GroupBracket', 'data-group': first, style: { top: (top - base.top + 2) + 'px', height: Math.max(12, bottom - top - 4) + 'px', ...(c ? { '--gcol': c } : {}) } },
      h('span', { class: 'GroupBracket-label', title: tr('Opciones del grupo') }, locked ? h('span', { class: 'GroupBracket-lock', html: icons.lock }) : null, h('span', { text: e.gn || tr('GRUPO') })));
    layer.append(br);
  }
}

// ---------------- Contraseña en un ítem ----------------

function keys(app) { return (app.secKeys ||= new Map()); }

async function sealItem(o, id, k) {
  const s = o.store;
  const n = s.get(id);
  if (!n) return;
  const data = { content: n.content, note: n.note, children: s.children(id).map(c => pack(s, c)) };
  const sec = await seal(data, k);
  if (o.editing && (o.editing.id === id || s.isDescendant(o.editing.id, id))) o.exitEdit();
  o.op(() => {
    for (const c of s.children(id).slice()) s.remove(c);
    s.update(id, { content: '', note: '', collapsed: false, extra: withEx(n, { sec, open: null }) });
  });
  // deshacer no puede devolver el texto en claro
  s.undoStack.length = 0; s.redoStack.length = 0;
  keys(o.app).delete(id);
  if (o.editStart) o.editStart.delete(id);
  s.flush && s.flush();
}

export async function protectItem(o, id) {
  const n = o.store.get(id);
  if (!n || n.mirror) { toast(tr('Un espejo no se puede proteger con contraseña.')); return; }
  if (blocked(o, [id])) return;
  const pw = await askPassword({ title: tr('Proteger con contraseña'), confirm: true,
    warn: tr('El texto, la nota y los hijos se guardan cifrados. Si olvidás la contraseña no hay forma de recuperarlos.') });
  if (!pw) return;
  await sealItem(o, id, await newKey(pw));
  toast(tr('Protegido con contraseña'));
}

export async function openItem(o, id) {
  const s = o.store;
  const n = s.get(id);
  const sec = n && ex(n).sec;
  if (!sec) return;
  const pw = await askPassword({ title: tr('Abrir con la contraseña') });
  if (!pw) return;
  let r;
  try { r = await unseal(sec, pw); } catch { toast(tr('Contraseña incorrecta')); return; }
  o.op(() => {
    s.update(id, { content: r.obj.content || '', note: r.obj.note || '', extra: withEx(s.get(id), { sec: null, open: 1 }) });
    (r.obj.children || []).forEach((c, i) => unpack(s, id, i, c));
  });
  keys(o.app).set(id, { ...r.k, doc: s.id });
}

export async function closeItem(o, id) {
  const s = o.store;
  const n = s.get(id);
  if (!n || !ex(n).open) return;
  let k = keys(o.app).get(id);
  if (!k) {
    // quedó abierto de otra vez (la app se cerró sin volver a protegerlo)
    const pw = await askPassword({ title: tr('Volver a proteger'), confirm: true });
    if (!pw) return;
    k = await newKey(pw);
  }
  await sealItem(o, id, k);
}

export function removeItemPassword(o, id) {
  const s = o.store;
  o.op(() => s.update(id, { extra: withEx(s.get(id), { open: null }) }));
  keys(o.app).delete(id);
  toast(tr('Contraseña quitada'));
}

/** Vuelve a cerrar los ítems abiertos con contraseña de un documento (al salir de él). */
export async function sealOpenItems(app, store) {
  if (!store || !app.secKeys || !app.secKeys.size) return;
  const o = app.outline;
  for (const [id, k] of [...app.secKeys]) {
    if (k.doc !== store.id || !store.get(id)) continue;
    if (o.store !== store) { app.secKeys.delete(id); continue; }
    await sealItem(o, id, k);
  }
}

// ---------------- Documento: solo lectura y contraseña ----------------

function docKeys(app) { return (app.docKeys ||= new Map()); }

async function docNodes(app, d) {
  const st = app.stores.get(d.id);
  if (st) { await st.flush(); return st.snapshot(); }
  return api.loadDoc(d.id);
}

async function sealDoc(app, d, k) {
  if (app.store && app.store.id === d.id && app.outline.editing) app.outline.exitEdit();
  const nodes = await docNodes(app, d);
  const sec = await seal({ nodes }, k);
  d.extra = withEx(d, { sec, open: null });
  await api.saveDoc(d);
  await api.saveNodes(d.id, [], nodes.map(n => n.id));
  app.stores.delete(d.id);
  docKeys(app).delete(d.id);
}

export async function protectDoc(app, d) {
  const pw = await askPassword({ title: tr('Proteger el documento con contraseña'), confirm: true,
    warn: tr('Todo el documento se guarda cifrado: no aparece en búsquedas, tags ni tareas hasta que lo abras. Si olvidás la contraseña no hay forma de recuperarlo.') });
  if (!pw) return;
  const wasOpen = app.store && app.store.id === d.id;
  if (wasOpen) await sealOpenItems(app, app.store);
  await sealDoc(app, d, await newKey(pw));
  app.renderFiles && app.renderFiles();
  toast(tr('Documento protegido con contraseña'));
  if (wasOpen) { app.store = null; await app.openDoc(d.id); }
}

/** Al salir de un documento abierto con contraseña: se vuelve a cifrar. */
export async function resealDoc(app, d) {
  const k = d && docKeys(app).get(d.id);
  if (!k || !ex(d).open) return;
  await sealDoc(app, d, k);
  app.renderFiles && app.renderFiles();
}

export async function closeDocNow(app, d) {
  let k = docKeys(app).get(d.id);
  if (!k) {
    const pw = await askPassword({ title: tr('Volver a proteger'), confirm: true });
    if (!pw) return;
    k = await newKey(pw);
  }
  if (app.store && app.store.id === d.id) await sealOpenItems(app, app.store);
  await sealDoc(app, d, k);
  app.renderFiles && app.renderFiles();
  app.store = null;
  await app.openDoc(d.id);
}

export async function removeDocPassword(app, d) {
  d.extra = withEx(d, { open: null });
  await api.saveDoc(d);
  docKeys(app).delete(d.id);
  app.renderFiles && app.renderFiles();
  showDocBanner(app);
  toast(tr('Contraseña quitada'));
}

/** Pantalla para escribir la contraseña de un documento protegido. Resuelve true si se abrió. */
export function docGate(app, d) {
  return new Promise(resolve => {
    const e = document.querySelector('.EmptyState');
    app.docElVisible(false);
    e.classList.remove('u-hidden');
    e.innerHTML = '';
    const input = h('input', { class: 'Finder-input DocGate-input', type: 'password', placeholder: tr('Contraseña'), autocomplete: 'off' });
    const err = h('div', { class: 'Protect-err' });
    const go = async () => {
      if (!input.value) return;
      let r;
      try { r = await unseal(ex(d).sec, input.value); } catch { err.textContent = tr('Contraseña incorrecta'); input.select(); return; }
      await api.saveNodes(d.id, r.obj.nodes || [], []);
      d.extra = withEx(d, { sec: null, open: 1 });
      await api.saveDoc(d);
      docKeys(app).set(d.id, r.k);
      e.classList.add('u-hidden');
      app.renderFiles && app.renderFiles();
      resolve(true);
    };
    input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    e.append(h('div', { class: 'DocGate' },
      h('span', { class: 'DocGate-icon', html: icons.lock }),
      h('div', { class: 'DocGate-title', text: d.title || tr('Sin título') }),
      h('div', { class: 'DocGate-sub', text: tr('Este documento está protegido con contraseña.') }),
      input,
      h('button', { class: 'Btn is-primary', text: tr('Abrir'), onclick: go }),
      err));
    app.updateTitle && app.updateTitle();
    setTimeout(() => input.focus(), 0);
  });
}

/** Aviso arriba del documento: solo lectura, o abierto con contraseña. */
export function showDocBanner(app) {
  const docEl = document.querySelector('.Document');
  if (!docEl) return;
  let b = document.querySelector('.DocBanner');
  const d = app.store && app.store.doc;
  const e = d ? ex(d) : {};
  if (!d || (!e.lock && !e.open)) { if (b) b.remove(); docEl.classList.remove('is-readonly'); return; }
  if (!b) { b = h('div', { class: 'DocBanner' }); docEl.parentElement.insertBefore(b, docEl); }
  b.innerHTML = '';
  docEl.classList.toggle('is-readonly', !!e.lock);
  if (e.lock) {
    b.append(h('span', { class: 'DocBanner-icon', html: icons.lock }), h('span', { text: tr('Solo lectura: se puede leer, buscar y citar, pero no cambiar.') }),
      h('button', { class: 'Btn', text: tr('Desbloquear'), onclick: () => setDocLock(app, d, false).then(() => showDocBanner(app)) }));
  } else if (e.open) {
    const known = docKeys(app).has(d.id);
    b.append(h('span', { class: 'DocBanner-icon', html: icons.key }),
      h('span', { text: known ? tr('Abierto con su contraseña: se vuelve a cifrar al salir del documento.') : tr('Este documento quedó abierto (la app se cerró sin volver a protegerlo).') }),
      h('button', { class: 'Btn', text: known ? tr('Cerrar ahora') : tr('Volver a proteger'), onclick: () => closeDocNow(app, d) }));
  }
}

/** Opciones del documento para el menú del panel de archivos. */
export function docMenuItems(app, d) {
  const e = ex(d);
  return [
    e.lock ? { label: tr('Desbloquear documento'), icon: 'unlock', action: () => setDocLock(app, d, false).then(() => showDocBanner(app)) }
      : { label: tr('Bloquear documento (solo lectura)'), icon: 'lock', disabled: !!e.sec, action: () => setDocLock(app, d, true).then(() => showDocBanner(app)) },
    e.sec ? null
      : e.open ? { label: tr('Quitar la contraseña'), icon: 'key', action: () => removeDocPassword(app, d) }
      : { label: tr('Proteger con contraseña…'), icon: 'key', action: () => protectDoc(app, d) },
  ];
}
