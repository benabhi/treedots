// Convierte el texto de un ítem (sintaxis tipo Markdown de Dynalist) en HTML.
import { icons } from './icons.js';
import { formatDate, parseDateToken } from './dates.js';
import { t as tr } from './i18n.js';

export function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Regex maestra: cada alternativa es un tipo de token. El orden define la prioridad.
const TOKEN_SRC = [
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
  /(^|[\s(\[,;])([#@][\p{L}\p{N}_][\p{L}\p{N}_\-.\/]*[\p{L}\p{N}_])/.source, // 16,17 tag (2+ chars)
  /(^|[\s(\[,;])([#@][\p{L}\p{N}_])(?![\p{L}\p{N}_])/.source,    // 18,19 tag de 1 char
  /!!\(([^()\n]{1,40}\d[^()\n]{0,40})\)/.source,                   // 20 fecha del libro !!(T.E. 3018)
  /(?<![\\$\w])\$([^\s$](?:[^$\n]*?[^\s$\\])?)\$(?![\d$])/.source,   // 21 fórmula en línea $x^2$ (no "$100 y $200")
].join('|');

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
export function render(text, ctx = {}, depth = 0) {
  if (!text) return '';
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
        (lang ? `<span class="node-codeblock-lang">${esc(lang)}</span>` : '') + `</div>`;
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
      html = `<a class="node-link${internal ? ' is-internal' : ''}" data-href="${esc(url)}">${depth < 3 ? render(internal ? m[7].replace(/^#{1,3}\s+/, '') : m[7], ctx, depth + 1) : esc(m[7])}</a>`;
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
      html = esc(pre) + `<span class="node-tag" data-tag="${esc(tag.toLowerCase())}">${esc(tag)}</span>`;
    } else if (m[20] !== undefined) {
      html = `<span class="node-bookdate" data-bd="${esc(m[20].trim())}" title="${esc(tr('Ver en la cronología'))}">⌛ ${esc(m[20].trim())}</span>`;
    } else if (m[21] !== undefined) {
      html = renderMath(m[21], false);
    }
    if (html === null) continue;
    out += esc(text.slice(last, start)) + html;
    last = start + m[0].length;
  }
  out += esc(text.slice(last));
  return out;
}

/** Título Markdown al inicio ("# ", "## ", "### "): devuelve [nivel, texto]. */
export function mdHeading(text) {
  const m = /^(#{1,3}) (.*)$/s.exec(text);
  return m ? [m[1].length, m[2]] : [0, text];
}

/** Extrae los tags de un texto. */
export function extractTags(text, into) {
  const re = /(^|[\s(\[,;])([#@][\p{L}\p{N}_][\p{L}\p{N}_\-.\/]*[\p{L}\p{N}_]|[#@][\p{L}\p{N}_](?![\p{L}\p{N}_]))/gu;
  let m;
  while ((m = re.exec(text))) {
    const t = m[2].toLowerCase();
    into.set(t, (into.get(t) || 0) + 1);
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
    .replace(/!!\(([^()\n]*\d[^()\n]*)\)/g, '$1')
    .replace(/\*\*|__|~~|==|`/g, '')
    .replace(/!\((\d{4}-\d{2}-\d{2}[^)]*)\)/g, (_, d) => { const p = parseDateToken(d); return p ? formatDate(p) : d; });
}
