// Panel "Tareas": junta de todos los documentos
//  - "Para hacer": ítems que empiezan con una palabra como TODO, IDEA o PENDIENTE (sin tilde);
//  - "Tareas": ítems con checkbox (pendientes, con fecha, hechas), con las vencidas arriba.
// No guarda nada aparte: todo sale del texto de los ítems, así viaja con las exportaciones.
import { api } from './api.js';
import { h, toast } from './ui.js';
import { t as tr, locale } from './i18n.js';
import { plain, mdHeading, todoPrefix, getTodoWords, tagSymbols } from './markup.js';
import { parseDateToken } from './dates.js';
import { parseQuery, matches } from './search.js';
import { tagNames } from './tagpage.js';
import { addToInbox, storeOf } from './features.js';

const DATE_RE = /(?<!!)!\(([^)]+)\)/g;
const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
let shortFmt = null;

// el texto de la fila sin las fechas (la fecha va en su chip)
const noDates = (text) => plain((text || '').replace(DATE_RE, '')).replace(/\s{2,}/g, ' ').trim();

function firstDate(text) {
  DATE_RE.lastIndex = 0;
  let m;
  while ((m = DATE_RE.exec(text || ''))) { const p = parseDateToken(m[1]); if (p) return p.date; }
  return null;
}

/** Todos los ítems de "Para hacer" y las tareas de la base (lo sin guardar se guarda antes). */
async function collect(app) {
  await Promise.all([...app.stores.values()].map(st => st.flush()));
  const hits = await api.search('', true).catch(() => []);
  const todos = [], tasks = [];
  const mirrors = new Set();
  for (const r of hits) {
    // un espejo aparece una sola vez (todas sus copias son el mismo ítem)
    if (r.mirror) { if (mirrors.has(r.mirror)) continue; mirrors.add(r.mirror); }
    const [, body] = mdHeading(r.content || '');
    const t = todoPrefix(body);
    const date = firstDate(r.content);
    const item = { doc: r.doc_id, docTitle: r.doc_title || tr('Sin título'), node: r.node_id, note: r.note || '', date, content: r.content || '', hit: r };
    if (t) todos.push({ ...item, word: t.word, color: t.color, text: noDates(t.rest) });
    else if (r.checkbox) tasks.push({ ...item, done: !!r.checked, text: noDates(body) });
  }
  return { todos, tasks };
}

function dateChip(d, today) {
  if (!d) return null;
  const late = d < today;
  const diff = Math.round((day(d) - today) / 86400000);
  shortFmt ||= new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const text = diff === 0 ? tr('hoy') : diff === 1 ? tr('mañana') : diff === -1 ? tr('ayer') : shortFmt.format(d);
  return h('span', { class: 'Tasks-date' + (late ? ' is-late' : ''), text });
}

/** Dibuja el panel de tareas dentro de app.paneContent. */
export async function renderTasks(app) {
  const c = app.paneContent;
  const st = app.tasksState ||= { tab: 'todo', word: null, q: '' };
  const { todos, tasks } = await collect(app);
  if (app.settings.pane !== 'tasks' || !app.settings.paneOpen) return;
  updateTaskBadge(app, todos.length + tasks.filter(t => !t.done).length, lateCount(tasks));
  const today = day(new Date());
  // el filtro usa el mismo motor que el buscador: palabras, filtros (fecha:semana, color:rojo…) y alias de tags
  const f = parseQuery(st.q);
  if (!app.textAliases) await app.allTags().catch(() => {});
  const syms = tagSymbols();
  let variants = [f];
  for (const w of f.words) if (syms.includes(w[0]) && tagNames(app, w).length > 1)
    variants = variants.flatMap(v => tagNames(app, w).map(n => ({ ...v, words: v.words.map(x => x === w ? n.toLowerCase() : x) })));
  const now = new Date();
  const match = (it) => !st.q.trim() || variants.some(v => matches(it.hit, v, now));

  const go = (it) => app.goTo(it.doc, it.node);
  const toggle = async (it) => {
    const s = await storeOf(app, it.doc);
    if (!s || !s.get(it.node)) return;
    const set = async (v) => {
      const fn = () => s.update(it.node, { checked: v });
      if (app.store === s) app.outline.op(fn); else { fn(); await s.flush(); }
      renderTasks(app);
    };
    await set(!it.done);
    // en un documento cerrado Ctrl+Z no llega: el aviso trae "Deshacer"
    toast(it.done ? tr('Tarea desmarcada') : tr('Tarea hecha'), 4000, { run: () => set(it.done) });
  };
  const row = (it, kind) => {
    const pre = kind === 'todo'
      ? h('span', { class: 'node-todo', text: it.word, style: { '--todo-c': it.color || '#e67e22' } })
      : h('input', { type: 'checkbox', class: 'Tasks-check', checked: it.done ? 'checked' : null, title: it.done ? tr('Desmarcar') : tr('Marcar como completado'), onclick: (e) => { e.stopPropagation(); toggle(it); } });
    const note = it.note ? plain(it.note).replace(/\s+/g, ' ').trim() : '';
    const r = h('div', { class: 'Tasks-row' + (it.done ? ' is-done' : ''), title: tr('Clic: ir al ítem') },
      pre,
      h('div', { class: 'Tasks-main' },
        h('div', { class: 'Tasks-text' }, h('span', { text: it.text || '…' }), dateChip(it.date, today)),
        note ? h('div', { class: 'Tasks-note', text: note.length > 120 ? note.slice(0, 119) + '…' : note }) : null));
    r.addEventListener('click', () => go(it));
    return r;
  };
  const byDoc = (list, kind) => {
    const out = [], groups = new Map();
    for (const it of list) { if (!groups.has(it.doc)) groups.set(it.doc, []); groups.get(it.doc).push(it); }
    for (const items of groups.values()) {
      out.push(h('div', { class: 'Tasks-doc', text: items[0].docTitle }));
      items.forEach(it => out.push(row(it, kind)));
    }
    return out;
  };

  // filtro y tarea nueva
  const filter = h('input', { class: 'Tasks-input', placeholder: tr('Filtrar: @persona, #tema, fecha:semana…'), value: st.q });
  let ft;
  filter.addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(() => { st.q = filter.value; renderTasks(app).then(() => { const f = c.querySelector('.Tasks-input'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }); }, 200); });
  const add = h('input', { class: 'Tasks-input', placeholder: tr('+ Nueva tarea (va a Bandeja de entrada)') });
  add.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' || !add.value.trim()) return;
    e.preventDefault();
    await addToInbox(app, add.value.trim(), { checkbox: true });
    toast(tr('Guardado en "Bandeja de entrada"'));
    renderTasks(app);
  });

  // Para hacer
  const allWords = getTodoWords();
  const todoList = todos.filter(it => (!st.word || it.word === st.word) && match(it));
  const wordChips = h('div', { class: 'Tasks-words' }, ...allWords.map(w => h('span', {
    class: 'node-todo' + (st.word && st.word !== w.word ? ' is-off' : ''), text: w.word, style: { '--todo-c': w.color },
    title: tr('Mostrar solo {0} (otra vez: todas)', w.word), onclick: () => { st.word = st.word === w.word ? null : w.word; renderTasks(app); } })));

  // Tareas
  const pending = tasks.filter(t => !t.done && match(t));
  let taskList;
  if (st.tab === 'done') taskList = tasks.filter(t => t.done && match(t));
  else if (st.tab === 'dated') taskList = pending.filter(t => t.date).sort((a, b) => a.date - b.date);
  else taskList = pending;
  const late = st.tab !== 'done' ? taskList.filter(t => t.date && t.date < today) : [];
  const rest = taskList.filter(t => !late.includes(t));
  const tab = (id, label) => h('span', { class: 'Tasks-tab' + (st.tab === id ? ' is-active' : ''), text: label, onclick: () => { st.tab = id; renderTasks(app); } });

  c.innerHTML = '';
  c.append(
    h('div', { class: 'Tasks-inputs' }, filter, add),
    h('div', { class: 'Tasks-section' }, h('span', { text: tr('Para hacer') }), h('span', { text: String(todoList.length) })),
    wordChips,
    ...(todoList.length ? byDoc(todoList, 'todo') : [h('div', { class: 'PaneEmpty', text: tr('Escribí TODO, IDEA o PENDIENTE al principio de un ítem.') })]),
    h('div', { class: 'Tasks-section' }, h('span', { text: tr('Tareas') }), h('span', { text: String(pending.length) })),
    h('div', { class: 'Tasks-tabs' }, tab('todo', tr('Pendientes')), tab('dated', tr('Con fecha')), tab('done', tr('Hechas'))),
    ...(late.length ? [h('div', { class: 'Tasks-doc is-late', text: tr('Vencidas') }), ...late.map(it => row(it, 'task'))] : []),
    ...(st.tab === 'dated' ? rest.map(it => row(it, 'task')) : byDoc(rest, 'task')),
    ...(!taskList.length ? [h('div', { class: 'PaneEmpty', text: st.tab === 'done' ? tr('Todavía no hay tareas hechas.') : tr('Sin tareas pendientes. Ctrl+Shift+C o "[] " al principio de un ítem le pone checkbox.') })] : []),
  );
}

/** Número de cosas por hacer en el ícono de la barra lateral. */
const lateCount = (tasks) => { const t = day(new Date()); return tasks.filter(x => !x.done && x.date && x.date < t).length; };

export function updateTaskBadge(app, n, late = 0) {
  const b = app.ribbonButtons && app.ribbonButtons.tasks;
  if (!b) return;
  let badge = b.querySelector('.Ribbon-badge');
  if (!n) { if (badge) badge.remove(); return; }
  if (!badge) { badge = h('span', { class: 'Ribbon-badge' }); b.append(badge); }
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.classList.toggle('is-late', late > 0);
  badge.title = late ? tr('{0} vencidas', late) : '';
}

/** Cuenta sin dibujar el panel (al abrir la app o un documento). */
export async function refreshTaskBadge(app) {
  const { todos, tasks } = await collect(app);
  updateTaskBadge(app, todos.length + tasks.filter(t => !t.done).length, lateCount(tasks));
}
