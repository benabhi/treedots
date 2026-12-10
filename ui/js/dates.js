// Fechas al estilo Dynalist: se escriben como !(2026-12-06) o !(2026-12-06 14:30).

import { lang, locale } from './i18n.js';

const ES_MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const intl = (opts, n, mk) => Array.from({ length: n }, (_, i) => new Intl.DateTimeFormat(locale, opts).format(mk(i)));
// En español se conservan los nombres de siempre; en los otros idiomas salen del sistema (Intl)
export const MONTHS = lang === 'es' ? ES_MONTHS : intl({ month: 'long' }, 12, i => new Date(2024, i, 1)).map(m => m.toLowerCase());
export const DOW = lang === 'es' ? ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] : intl({ weekday: 'short' }, 7, i => new Date(2024, 0, 7 + i)).map(d => d.replace(/\.$/, ''));
export const DOW_SHORT = lang === 'es' ? ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'] : DOW.map(d => d.slice(0, 2));
const DAYS_LONG = intl({ weekday: 'long' }, 7, i => new Date(2024, 0, 7 + i)).map(d => d.toLowerCase());
const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function pad(n) { return String(n).padStart(2, '0'); }

export function toToken(d, withTime) {
  const s = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${s} ${pad(d.getHours())}:${pad(d.getMinutes())}` : s;
}

/** "2026-12-06 14:30" -> { date: Date, time: bool, end?: {...} } */
export function parseDateToken(tok) {
  const parts = tok.split(/ ?- ?(?=\d{4}-)/);
  const one = (p) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(p.trim());
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0);
    if (isNaN(d)) return null;
    return { date: d, time: !!m[4] };
  };
  const a = one(parts[0]);
  if (!a) return null;
  if (parts[1]) a.end = one(parts[1]);
  return a;
}

let dateFmt = null; // crear el formateador es caro: uno solo

function fmtOne(p) {
  const d = p.date;
  let s = lang === 'es'
    ? `${DOW[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
    : (dateFmt || (dateFmt = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }))).format(d);
  if (p.time) s += ` ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return s;
}

export function formatDate(p) {
  return p.end ? `${fmtOne(p)} – ${fmtOne(p.end)}` : fmtOne(p);
}

/** Interpreta lo que el usuario escribe en el selector: "hoy", "mañana", "lunes", "15/3", "2026-03-15 10:00", "+3"... */
export function parseNatural(input, base = new Date()) {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  let time = null;
  const tm = /(?:^|\s)(\d{1,2}):(\d{2})\s*$/.exec(s);
  if (tm) { time = [+tm[1], +tm[2]]; s = s.slice(0, tm.index).trim(); }
  let d = null;
  const today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const words = { hoy: 0, today: 0, 'mañana': 1, manana: 1, tomorrow: 1, ayer: -1, yesterday: -1, 'pasado mañana': 2,
    hoje: 0, 'amanhã': 1, amanha: 1, ontem: -1, heute: 0, morgen: 1, gestern: -1, "aujourd'hui": 0, demain: 1, hier: -1, oggi: 0, domani: 1, ieri: -1 };
  if (s === '') d = today;
  else if (s in words) d = new Date(today.getTime() + words[s] * 864e5);
  else if (/^[+-]\d+$/.test(s)) d = new Date(today.getTime() + parseInt(s, 10) * 864e5);
  else if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) { const [y, mo, da] = s.split('-').map(Number); d = new Date(y, mo - 1, da); }
  else if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(s)) {
    const [da, mo, y] = s.split('/').map(Number);
    d = new Date(y ? (y < 100 ? 2000 + y : y) : today.getFullYear(), mo - 1, da);
  } else {
    const days = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const alt = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    let idx = -1;
    for (const list of [days, alt, DAYS_LONG, EN_DAYS]) { if (idx < 0) idx = list.findIndex(x => x.startsWith(s)); }
    if (idx >= 0 && s.length >= 2) {
      let diff = (idx - today.getDay() + 7) % 7; if (diff === 0) diff = 7;
      d = new Date(today.getTime() + diff * 864e5);
    } else {
      const mm = /^(\d{1,2})\.?(?: de| of)? ([a-zà-ÿ]+)\.?(?: (\d{4}))?$/.exec(s);
      if (mm) {
        let mi = -1;
        for (const list of [ES_MONTHS, MONTHS, EN_MONTHS]) { if (mi < 0) mi = list.findIndex(x => x.startsWith(mm[2].slice(0, 3))); }
        if (mi >= 0) d = new Date(mm[3] ? +mm[3] : today.getFullYear(), mi, +mm[1]);
      }
    }
  }
  if (!d || isNaN(d)) return null;
  if (time) d.setHours(time[0], time[1]);
  return { date: d, time: !!time };
}
