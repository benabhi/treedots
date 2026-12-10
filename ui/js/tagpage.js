// Páginas que ocupan el área principal en lugar del documento: la página de un tag (@persona o
// #tema) y, desde chrono.js, la cronología. Se cierran al abrir un documento o con "Volver".
import { api } from './api.js';
import { h } from './ui.js';
import { icons } from './icons.js';
import { render, plain, extractTags } from './markup.js';
import { citaLabel } from './reader.js';
import { t as tr } from './i18n.js';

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

/** Busca las menciones de un tag en todos los documentos. */
export async function tagMentions(app, tag) {
  if (app.store) await app.store.flush();
  const hits = (await api.search(tag)).filter(r => {
    const m = new Map(); extractTags(r.content, m); extractTags(r.note, m);
    return m.has(tag);
  });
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
    for (const t of tags.keys()) if (t !== tag) related.set(t, (related.get(t) || 0) + 1);
    return { doc: r.doc_id, docTitle: r.doc_title, node: r.node_id, content: r.content, note: r.note, cita,
      context: parent ? (IS_CITA.test(parent.content) ? citaLabel(parent.content) : plain(parent.content)) : '',
      pageLabel: link ? link[1] : '', pageHref: link ? link[2] : '' };
  });
  return { mentions: out, related: [...related.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12) };
}

/** Página de un tag: descripción propia, menciones por documento, filtros y tags relacionados. */
export async function openTagPage(app, tag) {
  tag = tag.toLowerCase();
  const person = tag.startsWith('@');
  const notes = app.settings.tagNotes || {};
  const { mentions, related } = await tagMentions(app, tag);
  const docs = new Set(mentions.map(m => m.doc));
  const desc = h('textarea', { class: 'TagPage-desc', rows: 1, spellcheck: 'true',
    placeholder: person ? tr('¿Quién es? Escribí una descripción…') : tr('¿Qué es? Escribí una descripción…') });
  desc.value = notes[tag] || '';
  const grow = () => { desc.style.height = 'auto'; desc.style.height = desc.scrollHeight + 'px'; };
  desc.addEventListener('input', grow);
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
  const ctx = app.outline ? app.outline.imageCtx() : {};
  const draw = () => {
    list.textContent = '';
    const vis = mentions.filter(m => filter === 'all' || (filter === 'citas' ? m.cita : !m.cita));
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
      row.querySelectorAll(`.node-tag[data-tag="${CSS.escape(tag)}"]`).forEach(x => x.classList.add('is-self'));
      list.append(row);
    }
  };
  const nCitas = mentions.filter(m => m.cita).length;
  const page = h('div', { class: 'Page TagPage', 'data-tag': tag },
    pageHeader(app, person ? tr('Persona') : tr('Tema o lugar'), tag,
      h('div', { class: 'Page-sub', text: tr('{0} menciones en {1} documentos', mentions.length, docs.size) })),
    desc,
    h('div', { class: 'TagPage-bar' },
      fbtn('all', tr('Todos ({0})', mentions.length)), fbtn('citas', tr('Solo citas ({0})', nCitas)), fbtn('notes', tr('Solo mis notas ({0})', mentions.length - nCitas)),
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
