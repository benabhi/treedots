// Páginas que ocupan el área principal en lugar del documento: la página de un tag (@persona o
// #tema) y, desde chrono.js, la cronología. Se cierran al abrir un documento o con "Volver".
import { api } from './api.js';
import { h, promptDialog, toast } from './ui.js';
import { icons } from './icons.js';
import { render, plain, extractTags, tagSymClass, tagTypeOf, tagSymbols, todoPrefix, mdHeading } from './markup.js';
import { citaLabel } from './reader.js';
import { t as tr } from './i18n.js';
import { relationsSection } from './relations.js';

/** Muestra `el` en el área principal (oculta el documento). */
export function showPage(app, el) {
  closePage(app, false);
  if (app.outline && app.outline.editing) app.outline.exitEdit();
  const main = document.getElementById('main');
  main.classList.add('is-page');
  main.append(el);
  main.scrollTop = 0;
  app.page = el;
  if (!app.pageKeys) {
    app.pageKeys = true;
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !app.page || document.querySelector('#layer .Modal-backdrop, .Popup')) return;
      if (e.target.closest && e.target.closest('textarea, input')) { e.target.blur(); return; }
      closePage(app);
    });
  }
}

/** Cierra la página y vuelve al documento (si `back`). */
export function closePage(app, back = true) {
  if (!app.page) return;
  app.page.remove();
  app.page = null;
  document.getElementById('main').classList.remove('is-page');
  if (back && app.outline && app.store) app.outline.renderAll();
}

/** Encabezado común: "← Volver al documento" + título. */
export function pageHeader(app, kicker, title, extra) {
  return h('div', { class: 'Page-head' },
    h('button', { class: 'Page-back', text: '← ' + (app.store ? tr('Volver a {0}', app.store.doc.title || tr('Sin título')) : tr('Volver')), onclick: () => closePage(app) }),
    h('div', { class: 'Page-kicker', text: kicker }),
    h('h1', { class: 'Page-title', text: title }),
    extra || null);
}

// enlace a la página o capítulo del libro, en el ítem o en su padre
const PAGE_LINK = /\[((?:p\.|cap\.)[^\]]*)\]\((treedots:\/\/(?:pdf|epub)\/[^)]+)\)/;
const IS_CITA = /\]\(treedots:\/\/(?:pdf|epub)\//;

/** Nodos de un documento (del documento abierto si está cargado, si no de la base). */
async function docNodes(app, docId) {
  const st = app.stores.get(docId);
  if (st) return st.nodes;
  const m = new Map();
  for (const n of await api.loadDoc(docId)) m.set(n.id, n);
  return m;
}

// ---------------- Alias: @trancos = @aragorn ----------------

/** Nombre principal de un tag (si es alias de otro). */
export function canonTag(app, t) {
  const al = app.settings.tagAliases || {};
  t = t.toLowerCase();
  // alias de Configuración o escritos en el texto ("@Eru=Ilúvatar")
  return al[t] || (app.textAliases && app.textAliases.get(t)) || t;
}

/** El tag principal y todos sus alias. */
export function tagNames(app, tag) {
  const al = app.settings.tagAliases || {};
  const c = canonTag(app, tag);
  const fromText = app.textAliases ? [...app.textAliases].filter(([, v]) => v === c).map(([k]) => k) : [];
  return [...new Set([c, ...Object.keys(al).filter(k => al[k] === c), ...fromText])];
}

export function addAlias(app, tag, alias) {
  alias = alias.trim().toLowerCase();
  if (!new RegExp('^' + tagSymClass() + '[\\p{L}_][\\p{L}\\p{N}_\\-.\\/]*$', 'u').test(alias)) return tr('Un alias empieza con uno de estos símbolos: {0} (sin espacios).', [...tagSymbols()].join(' '));
  const c = canonTag(app, tag);
  if (alias === c) return tr('Ese es el mismo tag.');
  const al = { ...(app.settings.tagAliases || {}) };
  // si el alias era principal de otros, sus alias pasan a este
  for (const k of Object.keys(al)) if (al[k] === alias) al[k] = c;
  al[alias] = c;
  app.setSetting('tagAliases', al);
  // juntar las descripciones
  const notes = { ...(app.settings.tagNotes || {}) };
  if (notes[alias] && !notes[c]) { notes[c] = notes[alias]; delete notes[alias]; app.setSetting('tagNotes', notes); }
  return null;
}

export function removeAlias(app, alias) {
  const al = { ...(app.settings.tagAliases || {}) };
  delete al[alias];
  app.setSetting('tagAliases', al);
}

/** Busca las menciones de un tag (y de sus alias) en todos los documentos. */
export async function tagMentions(app, tag) {
  if (app.store) await app.store.flush();
  const names = tagNames(app, tag);
  const seen = new Set();
  const hits = [];
  for (const nm of names) {
    for (const r of await api.searchMany(nm)) {
      const k = r.doc_id + '/' + r.node_id;
      if (seen.has(k)) continue;
      const m = new Map(); extractTags(r.content, m); extractTags(r.note, m);
      if (names.some(x => m.has(x))) { seen.add(k); hits.push(r); }
    }
  }
  // en el orden de los documentos
  const order = new Map(app.docs.map((d, i) => [d.id, i]));
  hits.sort((a, b) => (order.get(a.doc_id) ?? 1e9) - (order.get(b.doc_id) ?? 1e9));
  const nodesBy = new Map();
  for (const d of new Set(hits.map(r => r.doc_id))) nodesBy.set(d, await docNodes(app, d));
  const related = new Map();
  const out = hits.map((r) => {
    const nodes = nodesBy.get(r.doc_id);
    const n = nodes.get(r.node_id);
    const parent = n && nodes.get(n.parent_id);
    const own = r.content.match(PAGE_LINK) || r.note.match(PAGE_LINK);
    const up = parent && (parent.content.match(PAGE_LINK));
    const cita = IS_CITA.test(r.content);
    // las notas debajo de un resaltado son "mis notas" sobre esa cita
    const link = own || up;
    const tags = new Map(); extractTags(r.content, tags); extractTags(r.note, tags);
    if (parent) extractTags(parent.content, tags);
    for (const t0 of new Set([...tags.keys()].map(x => canonTag(app, x)))) if (t0 !== names[0]) related.set(t0, (related.get(t0) || 0) + 1);
    return { doc: r.doc_id, docTitle: r.doc_title, node: r.node_id, content: r.content, note: r.note, cita,
      todo: !!todoPrefix(mdHeading(r.content || '')[1]) || (r.checkbox && !r.checked),
      context: parent ? (IS_CITA.test(parent.content) ? citaLabel(parent.content) : plain(parent.content)) : '',
      pageLabel: link ? link[1] : '', pageHref: link ? link[2] : '' };
  });
  return { mentions: out, related: [...related.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12) };
}

/** Página de un tag: descripción propia, menciones por documento, filtros y tags relacionados. */
export async function openTagPage(app, tag) {
  await app.allTags?.().catch(() => {}); // alias escritos en el texto ("@Eru=Ilúvatar") al día
  tag = canonTag(app, tag);
  const person = tag.startsWith('@');
  const notes = app.settings.tagNotes || {};
  const { mentions, related } = await tagMentions(app, tag);
  const docs = new Set(mentions.map(m => m.doc));
  const desc = h('textarea', { class: 'TagPage-desc', rows: 1, spellcheck: 'true',
    placeholder: person ? tr('¿Quién es? Escribí una descripción…') : tr('¿Qué es? Escribí una descripción…') });
  desc.value = notes[tag] || '';
  // una descripción larga se ve recortada (unas 5 líneas) con "Ver más"; al editarla se ve entera
  const CAP = 5 * 21 + 14;
  let open = false;
  const more = h('button', { class: 'TagPage-more u-hidden', onclick: () => { open = !open; grow(); } });
  const grow = () => {
    desc.style.height = 'auto';
    const full = desc.scrollHeight, long = full > CAP + 6;
    const clamp = long && !open && document.activeElement !== desc;
    desc.style.height = (clamp ? CAP : full) + 'px';
    desc.classList.toggle('is-clamped', clamp);
    more.classList.toggle('u-hidden', !long || document.activeElement === desc);
    more.textContent = open ? tr('Ver menos') : tr('Ver más');
  };
  desc.addEventListener('input', grow);
  desc.addEventListener('focus', grow);
  desc.addEventListener('blur', () => setTimeout(grow, 0));
  desc.addEventListener('change', () => {
    const all = { ...(app.settings.tagNotes || {}) };
    if (desc.value.trim()) all[tag] = desc.value.trim(); else delete all[tag];
    app.setSetting('tagNotes', all);
  });
  let filter = 'all';
  const list = h('div', { class: 'TagPage-list' });
  const fbtn = (key, label) => h('button', { class: 'TagPage-filter' + (key === filter ? ' is-active' : ''), 'data-f': key, text: label, onclick: (e) => {
    filter = key;
    e.target.parentElement.querySelectorAll('.TagPage-filter').forEach(b => b.classList.toggle('is-active', b.dataset.f === key));
    draw();
  } });
  const ctx = { ...(app.outline ? app.outline.imageCtx() : {}), todo: true };
  const draw = () => {
    list.textContent = '';
    const vis = mentions.filter(m => filter === 'all' || (filter === 'todo' ? m.todo : filter === 'citas' ? m.cita : !m.cita));
    if (!vis.length) { list.append(h('div', { class: 'Page-empty', text: mentions.length ? tr('No hay menciones con este filtro.') : tr('Este tag ya no aparece en ningún ítem.') })); return; }
    let doc = null;
    for (const m of vis) {
      if (m.doc !== doc) { doc = m.doc; list.append(h('div', { class: 'TagPage-doc', html: icons.doc + `<span>${esc(m.docTitle || tr('Sin título'))}</span>` })); }
      const row = h('div', { class: 'TagPage-item' + (m.cita ? ' is-cita' : ''), onclick: (e) => {
        if (e.target.closest('a, .TagPage-page')) return;
        const tg = e.target.closest('.node-tag');
        if (tg) { openTagPage(app, tg.dataset.tag); return; }
        app.goTo(m.doc, m.node);
      } },
      m.context ? h('div', { class: 'TagPage-context', text: '↳ ' + m.context }) : null,
      h('div', { class: 'TagPage-text', html: render(m.cita ? m.content.replace(PAGE_LINK, '').trim() : m.content, ctx) }),
      m.note ? h('div', { class: 'TagPage-note', html: render(m.note, ctx) }) : null,
      m.pageLabel ? h('span', { class: 'TagPage-page', text: m.pageLabel, title: tr('Abrir en el libro'), onclick: () => app.openLink(m.pageHref) }) : null);
      for (const nm of tagNames(app, tag)) row.querySelectorAll(`.node-tag[data-tag="${CSS.escape(nm)}"]`).forEach(x => x.classList.add('is-self'));
      list.append(row);
    }
  };
  const nCitas = mentions.filter(m => m.cita).length;
  const relBox = h('div', { class: 'TagPage-relBox' });
  relationsSection(app, tag, (t) => openTagPage(app, t)).then(sec => { if (sec) relBox.append(sec); }).catch(e => console.error(e));
  const page = h('div', { class: 'Page TagPage', 'data-tag': tag },
    pageHeader(app, tagTypeOf(tag) ? tr(tagTypeOf(tag).name) : tr('Tag'), tag,
      h('div', { class: 'Page-sub', text: mentions.length === 1 ? tr('1 mención en 1 documento') : docs.size === 1 ? tr('{0} menciones en 1 documento', mentions.length) : tr('{0} menciones en {1} documentos', mentions.length, docs.size) })),
    desc, more,
    aliasRow(app, tag),
    relBox,
    h('div', { class: 'TagPage-bar' },
      fbtn('all', tr('Todos ({0})', mentions.length)), fbtn('citas', tr('Solo citas ({0})', nCitas)), fbtn('notes', tr('Solo mis notas ({0})', mentions.length - nCitas)),
      mentions.some(m => m.todo) ? fbtn('todo', tr('Para hacer ({0})', mentions.filter(m => m.todo).length)) : null,
      h('span', { class: 'FindBar-spacer' }),
      app.store ? h('button', { class: 'TagPage-filter', text: tr('Filtrar este documento'), onclick: () => { closePage(app); app.outline.openSearch(tag); } }) : null),
    list,
    related.length ? h('div', { class: 'TagPage-related' }, h('div', { class: 'TagPage-relTitle', text: tr('Tags relacionados') }),
      ...related.map(([t, n]) => h('span', { class: 'TagPage-rel', title: tr('Aparecen juntos {0} veces', n), onclick: () => openTagPage(app, t) }, h('span', { text: t }), h('small', { text: n })))) : null);
  showPage(app, page);
  grow();
  draw();
}

function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/** "Otros nombres: @trancos ×  + Agregar" */
function aliasRow(app, tag) {
  const names = tagNames(app, tag).slice(1);
  const add = h('button', { class: 'TagPage-addAlias', text: tr('+ Otro nombre'), title: tr('Por ejemplo @trancos para @aragorn: sus menciones se juntan acá'), onclick: async () => {
    const v = await promptDialog(tr('Otro nombre para {0}', tag), tag[0], tag[0] + (tag[0] === '@' ? 'trancos' : 'otro_nombre'));
    if (!v) return;
    const err = addAlias(app, tag, v);
    if (err) { toast(err); return; }
    openTagPage(app, tag);
  } });
  return h('div', { class: 'TagPage-aliases' }, h('span', { class: 'TagPage-aliasLabel', text: tr('Otros nombres:') }),
    ...names.map(a => (app.settings.tagAliases || {})[a]
      ? h('span', { class: 'TagPage-alias' }, h('span', { text: a }),
        h('span', { class: 'TagPage-aliasX', text: '×', title: tr('Quitar este alias'), onclick: () => { removeAlias(app, a); openTagPage(app, tag); } }))
      // escrito en el texto: se quita borrando el "=Nombre" del ítem
      : h('span', { class: 'TagPage-alias is-text', title: tr('Escrito en el texto ({0}=Nombre). Se quita borrándolo del ítem.', tag) }, h('span', { text: a }))),
    add);
}
