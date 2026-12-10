// Pines y dibujos de "Anotar imagen" encima de la imagen que se ve en el ítem.
// Antes solo se veían al abrir el anotador; ahora la miniatura los muestra (escalados).
import { api } from './api.js';
import { drawShape, drawPin } from './draw.js';
import { PIN_COLORS } from './map.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const cache = new Map(); // fileId -> Promise<anotaciones>
let gen = 0;            // sube cada vez que cambia alguna anotación

function annsOf(fileId) {
  if (!cache.has(fileId)) cache.set(fileId, api.pdfAnnotations(fileId).catch(() => []));
  return cache.get(fileId);
}

// cualquier cambio en las anotaciones invalida la caché y redibuja
for (const k of ['savePdfAnnotation', 'deletePdfAnnotation']) {
  const orig = api[k];
  api[k] = async (...args) => {
    const r = await orig.apply(api, args);
    const fileId = args[0] && args[0].file_id;
    if (fileId) cache.delete(fileId); else cache.clear();
    gen++;
    refreshSoon();
    return r;
  };
}

let roots = new Set(), app = null, timer = null;
function refreshSoon() { clearTimeout(timer); timer = setTimeout(() => roots.forEach(r => { if (r.isConnected) scan(r, true); }), 80); }

const fileIdOf = (img) => {
  const src = img.dataset.src || '';
  return src.startsWith('tdimg:') ? src.slice(6) : null;
};

async function overlay(img, force) {
  const fileId = fileIdOf(img);
  if (!fileId) return;
  if (!force && img.dataset.ann === String(gen)) return;
  img.dataset.ann = String(gen);
  const all = await annsOf(fileId);
  const shapes = all.filter(a => a.kind === 'shape');
  const pins = all.filter(a => a.kind === 'pin');
  let wrap = img.parentElement && img.parentElement.classList.contains('node-annwrap') ? img.parentElement : null;
  const old = wrap && wrap.querySelector('svg.node-ann');
  if (!shapes.length && !pins.length) { if (old) old.remove(); return; }
  if (!img.complete || !img.naturalWidth) await new Promise(res => { img.addEventListener('load', res, { once: true }); img.addEventListener('error', res, { once: true }); });
  const W = img.naturalWidth, H = img.naturalHeight;
  if (!W || !H || !img.isConnected) return;
  if (!wrap) {
    wrap = document.createElement('span');
    wrap.className = 'node-annwrap';
    img.replaceWith(wrap);
    wrap.append(img);
  }
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('class', 'node-ann');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  for (const a of shapes) {
    let sh; try { sh = JSON.parse(a.rects); } catch { continue; }
    if (sh) drawShape(svg, sh, W, H);
  }
  for (const a of pins) {
    const st = app && app.stores && app.stores.get(a.doc_id);
    const n = st ? st.get(a.node_id) : undefined;
    if (st && !n) continue; // marcador de un ítem borrado
    let p; try { const r = JSON.parse(a.rects)[0]; p = { x: r[0], y: r[1] }; } catch { continue; }
    drawPin(svg, { x: p.x, y: p.y, color: PIN_COLORS[(n && n.color) || 0], label: '' }, W, H, false);
  }
  if (old) old.replaceWith(svg); else wrap.append(svg);
}

function scan(root, force = false) {
  root.querySelectorAll('img.node-image[data-src^="tdimg:"]').forEach(img => overlay(img, force));
}

/** Observa un elemento (el documento, la vista rápida) y dibuja las anotaciones de sus imágenes. */
export function watchAnnotations(root, theApp) {
  app = theApp || app;
  roots.add(root);
  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => scan(root), 40); })
    .observe(root, { childList: true, subtree: true });
  scan(root);
}

/** Para la exportación HTML: dibuja ya, sin esperar. */
export async function drawAnnotationsNow(root) {
  await Promise.all([...root.querySelectorAll('img.node-image[data-src^="tdimg:"]')].map(img => overlay(img, true)));
}
