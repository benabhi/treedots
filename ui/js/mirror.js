// Espejos de ítems: el mismo ítem en varios lugares (aunque sean otros documentos).
// Comparten texto, nota, tilde, checkbox, color y título; los hijos y el plegado son de cada lugar.
// En la base, los ítems de un espejo tienen el mismo valor en la columna `mirror`; al guardar uno,
// la base actualiza los demás (también los de documentos que no están abiertos).
import { api } from './api.js';
import { DocStore, MIRROR_FIELDS, uid } from './store.js';
import { toast, showMenu } from './ui.js';
import { plain, mdHeading } from './markup.js';
import { t as tr } from './i18n.js';

export function installMirrors(app) {
  let pending = null;
  DocStore.onMirror = (src, id, group, shared) => {
    const touched = [];
    DocStore.syncing = true;
    try {
      for (const st of app.stores.values()) {
        for (const [nid, n] of st.nodes) {
          if (n.mirror === group && !(st === src && nid === id) && st.update(nid, shared)) touched.push([st, nid]);
        }
      }
    } finally { DocStore.syncing = false; }
    // redibujar los otros lugares visibles del documento abierto (en tanda, una vez por cuadro)
    const here = touched.filter(([st]) => st === app.store).map(([, nid]) => nid);
    if (!here.length) return;
    if (!pending) {
      pending = new Set();
      requestAnimationFrame(() => {
        const ids = pending; pending = null;
        const out = app.outline;
        for (const nid of ids) {
          const el = out.nodeEls.get(nid);
          if (el && el.isConnected && out.store && out.store.get(nid)) out.rerenderNode(nid);
        }
      });
    }
    here.forEach(x => pending.add(x));
  };
}

/** Ítem sobre el que actúan los atajos: el que se edita o el primero seleccionado. */
export function currentItem(app) {
  const out = app.outline;
  if (!app.store || !out) return null;
  const id = (out.editing && out.editing.id) || (out.selection && out.selection[0]) || null;
  return id && id !== app.store.id ? id : null;
}

export function copyMirror(app, id) {
  if (!id || !app.store || !app.store.get(id)) return false;
  app.mirrorClip = { doc: app.store.id, id };
  toast(tr('Copiado como espejo. Usá "Pegar espejo aquí" en otro lugar.'), 2600);
}

export function canPasteMirror(app) {
  const c = app.mirrorClip;
  const st = c && app.stores.get(c.doc);
  return !!(st && st.get(c.id));
}

/** Pega el espejo copiado debajo de `targetId` (como hermano), o como hijo si es la raíz del zoom. */
export function pasteMirror(app, targetId) {
  const out = app.outline, s = app.store;
  if (!s) return false;
  if (!canPasteMirror(app)) { toast(tr('Primero copiá un ítem como espejo (menú del ítem).')); return; }
  const src = app.stores.get(app.mirrorClip.doc);
  const n = src.get(app.mirrorClip.id);
  const group = n.mirror || uid();
  let created = null;
  out.op(() => {
    if (!n.mirror) src.update(n.id, { mirror: group });
    const asChild = !targetId || targetId === out.rootId || targetId === s.id;
    const pid = asChild ? (targetId && targetId !== s.id ? targetId : s.id) : s.parentOf(targetId);
    const idx = asChild ? s.children(pid).length : s.indexOf(targetId) + 1;
    const fields = { mirror: group };
    for (const f of MIRROR_FIELDS) fields[f] = n[f];
    created = s.create(pid, idx, fields);
  });
  if (src !== s) src.scheduleSave();
  if (created) {
    const self = out.selfOf(created.id);
    if (self) { self.scrollIntoView({ block: 'nearest' }); self.animate([{ background: 'var(--select)' }, { background: 'transparent' }], { duration: 1000 }); }
    out.selectOnly && out.selectOnly(created.id);
  }
  toast(tr('Espejo creado'));
}

export function unlinkMirror(app, id) {
  const out = app.outline, s = app.store;
  if (!s || !s.get(id) || !s.get(id).mirror) return;
  out.op(() => s.update(id, { mirror: '' }));
  out.rerenderNode(id);
  toast(tr('Ya no es un espejo: quedó como copia común.'));
}

/** Menú con los otros lugares del espejo. */
export async function showMirrorPlaces(app, id, rect) {
  const s = app.store;
  const n = s && s.get(id);
  if (!n || !n.mirror) return;
  await Promise.all([...app.stores.values()].map(st => st.flush()));
  const places = (await api.mirrorPlaces(n.mirror)).filter(([nid]) => nid !== id);
  if (!places.length) {
    showMenu([
      { label: tr('No quedan otros lugares'), disabled: true },
      { label: tr('Desvincular espejo'), icon: 'copy', action: () => unlinkMirror(app, id) },
    ], rect, { side: 'left' });
    return;
  }
  const items = places.map(([nid, docId]) => {
    const d = app.docs.find(x => x.id === docId);
    const st = app.stores.get(docId);
    let where = '';
    if (st && st.get(nid)) {
      const anc = st.ancestors(nid).map(a => plain(mdHeading(st.get(a).content)[1]).trim()).filter(Boolean);
      if (anc.length) where = ' › ' + anc.slice(-2).join(' › ');
    }
    const title = (d && d.title) || tr('Sin título');
    return { label: (title + where).slice(0, 90), icon: 'doc', action: () => app.goTo(docId, nid) };
  });
  showMenu(items, rect, { side: 'left' });
}
