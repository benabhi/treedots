// Cambios de texto en toda la base: actualizar los enlaces a un documento renombrado y renombrar
// un tag en todos los ítems y notas (también en documentos cerrados).
import { api } from './api.js';
import { t as tr } from './i18n.js';
import { toast, promptDialog, confirmDialog } from './ui.js';
import { tagSymClass } from './markup.js';
import { canonTag } from './tagpage.js';

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\\/-]/g, '\\$&');

/**
 * Aplica `fn` al texto y la nota de los ítems que devuelve la búsqueda `query`, en todos los
 * documentos. Los documentos abiertos se cambian en memoria (y se guardan solos); los cerrados, en
 * la base. Devuelve cuántos ítems cambiaron.
 */
export async function replaceEverywhere(app, query, fn) {
  await Promise.all([...app.stores.values()].map(st => st.flush()));
  const hits = await api.searchMany(query);
  const byDoc = new Map();
  for (const h of hits) {
    if (!byDoc.has(h.doc_id)) byDoc.set(h.doc_id, new Set());
    byDoc.get(h.doc_id).add(h.node_id);
  }
  let count = 0;
  for (const [docId, ids] of byDoc) {
    const st = app.stores.get(docId);
    if (st) {
      for (const id of ids) {
        const n = st.get(id);
        if (!n) continue;
        const content = fn(n.content || ''), note = fn(n.note || '');
        if (content !== (n.content || '') || note !== (n.note || '')) { st.update(id, { content, note }); count++; }
      }
      continue;
    }
    const nodes = await api.loadDoc(docId);
    const ups = [];
    for (const n of nodes) {
      if (!ids.has(n.id)) continue;
      const content = fn(n.content || ''), note = fn(n.note || '');
      if (content !== (n.content || '') || note !== (n.note || '')) ups.push({ ...n, content, note, modified: Date.now() });
    }
    if (ups.length) await api.saveNodes(docId, ups, []);
    count += ups.length;
  }
  await Promise.all([...app.stores.values()].map(st => st.flush()));
  app.tagCache = null; app.linkCache = null; app.relCache = null;
  if (count && app.outline && app.store) app.outline.renderAll();
  return count;
}

/** Enlaces `[Título viejo](treedots://doc/ID)` pasan a mostrar el título nuevo. Los que tienen otro texto quedan igual. */
export async function updateDocLinks(app, id, from, to) {
  if (!from || from === to) return 0;
  const url = '(treedots://doc/' + id + ')';
  const old = '[' + from + ']' + url;
  const now = '[' + (to || tr('Sin título')) + ']' + url;
  const n = await replaceEverywhere(app, 'treedots://doc/' + id, (s) => s.split(old).join(now));
  if (n) toast(n === 1 ? tr('Se actualizó 1 enlace al documento') : tr('Se actualizaron {0} enlaces al documento', n));
  return n;
}

/** Expresión que encuentra un tag entero (no `@Ana` dentro de `@Anabel`), sin importar mayúsculas. */
export function tagMatcher(tag) {
  return new RegExp(`(^|[\\s(\\[,;])${reEsc(tag)}(?![\\p{L}\\p{N}_]|[\\-.\\/][\\p{L}\\p{N}_])`, 'giu');
}

/** Un tag válido: símbolo de tag y después una letra (como en el texto). */
export function validTag(t) {
  return new RegExp(`^${tagSymClass()}[\\p{L}_]([\\p{L}\\p{N}_\\-.\\/]*[\\p{L}\\p{N}_])?$`, 'u').test(t);
}

/** "Renombrar…" desde el menú del tag: cambia todas las menciones, la descripción y los alias. */
export async function renameTag(app, tag) {
  const from = canonTag(app, tag);
  let v = await promptDialog(tr('Renombrar {0} en toda la base', from), from);
  if (v === null || v === undefined) return;
  v = v.trim();
  if (!v || v.toLowerCase() === from) return;
  if (!validTag(v)) { toast(tr('"{0}" no es un tag: tiene que empezar con un símbolo de tag y una letra', v), 4000); return; }
  const to = v.toLowerCase();
  const exists = to !== from && (await app.allTags?.())?.has?.(to);
  if (exists && !await confirmDialog(tr('{0} ya existe. ¿Unir {1} con {0}?', v, from), { okLabel: tr('Unir') })) return;
  // solo el nombre principal: los alias siguen siendo alias (apuntando al nombre nuevo)
  const re = tagMatcher(from);
  const n = await replaceEverywhere(app, from, (s) => s.replace(re, (_, pre) => pre + v));
  const notes = { ...(app.settings.tagNotes || {}) };
  if (notes[from]) { if (!notes[to]) notes[to] = notes[from]; delete notes[from]; app.setSetting('tagNotes', notes); }
  const al = { ...(app.settings.tagAliases || {}) };
  let alChanged = false;
  for (const k of Object.keys(al)) if (al[k] === from) { al[k] = to; alChanged = true; }
  if (al[to]) { delete al[to]; alChanged = true; }
  if (alChanged) app.setSetting('tagAliases', al);
  app.tagCache = null; app.relCache = null;
  app.applyTagTypes?.();
  if (app.outline && app.store) app.outline.renderAll();
  if (app.settings.paneOpen && app.settings.pane === 'tags') app.renderTags();
  toast(n === 1 ? tr('{0} → {1} en 1 ítem', from, v) : tr('{0} → {1} en {2} ítems', from, v, n), 3000);
  if (document.querySelector('#main.is-page')) app.openTagPage(to);
}
