// Idiomas. Los textos se escriben en español en el código y t() los traduce.
// El idioma sale de Configuración (setting "lang", copiado en localStorage para tenerlo antes
// de cargar todo) o, en automático, del idioma del sistema; si no es uno de los nuestros, inglés.
import en from './locales/en.js';
import pt from './locales/pt.js';
import de from './locales/de.js';
import fr from './locales/fr.js';
import it from './locales/it.js';

export const LANGS = [['es', 'Español'], ['en', 'English'], ['pt', 'Português'], ['de', 'Deutsch'], ['fr', 'Français'], ['it', 'Italiano']];
const DICTS = { en, pt, de, fr, it };

function detect() {
  let pref = '';
  try { pref = localStorage.getItem('treedots-lang') || ''; } catch { /* sin localStorage */ }
  if (pref && pref !== 'auto' && (pref === 'es' || DICTS[pref])) return pref;
  const sys = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en']);
  for (const l of sys) {
    const code = String(l).toLowerCase().slice(0, 2);
    if (code === 'es' || DICTS[code]) return code;
  }
  return 'en';
}

export const lang = detect();
const dict = DICTS[lang] || null;
const missing = new Set();

/** Traduce un texto en español. {0}, {1}… se reemplazan por los argumentos. */
export function t(s, ...args) {
  let out = s;
  if (dict) {
    const tr = dict[s];
    if (tr) out = tr;
    else if (!missing.has(s)) { missing.add(s); if (window.__tdMissing) window.__tdMissing.push(s); }
  }
  return args.length ? out.replace(/\{(\d+)\}/g, (m, i) => (args[i] !== undefined ? args[i] : m)) : out;
}

/** Locale para fechas y números (es-AR para español, como hasta ahora). */
export const locale = { es: 'es-AR', en: 'en-US', pt: 'pt-BR', de: 'de-DE', fr: 'fr-FR', it: 'it-IT' }[lang] || 'en-US';

/** Guardar la elección (auto, es, en…) y recargar. */
export function setLang(code) {
  try { localStorage.setItem('treedots-lang', code); } catch { /* nada */ }
}

/** Traduce los textos fijos del HTML (data-i18n, data-i18n-title, data-i18n-placeholder). */
export function translateDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  document.documentElement.lang = lang;
}
