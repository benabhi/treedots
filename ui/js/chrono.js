// Fechas de la cronología (!!(1810), !!(300 a.C.), !!(T.E. 3018)): todas las fechas de todos los
// documentos en una línea de tiempo, ordenadas por era (en el orden de Configuración) y año.
import { api } from './api.js';
import { h, promptDialog, toast } from './ui.js';
import { render, extractTags } from './markup.js';
import { showPage, pageHeader, canonTag } from './tagpage.js';
import { t as tr } from './i18n.js';

export const BOOK_DATE = /!!\(([^()\n]*[0-9A-Za-zÀ-ÿ][^()\n]*)\)/g;

/** Eras configuradas, en orden (setting bookEras: "E.A., S.E., T.E., C.E."). */
export function eraList(app) {
  return (app.settings.bookEras || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
}

const normEra = (s) => s.toLowerCase().replace(/[\s.]/g, '');

/** Separa "T.E. 3018-03-25" en { era: 'T.E.', year: 3018, rest: [3, 25] }. */
export function parseBookDate(s) {
  const m = /^(.*?)(-?\d+)(.*)$/.exec(s.trim());
  // solo una era o un período: "Primera Edad" va al principio de esa era
  if (!m) return s.trim() ? { era: s.trim(), year: null, rest: [] } : null;
  let era = m[1].trim(), rest = m[3];
  // la era también puede ir al final: "3018 T.E."
  const tail = /^\s*([^\d\-/.:\s][^\d]*)$/.exec(rest);
  if (!era && tail) { era = tail[1].trim(); rest = ''; }
  return { era, year: parseInt(m[2], 10), rest: (rest.match(/\d+/g) || []).map(Number) };
}

/** Eras que cuentan hacia atrás (antes de Cristo / de la era común): 300 a.C. va antes que 100 a.C. */
const BACKWARD = /^(ac|aC|adec|aec|bc|bce|avjc|vchr|ac)$/i;
const isBackward = (era) => !!era && BACKWARD.test(normEra(era).replace(/[^a-z]/g, ''));

/** Clave de orden: [índice de era, año, resto...]. Las eras desconocidas van al final, por nombre. */
export function dateKey(app, d) {
  const eras = eraList(app).map(normEra);
  const i = d.era ? eras.indexOf(normEra(d.era)) : -1;
  const back = isBackward(d.era);
  // sin eras configuradas, "a.C." igual va antes que cualquier año normal
  const slot = eras.length ? (i >= 0 ? i : (d.era && !back ? eras.length : -1)) : 0;
  const year = d.year == null ? -Infinity : (back ? -d.year : d.year);
  return [slot, year, ...(back ? d.rest.map(x => -x) : d.rest)];
}

function cmp(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? -Infinity, y = b[i] ?? -Infinity;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Todas las fechas de la cronología en todos los documentos. */
export async function bookDates(app) {
  if (app.store) await app.store.flush();
  const out = [];
  for (const r of await api.search('!!(', true)) {
    for (const field of ['content', 'note']) {
      for (const m of (r[field] || '').matchAll(BOOK_DATE)) {
        const d = parseBookDate(m[1]);
        if (!d) continue;
        const tags = new Map(); extractTags(r.content, tags); extractTags(r.note, tags);
        out.push({ ...d, raw: m[1].trim(), doc: r.doc_id, docTitle: r.doc_title, node: r.node_id,
          text: r.content.replace(BOOK_DATE, '').replace(/\s{2,}/g, ' ').trim(), note: field === 'note' ? r.note : '', tags: [...new Set([...tags.keys()].map(t => canonTag(app, t)))] });
      }
    }
  }
  const eraNames = new Map();
  for (const e of out) { e.key = dateKey(app, e); if (e.era) eraNames.set(normEra(e.era), e.era); }
  out.sort((a, b) => cmp(a.key, b.key) || a.docTitle.localeCompare(b.docTitle));
  return out;
}

/** Abre la cronología (opcionalmente en una fecha: "T.E. 3018"). */
export async function openChronology(app, at = null, { doc = '', tag = '' } = {}) {
  const all = await bookDates(app);
  const state = { doc, tag };
  const docSel = h('select', { class: 'Chrono-sel' }, h('option', { value: '', text: tr('Todos los documentos') }),
    ...[...new Map(all.map(e => [e.doc, e.docTitle])).entries()].map(([id, t]) => h('option', { value: id, text: t || tr('Sin título') })));
  const tagSel = h('select', { class: 'Chrono-sel' }, h('option', { value: '', text: tr('Todos los tags') }),
    ...[...new Set(all.flatMap(e => e.tags))].sort().map(t => h('option', { value: t, text: t })));
  docSel.value = doc; tagSel.value = tag;
  const list = h('div', { class: 'Chrono-list' });
  const ctx = { ...(app.outline ? app.outline.imageCtx() : {}), todo: true };
  const eras = eraList(app);
  const draw = () => {
    list.textContent = '';
    const vis = all.filter(e => (!state.doc || e.doc === state.doc) && (!state.tag || e.tags.includes(state.tag)));
    if (!vis.length) {
      list.append(h('div', { class: 'Page-empty', html: all.length ? tr('No hay fechas con este filtro.')
        : tr('Todavía no hay fechas en la cronología. Escribí una en un ítem, como <code>!!(1810)</code>, <code>!!(2024-03-15)</code> o <code>!!(Año 3)</code>, o usá “Fecha en la cronología…” en su menú.') }));
      return;
    }
    let era = null;
    for (const e of vis) {
      const ek = e.era ? normEra(e.era) : '';
      if (eras.length && ek !== era) { era = ek; list.append(h('div', { class: 'Chrono-era', text: e.era || tr('Sin era') })); }
      list.append(h('div', { class: 'Chrono-item', 'data-bd': e.raw, onclick: (ev) => {
        if (ev.target.closest('.node-link')) { app.openLink(ev.target.closest('.node-link').dataset.href); return; }
        const tg = ev.target.closest('.node-tag');
        if (tg) { app.openTagPage(tg.dataset.tag); return; }
        app.goTo(e.doc, e.node);
      } },
      h('div', { class: 'Chrono-date', text: e.raw }),
      h('div', { class: 'Chrono-dot' }),
      h('div', { class: 'Chrono-body' },
        h('div', { class: 'Chrono-text', html: render(e.text, ctx) || '…' }),
        e.note ? h('div', { class: 'TagPage-note', html: render(e.note.replace(BOOK_DATE, '$1'), { ...ctx, todo: false }) }) : null,
        h('small', { class: 'Chrono-doc', text: e.docTitle || tr('Sin título') }))));
    }
  };
  docSel.addEventListener('change', () => { state.doc = docSel.value; draw(); });
  tagSel.addEventListener('change', () => { state.tag = tagSel.value; draw(); });
  const page = h('div', { class: 'Page Chrono' },
    pageHeader(app, tr('Línea de tiempo'), tr('Cronología'),
      h('div', { class: 'Page-sub', text: (all.length === 1 ? tr('1 fecha') : tr('{0} fechas', all.length)) })),
    h('div', { class: 'TagPage-bar' }, docSel, tagSel, h('span', { class: 'FindBar-spacer' }),
      h('button', { class: 'TagPage-filter', text: eras.length ? tr('Eras: {0}', eras.join(' → ')) : tr('Definir eras…'),
        title: tr('Orden de las eras (también en Configuración)'), onclick: async () => { if (await editEras(app)) openChronology(app, null, state); } })),
    list);
  showPage(app, page);
  draw();
  if (at) {
    const want = parseBookDate(at);
    const k = want && dateKey(app, want);
    const el = [...list.querySelectorAll('.Chrono-item')].find(x => { const d = parseBookDate(x.dataset.bd); return d && cmp(dateKey(app, d), k) >= 0; });
    if (el) {
      el.classList.add('is-target');
      requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
    }
  }
}

/** Pide el orden de las eras. Devuelve true si cambió. */
export async function editEras(app) {
  const v = await promptDialog(tr('Eras, de la más antigua a la más nueva (separadas por coma)'), app.settings.bookEras || '', 'a.C., d.C.');
  if (v === null || v === undefined) return false;
  app.setSetting('bookEras', v.trim());
  return true;
}

/** Menú del ítem → "Fecha en la cronología…": agrega o cambia el !!(…) del ítem. */
export async function setBookDate(outline, id) {
  const s = outline.store, n = s.get(id);
  if (!n) return;
  const cur = new RegExp(BOOK_DATE.source).exec(n.content);
  const eras = eraList(outline.app);
  const v = await promptDialog(tr('Fecha en la cronología'), cur ? cur[1] : (eras.length ? eras[eras.length - 1] + ' ' : ''), tr('Ej.: 1810, 2024-03-15, Año 3 o 300 a.C.'));
  if (v === null || v === undefined) return;
  const val = v.trim().replace(/[()]/g, '');
  if (val && !/\d/.test(val)) { toast(tr('La fecha necesita al menos un número (el año).')); return; }
  let content = cur ? n.content.replace(cur[0], val ? `!!(${val})` : '').replace(/\s{2,}/g, ' ').trim()
    : (val ? (n.content ? n.content.replace(/\s+$/, '') + ' ' : '') + `!!(${val})` : n.content);
  outline.op(() => s.update(id, { content }));
}
