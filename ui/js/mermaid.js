// Diagramas Mermaid: los bloques ```mermaid se dibujan como SVG.
// La librería (vendor/mermaid.min.js, ~5 MB) se carga solo la primera vez que aparece un diagrama.

let loading = null;
let counter = 0;
const cache = new Map(); // tema + código -> svg (o error)

function load() {
  if (window.mermaid) return Promise.resolve(window.mermaid);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/mermaid.min.js';
      s.onload = () => resolve(window.mermaid);
      s.onerror = () => reject(new Error('No se pudo cargar Mermaid'));
      document.head.append(s);
    });
  }
  return loading;
}

const isDark = () => document.body.classList.contains('theme-dark');
let configuredFor = null;

async function draw(el, force = false) {
  const code = el.dataset.code || '';
  const theme = isDark() ? 'dark' : 'default';
  const key = theme + '\n' + code;
  el.classList.add('is-done');
  let res = cache.get(key);
  if (!res) {
    try {
      const mermaid = await load();
      if (configuredFor !== theme) {
        mermaid.initialize({ startOnLoad: false, theme, securityLevel: 'strict', suppressErrorRendering: true, fontFamily: getComputedStyle(document.body).fontFamily });
        configuredFor = theme;
      }
      if (!code.trim()) throw new Error('el bloque está vacío');
      const id = 'td-mermaid-' + (++counter);
      try {
        const { svg } = await mermaid.render(id, code);
        res = { svg };
      } finally {
        // Si falla, Mermaid deja su dibujo de error suelto en el body: se borra.
        document.getElementById(id)?.remove();
        document.getElementById('d' + id)?.remove();
      }
    } catch (e) {
      res = { error: String((e && e.message) || e).split('\n').slice(0, 3).join('\n') };
    }
    cache.set(key, res);
  }
  if (!el.isConnected && !force) return;
  if (res.svg) { el.innerHTML = res.svg; el.classList.remove('is-error'); }
  else { el.textContent = 'Error en el diagrama: ' + res.error; el.classList.add('is-error'); }
}

function scan(root) {
  root.querySelectorAll('.node-mermaid:not(.is-done)').forEach(draw);
}

/** Dibuja todos los diagramas de un elemento aunque no esté en la página (para exportar). */
export function drawMermaidNow(root) { return Promise.all([...root.querySelectorAll('.node-mermaid')].map(el => draw(el, true))); }

/** Dibuja una vez los diagramas de un elemento (por ejemplo la vista rápida). */
export function drawMermaidIn(root) { scan(root); }

/** Observa el documento y dibuja los diagramas nuevos (y los vuelve a dibujar al cambiar de tema). */
export function watchMermaid(root) {
  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => scan(root), 30); })
    .observe(root, { childList: true, subtree: true });
  new MutationObserver(() => {
    root.querySelectorAll('.node-mermaid.is-done').forEach(el => el.classList.remove('is-done'));
    scan(root);
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  scan(root);
}
