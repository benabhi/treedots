// Búsqueda con filtros. Además de palabras sueltas entiende:
//   "frase exacta"   -palabra (excluir)   #tag   @persona
//   hecho / completado      pendiente / sin:completar      checkbox
//   color:amarillo (rojo, naranja, amarillo, verde, azul, violeta; o 1 a 6)
//   fecha:hoy | mañana | semana | mes | vencidas | futuras | 2026-12 | 2026-12-09   (fechas !(…) del ítem)
//   editado:hoy | semana | mes        doc:título
//   TODO / IDEA / PENDIENTE (en mayúsculas: "Para hacer")   parahacer (cualquiera)
//   relaciones | rel:hijo      crono | crono:edad        citas (enlaces a PDF / EPUB)
//   grupos | grupo:nombre      bloqueados      spoilers
// Las palabras clave también funcionan en inglés (is:done, is:todo, date:, edited:, color:yellow…).
import { plain, todoPrefix, getTodoWords, mdHeading, parseRelations } from './markup.js';
import { parseDateToken } from './dates.js';

const COLORS = {
  rojo: 1, rosa: 1, red: 1, pink: 1, naranja: 2, orange: 2, amarillo: 3, yellow: 3,
  verde: 4, green: 4, azul: 5, blue: 5, violeta: 6, purple: 6, morado: 6,
};
const DONE = new Set(['hecho', 'hechos', 'completado', 'completados', 'completo', 'is:done', 'is:completed', 'done']);
const TODO = new Set(['pendiente', 'pendientes', 'sin:completar', 'is:todo', 'todo', 'is:open', 'pending', 'is:pending']);
const CHECK = new Set(['checkbox', 'is:checkbox', 'tareas', 'tarea', 'is:task']);
const MARKED = new Set(['parahacer', 'para:hacer', 'is:marked', 'is:todoword']);
const REL = new Set(['relaciones', 'is:relation', 'relations']);
const CHRONO = new Set(['crono', 'cronologia', 'cronología', 'is:chrono', 'chrono']);
const QUOTE = new Set(['citas', 'is:quote', 'is:citation', 'quotes']);
const GROUP = new Set(['grupos', 'is:group', 'groups']);
const LOCKED = new Set(['bloqueados', 'is:locked', 'locked']);
const SPOILER = new Set(['spoilers', 'is:spoiler']);
const exOf = (hit) => { if (!hit.extra) return {}; try { return JSON.parse(hit.extra) || {}; } catch { return {}; } };

/** Separa la búsqueda en palabras (van a la base) y filtros (se aplican después). */
export function parseQuery(q) {
  const f = { words: [], phrases: [], exclude: [], colors: new Set(), state: null, checkbox: false, date: null, edited: null, doc: null, todoWord: null, marked: false, rel: null, chrono: null, quote: false, group: null, locked: false, spoiler: false };
  const re = /(-?)"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(q || ''))) {
    if (m[2] !== undefined) { if (m[2].trim()) (m[1] ? f.exclude : f.phrases).push(m[2].toLowerCase()); continue; }
    const tok = m[3], low = tok.toLowerCase();
    const kv = /^([a-záéíóúñ]+):(.+)$/i.exec(tok);
    // palabra de "Para hacer" escrita tal cual (TODO, IDEA…): en mayúsculas no es la palabra suelta
    if (tok === tok.toUpperCase() && tok !== low && getTodoWords().some(w => w.word === tok)) { f.todoWord = tok; continue; }
    if (MARKED.has(low)) { f.marked = true; continue; }
    if (REL.has(low)) { f.rel = '*'; continue; }
    if (CHRONO.has(low)) { f.chrono = '*'; continue; }
    if (QUOTE.has(low)) { f.quote = true; continue; }
    if (GROUP.has(low)) { f.group = '*'; continue; }
    if (LOCKED.has(low)) { f.locked = true; continue; }
    if (SPOILER.has(low)) { f.spoiler = true; continue; }
    if (DONE.has(low)) { f.state = 'done'; continue; }
    if (TODO.has(low)) { f.state = 'todo'; continue; }
    if (CHECK.has(low)) { f.checkbox = true; continue; }
    if (kv) {
      const k = kv[1].toLowerCase(), v = kv[2].toLowerCase();
      if (k === 'color') { const n = COLORS[v] || (/^[1-6]$/.test(v) ? +v : 0); if (n) { f.colors.add(n); continue; } }
      if (k === 'fecha' || k === 'date') { f.date = v; continue; }
      if (k === 'editado' || k === 'edited' || k === 'modificado') { f.edited = v; continue; }
      if (k === 'doc' || k === 'documento') { f.doc = v; continue; }
      if (k === 'rel' || k === 'relacion' || k === 'relación' || k === 'relation') { f.rel = v.replace(/_/g, ' '); continue; }
      if (k === 'crono' || k === 'cronologia' || k === 'cronología' || k === 'chrono') { f.chrono = v.replace(/_/g, ' '); continue; }
      if (k === 'grupo' || k === 'group') { f.group = v.replace(/_/g, ' '); continue; }
    }
    if (low.length > 1 && low.startsWith('-')) { f.exclude.push(low.slice(1)); continue; }
    f.words.push(low);
  }
  return f;
}

/** ¿La búsqueda tiene filtros además de palabras? */
export function hasFilters(f) {
  return !!(f.phrases.length || f.exclude.length || f.colors.size || f.state || f.checkbox || f.date || f.edited || f.doc || f.todoWord || f.marked || f.rel || f.chrono || f.quote || f.group || f.locked || f.spoiler);
}

/** Texto que se manda a la base para preseleccionar (palabras y frases). */
export function baseQuery(f) { return [...f.words, ...f.phrases.flatMap(p => p.split(/\s+/))].filter(Boolean).join(' '); }

const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Rango [desde, hasta) para hoy, semana, mes, una fecha o un mes. */
function range(v, now = new Date()) {
  const t = day(now);
  const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  if (v === 'hoy' || v === 'today') return [t, add(t, 1)];
  if (v === 'mañana' || v === 'manana' || v === 'tomorrow') return [add(t, 1), add(t, 2)];
  if (v === 'ayer' || v === 'yesterday') return [add(t, -1), t];
  if (v === 'semana' || v === 'esta-semana' || v === 'week') { const s = add(t, -((t.getDay() + 6) % 7)); return [s, add(s, 7)]; }
  if (v === 'mes' || v === 'este-mes' || v === 'month') return [new Date(t.getFullYear(), t.getMonth(), 1), new Date(t.getFullYear(), t.getMonth() + 1, 1)];
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3]); return [d, add(d, 1)]; }
  m = /^(\d{4})-(\d{2})$/.exec(v);
  if (m) return [new Date(+m[1], +m[2] - 1, 1), new Date(+m[1], +m[2], 1)];
  return null;
}

function itemDates(text) {
  const out = [];
  const re = /!\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(text))) { const p = parseDateToken(m[1]); if (p) out.push(p.date); }
  return out;
}

/** ¿El resultado de la base cumple los filtros? */
export function matches(hit, f, now = new Date()) {
  const raw = (hit.content || '') + '\n' + (hit.note || '');
  const text = plain(raw).toLowerCase() + '\n' + raw.toLowerCase();
  if (f.words.some(w => !text.includes(w))) return false;
  if (f.phrases.some(p => !text.includes(p))) return false;
  if (f.exclude.some(w => text.includes(w))) return false;
  if (f.state === 'done' && !hit.checked) return false;
  if (f.state === 'todo' && !(hit.checkbox && !hit.checked)) return false;
  if (f.checkbox && !hit.checkbox) return false;
  if (f.colors.size && !f.colors.has(hit.color || 0)) return false;
  if (f.doc && !(hit.doc_title || '').toLowerCase().includes(f.doc)) return false;
  if (f.todoWord || f.marked) {
    const t = todoPrefix(mdHeading(hit.content || '')[1]);
    if (!t || (f.todoWord && t.word !== f.todoWord)) return false;
  }
  if (f.rel) {
    const rs = parseRelations(raw);
    if (!rs.length || (f.rel !== '*' && !rs.some(r => ((r.label || '') + ' ' + (r.inverse || '')).includes(f.rel)))) return false;
  }
  if (f.chrono) {
    const cs = [...raw.matchAll(/!!\(([^()\n]+)\)/g)].map(m => m[1].toLowerCase());
    if (!cs.length || (f.chrono !== '*' && !cs.some(c => c.includes(f.chrono)))) return false;
  }
  if (f.quote && !/treedots:\/\/(pdf|epub)\//.test(raw)) return false;
  if (f.group || f.locked || f.spoiler) {
    const e = exOf(hit);
    if (f.group && (!e.g || (f.group !== '*' && !(e.gn || '').toLowerCase().includes(f.group)))) return false;
    if (f.locked && !e.lock) return false;
    if (f.spoiler && !e.sp) return false;
  }
  if (f.edited) {
    const r = range(f.edited, now);
    if (!r || !(hit.modified >= r[0].getTime() && hit.modified < r[1].getTime())) return false;
  }
  if (f.date) {
    const ds = itemDates(raw);
    if (!ds.length) return false;
    const t = day(now);
    if (f.date === 'vencidas' || f.date === 'vencido' || f.date === 'overdue') { if (hit.checked || !ds.some(d => d < t)) return false; }
    else if (f.date === 'futuras' || f.date === 'proximas' || f.date === 'próximas' || f.date === 'upcoming') { if (!ds.some(d => d >= t)) return false; }
    else if (f.date !== 'si' && f.date !== 'any' && f.date !== 'cualquiera') {
      const r = range(f.date, now);
      if (!r || !ds.some(d => d >= r[0] && d < r[1])) return false;
    }
  }
  return true;
}

/** Ayuda corta que se muestra en el buscador. */
export const FILTER_HELP = [
  ['"frase"', 'frase exacta'], ['-palabra', 'sin esa palabra'], ['#tag  @persona', 'etiquetas'],
  ['pendiente  hecho', 'tareas'], ['color:amarillo', 'color del ítem'], ['fecha:hoy  semana  vencidas', 'fechas del ítem'],
  ['editado:semana', 'cambiados hace poco'], ['doc:novela', 'en un documento'],
  ['TODO  IDEA  parahacer', 'Para hacer'], ['relaciones  rel:hijo', 'relaciones'], ['crono  crono:edad', 'fechas de la cronología'], ['citas', 'citas de PDF o EPUB'], ['grupos  grupo:nombre', 'ítems agrupados'], ['bloqueados  spoilers', 'ítems bloqueados o con spoiler'],
];
/** La misma ayuda con las palabras clave en inglés (para los otros idiomas). */
export const FILTER_HELP_EN = [
  ['"phrase"', 'frase exacta'], ['-word', 'sin esa palabra'], ['#tag  @person', 'etiquetas'],
  ['pending  done', 'tareas'], ['color:yellow', 'color del ítem'], ['date:today  week  overdue', 'fechas del ítem'],
  ['edited:week', 'cambiados hace poco'], ['doc:novel', 'en un documento'],
  ['TODO  IDEA  is:marked', 'Para hacer'], ['relations  rel:son', 'relaciones'], ['chrono  chrono:age', 'fechas de la cronología'], ['quotes', 'citas de PDF o EPUB'], ['groups  group:name', 'ítems agrupados'], ['locked  is:spoiler', 'ítems bloqueados o con spoiler'],
];
