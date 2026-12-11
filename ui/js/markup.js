// Convierte el texto de un ítem (sintaxis tipo Markdown de Dynalist) en HTML.
import { icons } from './icons.js';
import { formatDate, parseDateToken } from './dates.js';
import { t as tr } from './i18n.js';

export function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Regex maestra: cada alternativa es un tipo de token. El orden define la prioridad.
const TOKEN_PARTS = [
  /```([^\n`]*)\n?([\s\S]*?)```/.source,                         // 1,2 bloque de código
  /`([^`\n]+)`/.source,                                          // 3 código inline
  /\$\$([^$]+)\$\$/.source,                                      // 4 fórmula
  /!\[([^\]]*)\]\(([^)\s]+)\)/.source,                            // 5,6 imagen
  /\[([^\]]+)\]\(([^)\s]+)\)/.source,                             // 7,8 link
  /!\((\d{4}-\d{2}-\d{2}(?:[ T]\d{1,2}:\d{2})?(?: ?- ?\d{4}-\d{2}-\d{2}(?:[ T]\d{1,2}:\d{2})?)?)\)/.source, // 9 fecha
  /\*\*(?=\S)([\s\S]*?\S)\*\*/.source,                           // 10 negrita
  /__(?=\S)([\s\S]*?\S)__/.source,                               // 11 itálica
  /~~(?=\S)([\s\S]*?\S)~~/.source,                               // 12 tachado
  /(?<![\w-])--(?=[^\s-])([^\n]*?[^\s-])--(?![\w-])/.source,     // 13 tachado (estilo Dynalist)
  /==(?=\S)([\s\S]*?\S)==/.source,                               // 14 resaltado
  /\b((?:https?:\/\/|www\.)[^\s<>()]*[^\s<>().,;:!?'"])/.source, // 15 URL suelta
  '@@TAG2@@', // 16,17 tag (2+ chars)
  '@@TAG1@@', // 18,19 tag de 1 char
  /!!\(([^()\n]{0,40}[0-9A-Za-zÀ-ÿ][^()\n]{0,40})\)/.source,           // 20 fecha de la cronología !!(T.E. 3018), !!(Primera Edad)
  /(?<![\\$\w])\$([^\s$](?:[^$\n]*?[^\s$\\])?)\$(?![\d$])/.source,   // 21 fórmula en línea $x^2$ (no "$100 y $200")
  '@@REL@@', // 22 relación [%Airu creados por @Eru]
  /\|\|(?=\S)([^\n]*?\S)\|\|/.source,                      // 23 spoiler ||texto||
];

// ---------------- Tipos de tag (símbolo → tipo) ----------------

/** Tipos de tag por defecto. Se cambian en Configuración → Tags (setting tagTypes). */
export const DEFAULT_TAG_TYPES = [
  { sym: '@', name: 'Personas', color: '#3b7dd8' },
  { sym: '#', name: 'Temas', color: '#7a7a7a' },
  { sym: '&', name: 'Lugares', color: '#2e9a5b' },
  { sym: '$', name: 'Objetos y dinero', color: '#c4880f' },
  { sym: '%', name: 'Grupos y facciones', color: '#8e5bd0' },
  { sym: '?', name: 'Misterios y preguntas', color: '#d0523f' },
];
/** Símbolos que no pueden ser de tag (ya significan otra cosa en el texto). */
export const RESERVED_SYMS = '!*_~=`[]()>-/\\"\'<.,;:|{}';

let tagTypes = DEFAULT_TAG_TYPES;
let SYMS = '#@&$%?';
const reEsc = (c) => c.replace(/[-\\\]^]/g, '\\$&');
let TOKEN_SRC = '';
let TAG_RE_SRC = '';
let REL = null;
let REL_AT = null;
function buildTokens() {
  const cls = '[' + [...SYMS].map(reEsc).join('') + ']';
  const tag2 = `(^|[\\s(\\[,;])(${cls}[\\p{L}_][\\p{L}\\p{N}_\\-.\\/]*[\\p{L}\\p{N}_])`;
  const tag1 = `(^|[\\s(\\[,;])(${cls}[\\p{L}_])(?![\\p{L}\\p{N}_])`;
  const rel = `\\[(?=${cls}[\\p{L}_])([^\\[\\]\\n]+)\\](?!\\()`;
  TOKEN_SRC = TOKEN_PARTS.map(p => p === '@@TAG2@@' ? tag2 : p === '@@TAG1@@' ? tag1 : p === '@@REL@@' ? rel : p).join('|');
  const tag = `${cls}[\\p{L}_][\\p{L}\\p{N}_\\-.\\/]*[\\p{L}\\p{N}_]|${cls}[\\p{L}_](?![\\p{L}\\p{N}_])`;
  REL_AT = new RegExp(`\\[(?=${cls}[\\p{L}_])([^\\[\\]\\n]+)\\](?!\\()`, 'yu');
  REL = {
    label: new RegExp(`^\\s+([^\\n]*?)\\s*(?=${cls}[\\p{L}_])`, 'u'),
    alias: /^(?:=(?:[\p{L}_][\p{L}\p{N}_\-.\/]*[\p{L}\p{N}_]|[\p{L}_])(?![\p{L}\p{N}_]))+/u,  // uno o varios: =Ilúvatar=Único o =iluvatar
    tag: new RegExp(`^(${tag})`, 'u'),
    all: new RegExp(`\\[(?=${cls}[\\p{L}_])([^\\[\\]\\n]+)\\](?!\\()`, 'gu'),
  };
  TAG_RE_SRC = `(^|[\\s(\\[,;])(${cls}[\\p{L}_][\\p{L}\\p{N}_\\-.\\/]*[\\p{L}\\p{N}_]|${cls}[\\p{L}_](?![\\p{L}\\p{N}_]))`;
}
buildTokens();

/** Cambia los tipos de tag (lista de { sym, name, color }). */
export function setTagTypes(list) {
  const ok = (list && list.length ? list : DEFAULT_TAG_TYPES).filter(t => t && t.sym && [...t.sym].length === 1 && !/[\p{L}\p{N}\s]/u.test(t.sym) && !RESERVED_SYMS.includes(t.sym));
  tagTypes = ok.length ? ok : DEFAULT_TAG_TYPES;
  SYMS = tagTypes.map(t => t.sym).join('');
  buildTokens();
}
export const getTagTypes = () => tagTypes;
export const tagSymbols = () => SYMS;
export const tagTypeOf = (tag) => tagTypes.find(t => t.sym === (tag || '')[0]) || null;
/** Clase de caracteres con los símbolos de tag, para armar otras expresiones. */
export const tagSymClass = () => '[' + [...SYMS].map(reEsc).join('') + ']';

let tagNoteOf = () => '';
/** Para mostrar la descripción del tag al pasar el mouse. */
export function setTagNoteLookup(fn) { tagNoteOf = fn || (() => ''); }

const MATH_AT = /\$([^\s$](?:[^$\n]*?[^\s$\\])?)\$(?![\d$])/y;

// ---------------- Fórmulas (KaTeX, en ui/vendor/katex) ----------------

const mathCache = new Map();
/** HTML de una fórmula LaTeX. display: bloque centrado ($$…$$). Si KaTeX no está, queda el texto. */
export function renderMath(tex, display) {
  const key = (display ? 'D' : 'I') + tex;
  let html = mathCache.get(key);
  if (html !== undefined) return html;
  const K = typeof window !== 'undefined' ? window.katex : null;
  if (!K) return `<span class="node-math${display ? ' is-display' : ''}">${esc(tex)}</span>`;
  try {
    html = K.renderToString(tex, { displayMode: !!display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml', trust: false, maxSize: 50, maxExpand: 500 });
  } catch (e) {
    html = `<span class="node-math is-error" title="${esc(String(e.message || e))}">${esc(tex)}</span>`;
  }
  html = `<span class="node-math${display ? ' is-display' : ''}" data-tex="${esc(tex)}">${html}</span>`;
  if (mathCache.size > 500) mathCache.clear();
  mathCache.set(key, html);
  return html;
}

// ---------------- Citas ("> " al principio de la línea) ----------------

/** Separa el texto en tramos normales y tramos de cita (líneas que empiezan con ">"), sin tocar los bloques de código. */
function quoteParts(text) {
  if (!/(^|\n)>/.test(text)) return null;
  const lines = text.split('\n');
  const parts = [];
  let inCode = false;
  for (const line of lines) {
    const fence = (line.match(/```/g) || []).length % 2 === 1;
    const isQuote = !inCode && /^>( |$)/.test(line);
    const kind = isQuote ? 'q' : 't';
    const val = isQuote ? line.replace(/^> ?/, '') : line;
    const lastPart = parts[parts.length - 1];
    if (lastPart && lastPart.kind === kind) lastPart.lines.push(val); else parts.push({ kind, lines: [val] });
    if (fence) inCode = !inCode;
  }
  return parts.some(p => p.kind === 'q') ? parts : null;
}

// ---------------- Archivos y medios ----------------

const EXT = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif', 'ico'],
  audio: ['mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'flac'],
  video: ['mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv'],
  pdf: ['pdf'],
};

/** Tipo de archivo según la extensión del nombre o de la URL: image | audio | video | pdf | youtube | file. */
export function fileKind(nameOrUrl, fallback = 'file') {
  const s = (nameOrUrl || '').trim();
  const yt = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/i.exec(s);
  if (yt) return 'youtube';
  const m = /\.([a-z0-9]{2,5})(?:[?#].*)?$/i.exec(s);
  const ext = m ? m[1].toLowerCase() : '';
  for (const [k, list] of Object.entries(EXT)) if (list.includes(ext)) return k;
  return fallback;
}

function youtubeId(url) {
  const m = /(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{6,})/.exec(url);
  return m ? m[1] : '';
}

/** Archivo o medio insertado con ![nombre](url): se muestra dentro del ítem. */
function renderEmbed(name, src, ctx) {
  const isFile = src.startsWith('tdimg:');
  const url = isFile ? (ctx.imageUrl ? ctx.imageUrl(src.slice(6)) : '') : src;
  // las imágenes viejas no tienen extensión en el nombre
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(name || '');
  const kind = isFile ? fileKind(name, hasExt ? 'file' : 'image') : fileKind(src, 'image');
  const data = `data-src="${esc(src)}" data-name="${esc(name)}"`;
  if (kind === 'image') return `<img class="node-image" src="${esc(url)}" alt="${esc(name)}" ${data} loading="lazy" draggable="false">`;
  const cap = `<span class="node-embed-caption" title="${tr('Opciones del archivo')}">${icons[kind === 'pdf' ? 'filePdf' : kind === 'audio' ? 'audio' : 'video'] || ''}<span>${esc(name || src)}</span></span>`;
  if (kind === 'audio') return `<span class="node-embed node-audio" ${data}>${cap}<audio controls preload="metadata" src="${esc(url)}"></audio></span>`;
  if (kind === 'video') return `<span class="node-embed node-video" ${data}>${cap}<video controls preload="metadata" src="${esc(url)}"></video></span>`;
  if (kind === 'youtube') return `<span class="node-embed node-video" ${data}>${cap}<iframe src="https://www.youtube-nocookie.com/embed/${esc(youtubeId(src))}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></span>`;
  if (kind === 'pdf') return `<span class="node-embed node-pdf" ${data}>${cap}<iframe src="${esc(url)}" loading="lazy"></iframe></span>`;
  // cualquier otro archivo no se puede mostrar: queda como adjunto
  return renderAttachment(name, src);
}

/** Archivo adjunto con [nombre](tdimg:id): clip + nombre, se abre o se guarda. */
function renderAttachment(name, src) {
  return `<span class="node-file" data-src="${esc(src)}" data-name="${esc(name)}" title="Clic: abrir o guardar · Ctrl + mouse encima: vista previa">${icons.clip}<span class="node-file-name">${esc(name || 'archivo')}</span></span>`;
}

export function highlightCode(code, lang) {
  const hljs = window.hljs;
  if (!hljs) return esc(code);
  try {
    if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    if (code.length < 5000) return hljs.highlightAuto(code).value;
  } catch { /* nada */ }
  return esc(code);
}

/**
 * Renderiza texto a HTML.
 * ctx: { imageUrl(id) }
 */
// ---------------- Palabras de "Para hacer" (TODO, IDEA, PENDIENTE…) al principio del ítem ----------------

export const DEFAULT_TODO_WORDS = [
  { word: 'TODO', color: '#e67e22' },
  { word: 'IDEA', color: '#8e5bd0' },
  { word: 'PENDIENTE', color: '#c0392b' },
];
let TODO_WORDS = DEFAULT_TODO_WORDS;
let TODO_RE = null;
export function setTodoWords(list) {
  TODO_WORDS = (list && list.length ? list : DEFAULT_TODO_WORDS).filter(w => w && /^[\p{L}\p{N}_]+$/u.test(w.word || ''));
  TODO_RE = null;
}
export const getTodoWords = () => TODO_WORDS;
/** "TODO revisar…" → { word: 'TODO', color, rest: 'revisar…' } (la palabra tal cual, en mayúsculas o como se configuró). */
export function todoPrefix(text) {
  if (!text || !TODO_WORDS.length) return null;
  if (!TODO_RE) TODO_RE = new RegExp(`^(${TODO_WORDS.map(w => w.word).join('|')}):?(?:\\s+|$)`, 'u'); // las palabras son solo letras y números
  const m = TODO_RE.exec(text);
  if (!m) return null;
  const w = TODO_WORDS.find(x => x.word === m[1]);
  return { word: m[1], color: w ? w.color : '', len: m[0].length, rest: text.slice(m[0].length) };
}

export function render(text, ctx = {}, depth = 0) {
  if (!text) return '';
  if (depth === 0 && ctx.todo) {
    const t = todoPrefix(text);
    if (t) return `<span class="node-todo" data-todo="${esc(t.word)}" style="--todo-c:${esc(t.color || '#e67e22')}" title="${esc(tr('Clic: listo o convertir en tarea'))}">${esc(t.word)}</span> ` + render(t.rest, { ...ctx, todo: false }, 0);
  }
  if (depth === 0) {
    const parts = quoteParts(text);
    if (parts) {
      return parts.map(p => p.kind === 'q'
        ? `<blockquote class="node-quote">${renderInline(p.lines.join('\n'), ctx, 1)}</blockquote>`
        : renderInline(p.lines.join('\n'), ctx, 1)).join('');
    }
  }
  return renderInline(text, ctx, depth);
}

function renderInline(text, ctx = {}, depth = 0) {
  if (!text) return '';
  let out = '';
  let last = 0;
  const TOKEN = new RegExp(TOKEN_SRC, 'gu');
  let m;
  while ((m = TOKEN.exec(text))) {
    let start = m.index;
    let html = null;
    if (m[2] !== undefined && m[0].startsWith('```')) {
      const lang = (m[1] || '').trim().toLowerCase();
      const code = m[2].replace(/\n$/, '');
      if (lang === 'mermaid') {
        html = `<div class="node-mermaid" data-code="${esc(code)}"><code>${esc(code)}</code></div>`;
        out += esc(text.slice(last, start)) + html; last = start + m[0].length; continue;
      }
      html = `<div class="node-codeblock" data-lang="${esc(lang)}"><code class="hljs">${highlightCode(code, lang)}</code>` +
        `<button class="node-codeblock-copy" data-copy="1">${tr('Copiar')}</button>` +
        `<span class="node-codeblock-lang" title="${tr('Cambiar el lenguaje del bloque')}">${esc(lang || tr('Texto plano'))}</span>` + `</div>`;
    } else if (m[3] !== undefined) {
      html = `<span class="node-inline-code">${esc(m[3])}</span>`;
    } else if (m[4] !== undefined) {
      html = renderMath(m[4].trim(), true);
    } else if (m[6] !== undefined) {
      html = renderEmbed(m[5], m[6], ctx);
    } else if (m[8] !== undefined) {
      const url = m[8];
      if (url.startsWith('tdimg:')) { html = renderAttachment(m[7], url); out += esc(text.slice(last, start)) + html; last = start + m[0].length; continue; }
      const internal = url.startsWith('treedots://');
      html = `<a class="node-link${internal ? ' is-internal' : ''}${url.startsWith('treedots://doc/') ? ' is-doclink' : ''}" data-href="${esc(url)}">${depth < 3 ? render(internal ? m[7].replace(/^#{1,3}\s+/, '') : m[7], ctx, depth + 1) : esc(m[7])}</a>`;
    } else if (m[9] !== undefined) {
      const d = parseDateToken(m[9]);
      html = `<span class="node-time" data-date="${esc(m[9])}">${icons.calendar}${esc(d ? formatDate(d) : m[9])}</span>`;
    } else if (m[10] !== undefined) {
      html = `<b>${render(m[10], ctx, depth + 1)}</b>`;
    } else if (m[11] !== undefined) {
      html = `<i>${render(m[11], ctx, depth + 1)}</i>`;
    } else if (m[12] !== undefined) {
      html = `<span class="node-strike">${render(m[12], ctx, depth + 1)}</span>`;
    } else if (m[13] !== undefined) {
      html = `<span class="node-strike">${render(m[13], ctx, depth + 1)}</span>`;
    } else if (m[14] !== undefined) {
      html = `<span class="node-highlight">${render(m[14], ctx, depth + 1)}</span>`;
    } else if (m[15] !== undefined) {
      const url = m[15].startsWith('www.') ? 'https://' + m[15] : m[15];
      html = `<a class="node-link" data-href="${esc(url)}">${esc(m[15])}</a>`;
    } else if (m[17] !== undefined || m[19] !== undefined) {
      const pre = m[16] ?? m[18];
      const tag = m[17] ?? m[19];
      // "[%Airu creados por @Eru]": el tag después del corchete empieza una relación
      if (pre === '[') {
        REL_AT.lastIndex = start;
        const rm = REL_AT.exec(text);
        const rel = rm && parseRelationText(rm[1]);
        if (rel) {
          out += esc(text.slice(last, start)) + relHtml(rel, rm[1], ctx, depth);
          last = REL_AT.lastIndex; TOKEN.lastIndex = last; continue;
        }
      }
      // "$x$" es una fórmula, no el tag $x
      if (tag[0] === '$') {
        MATH_AT.lastIndex = start + pre.length;
        const mm = MATH_AT.exec(text);
        if (mm) {
          out += esc(text.slice(last, start)) + esc(pre) + renderMath(mm[1], false);
          last = MATH_AT.lastIndex; TOKEN.lastIndex = last; continue;
        }
      }
      const tt = tagTypeOf(tag);
      const key = tag.toLowerCase();
      const note = tagNoteOf(key);
      // alias rápido "@Eru=Ilúvatar": el "=Ilúvatar" se ve solo al pasar el mouse
      const al = REL.alias.exec(text.slice(TOKEN.lastIndex));
      const alHtml = al ? `<span class="node-alias">${esc(al[0])}</span>` : '';
      html = esc(pre) + `<span class="node-tag" data-tag="${esc(key)}"${tt && tt.color ? ` style="--tag-c:${esc(tt.color)}"` : ''}${note ? ` title="${esc(note.length > 300 ? note.slice(0, 300) + '…' : note)}"` : ''}>${esc(tag)}${alHtml}</span>`;
      if (al) { out += esc(text.slice(last, start)) + html; last = TOKEN.lastIndex + al[0].length; TOKEN.lastIndex = last; continue; }
    } else if (m[20] !== undefined) {
      html = `<span class="node-bookdate" data-bd="${esc(m[20].trim())}" title="${esc(tr('Ver en la cronología'))}">⌛ ${esc(m[20].trim())}</span>`;
    } else if (m[21] !== undefined) {
      html = renderMath(m[21], false);
    } else if (m[22] !== undefined) {
      const rel = parseRelationText(m[22]);
      html = rel ? relHtml(rel, m[22], ctx, depth) : esc('[') + renderInline(m[22], ctx, depth + 1) + esc(']');
    } else if (m[23] !== undefined) {
      html = `<span class="node-spoiler" title="${esc(tr('Spoiler: clic para ver'))}">${render(m[23], ctx, depth + 1)}</span>`;
    }
    if (html === null) continue;
    out += esc(text.slice(last, start)) + html;
    last = start + m[0].length;
  }
  out += esc(text.slice(last));
  return out;
}

// ---------------- Relaciones [%Airu creados por @Eru] ----------------

const REL_MAX_WORDS = 6;
const REL_LIST_SEP = /^(\s*(?:,|y|e|and|et|und|ed|&)\s*)(?=\S)/i;

/**
 * Lo de adentro de unos corchetes como relación: un tag, unas palabras (la etiqueta) y uno o más
 * tags ("@Bran y @Elsa"), con un comentario opcional después de — : · o (. Si no, null.
 */
export function parseRelationText(inner) {
  let off = 0;
  // una lista de tags: "@Melkor", "@Melkor y @Ulmo", "@Bran, @Elsa" (cada uno puede traer su alias "=Otro")
  const list = () => {
    const out = [];
    for (;;) {
      const t = REL.tag.exec(inner.slice(off));
      if (!t) break;
      out.push(t[1]); off += t[1].length;
      const al = REL.alias.exec(inner.slice(off));
      if (al) off += al[0].length;
      const rest = inner.slice(off);
      const sep = REL_LIST_SEP.exec(rest);
      if (sep && REL.tag.test(rest.slice(sep[1].length))) { off += sep[1].length; continue; }
      break;
    }
    return out;
  };
  off = inner.length - inner.replace(/^\s+/, '').length;
  const from = list();
  if (!from.length) return null;
  const lm = REL.label.exec(inner.slice(off));
  if (!lm) return null;
  const ls = off + lm[0].indexOf(lm[1]);
  let raw = lm[1];
  off += lm[0].length;
  const to = list();
  if (!to.length) return null;
  // "hijo de/padre de": nombre al revés; "casado con/=": simétrica
  raw = raw.replace(/[:,;–—-]+\s*$/, '');
  const le = ls + raw.length;
  const slash = raw.indexOf('/');
  const label = (slash < 0 ? raw : raw.slice(0, slash)).trim();
  let inverse = slash < 0 ? '' : raw.slice(slash + 1).trim();
  if (inverse === '=') inverse = label;
  const words = label.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > REL_MAX_WORDS || /[.!?()[\]/]/.test(label)) return null;
  if (inverse && (inverse.split(/\s+/).length > REL_MAX_WORDS || /[.!?()[\]/]/.test(inverse))) return null;
  const tail = inner.slice(off).trim();
  let note = '';
  if (tail) {
    const c = /^(?:—|–|-|:|·|\(|,)\s*(.*?)\)?$/.exec(tail);
    if (!c) return null;
    note = c[1].trim();
  }
  const low = (x) => x.toLowerCase();
  return { from: from.map(low), label: low(label), inverse: low(inverse), to: to.map(low), note, ls, le, slash: slash < 0 ? -1 : ls + slash };
}

function relHtml(rel, inner, ctx, depth) {
  const title = esc(tr('Relación: {0} {1} {2}', rel.from.join(', '), rel.label, rel.to.join(', ')) + (rel.inverse ? (rel.inverse === rel.label ? ' (↔)' : ' (↔ ' + rel.inverse + ')') : ''));
  // la parte "/padre de" se ve solo al pasar el mouse
  const body = rel.slash < 0 ? renderInline(inner, ctx, depth + 1)
    : renderInline(inner.slice(0, rel.slash), ctx, depth + 1) + `<span class="node-relinv">${esc(inner.slice(rel.slash, rel.le))}</span>` + renderInline(inner.slice(rel.le), ctx, depth + 1);
  return `<span class="node-rel" title="${title}">${body}</span>`;
}

/** Todas las relaciones entre corchetes de un texto (en cualquier parte del ítem o la nota). */
export function parseRelations(text) {
  const out = [];
  if (!text || !text.includes('[')) return out;
  REL.all.lastIndex = 0;
  let m;
  while ((m = REL.all.exec(text))) { const r = parseRelationText(m[1]); if (r) out.push(r); }
  return out;
}

/** Título Markdown al inicio ("# ", "## ", "### "): devuelve [nivel, texto]. */
export function mdHeading(text) {
  const m = /^(#{1,3}) (.*)$/s.exec(text);
  return m ? [m[1].length, m[2]] : [0, text];
}

/** Extrae los tags de un texto. */
export function extractTags(text, into) {
  const re = new RegExp(TAG_RE_SRC, 'gu');
  // las fórmulas $…$ y el código no tienen tags
  text = (text || '').replace(/```[\s\S]*?```|`[^`\n]+`|\$\$[^$]+\$\$|(?<![\\$\w])\$[^\s$](?:[^$\n]*?[^\s$\\])?\$(?![\d$])/g, ' ');
  let m;
  while ((m = re.exec(text))) {
    const t = m[2].toLowerCase();
    into.set(t, (into.get(t) || 0) + 1);
  }
  return into;
}

/** Alias escritos en el texto ("@Eru=Ilúvatar"): agrega alias → tag a `into`. */
export function extractAliases(text, into) {
  if (!text || !text.includes('=')) return into;
  const re = new RegExp(TAG_RE_SRC, 'gu');
  let m;
  while ((m = re.exec(text))) {
    const al = REL.alias.exec(text.slice(re.lastIndex));
    if (al) for (const a of al[0].split('=').filter(Boolean)) into.set((m[2][0] + a).toLowerCase(), m[2].toLowerCase());
  }
  return into;
}

/** Texto plano (sin marcas) para el título de la ventana, breadcrumbs, etc. */
export function plain(text) {
  return (text || '')
    .replace(/^#{1,3}\s+/, '') // cabecera ### al principio
    .replace(/(^|\n)> ?/g, '$1') // citas
    .replace(/```[^\n`]*\n?([\s\S]*?)```/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/!!\(([^()\n]*[0-9A-Za-zÀ-ÿ][^()\n]*)\)/g, '$1')
    .replace(/\*\*|__|~~|==|\|\||`/g, '')
    .replace(/!\((\d{4}-\d{2}-\d{2}[^)]*)\)/g, (_, d) => { const p = parseDateToken(d); return p ? formatDate(p) : d; });
}
