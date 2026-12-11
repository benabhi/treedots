// treedots — arranque de la interfaz, panel lateral, ajustes, ayuda y atajos globales.
import { api, isTauri } from './api.js';
import { icons } from './icons.js';
import { DocStore, uid } from './store.js';
import { Outline } from './outline.js';
import { plain, extractTags, mdHeading, render, renderMath, setTagTypes, setTodoWords, getTodoWords, getTagTypes, tagSymbols, tagTypeOf, setTagNoteLookup, DEFAULT_TAG_TYPES, RESERVED_SYMS, extractAliases } from './markup.js';
import { drawMermaidIn } from './mermaid.js';
import { openPalette, runBackup, startAutoBackup, backupSettingsRows, toggleFocus, openJournal, quickCapture, exportHtml, printPdf, openWelcome, templateSettingsRows, useTemplate, removeTemplate, checkForUpdates, startUpdateChecks } from './features.js';
import { openPdf, openPdfLink } from './pdf.js';
import { updateDocLinks, renameTag } from './rename.js';
import { renderTasks, refreshTaskBadge } from './tasks.js';
import { openTagPage, closePage, canonTag, tagNames, showPage, pageHeader } from './tagpage.js';
import { openRelations, inversesText, setInversesText } from './relations.js';
import { openChronology, editEras } from './chrono.js';
import { runShortcut, shortcutRows, shownKey } from './keys.js';
import { installMirrors } from './mirror.js';
import { installA11y } from './a11y.js';
import { openMapLink } from './map.js';
import { openEpubLink } from './epub.js';
import { Scratch } from './scratch.js';
import { ex, groupMembers, groupName, docGate, resealDoc, sealOpenItems, showDocBanner, docMenuItems } from './protect.js';
import { ensureUnlocked, securityRows } from './security.js';
import { parseQuery, hasFilters, baseQuery, matches, FILTER_HELP, FILTER_HELP_EN } from './search.js';
import { h, showMenu, isMenuOpen, modal, confirmDialog, promptDialog, toast, tooltip, lightbox } from './ui.js';
import { t as tr, locale, lang, LANGS, setLang, translateDom } from './i18n.js';

const isMac = navigator.platform.includes('Mac');
const mod = (e) => (isMac ? e.metaKey : e.ctrlKey);

const FONT_SIZES = {
  small: { fs: 14, lh: 18, note: 13, noteLh: 16, title: 24, titleLh: 30, small: 13, bullet: 20 },
  medium: { fs: 16, lh: 20, note: 14, noteLh: 17, title: 26, titleLh: 32, small: 14, bullet: 21 },
  normal: { fs: 18, lh: 22, note: 15, noteLh: 18, title: 28, titleLh: 34, small: 16, bullet: 22 },
  large: { fs: 20, lh: 25, note: 17, noteLh: 21, title: 31, titleLh: 38, small: 17, bullet: 24 },
};
// Fuentes: [etiqueta, familia CSS, grupo]. Las de "Incluidas" vienen con la app (ui/fonts/extra),
// así se ven igual en Windows y Linux aunque no estén instaladas.
const SANS = '"Source Sans 3", "Segoe UI", sans-serif';
const SERIF = '"Source Serif 4", Georgia, "Times New Roman", serif';
const FONT_LIST = [
  ['default', 'Source Sans 3', SANS, 'Sans serif'],
  ['inter', 'Inter', 'Inter, ' + SANS, 'Sans serif'],
  ['opensans', 'Open Sans', '"Open Sans", ' + SANS, 'Sans serif'],
  ['roboto', 'Roboto', 'Roboto, ' + SANS, 'Sans serif'],
  ['lato', 'Lato', 'Lato, ' + SANS, 'Sans serif'],
  ['segoe', 'Segoe UI (Windows)', '"Segoe UI", ' + SANS, 'Sans serif'],
  ['system', tr('Del sistema'), 'system-ui, -apple-system, "Segoe UI", sans-serif', 'Sans serif'],
  ['times', 'Tinos', 'Tinos, "Times New Roman", Times, ' + SERIF, 'Serif'],
  ['sourceserif', 'Source Serif 4', SERIF, 'Serif'],
  ['merriweather', 'Merriweather', 'Merriweather, ' + SERIF, 'Serif'],
  ['lora', 'Lora', 'Lora, ' + SERIF, 'Serif'],
  ['baskerville', 'Libre Baskerville', '"Libre Baskerville", ' + SERIF, 'Serif'],
  ['serif', 'Georgia', 'Georgia, ' + SERIF, 'Serif'],
];
const FONTS = Object.fromEntries(FONT_LIST.map(([k, , css]) => [k, css]));
// Nombres de los tipos de tag por defecto (para que entren en las traducciones).
const DEFAULT_SETTINGS = { theme: 'light', fontSize: 'normal', font: 'default', showChecked: true, paneWidth: 230, pane: 'files', paneOpen: true, lastDoc: null, zooms: {}, bookmarks: [], threading: true, spellcheck: true };
const MANUAL_URL = 'https://github.com/benabhi/treedots/blob/main/docs/manual.md';
const TAG_TYPE_NAMES = () => [tr('Personas'), tr('Temas'), tr('Lugares'), tr('Objetos y dinero'), tr('Grupos y facciones'), tr('Misterios y preguntas')];
FONTS.source = SANS; // valor guardado por versiones anteriores

class App {
  constructor() {
    this.docs = [];
    this.store = null;
    this.stores = new Map();
    this.settings = { ...DEFAULT_SETTINGS, zooms: {}, bookmarks: [] };
    this.paneEl = document.getElementById('pane');
    this.paneContent = this.paneEl.querySelector('.Pane-content');
    this.ribbon = document.getElementById('ribbon');
    this.status = document.getElementById('status');
    this.help = document.getElementById('help');
    this.saveState = 'saved';
    this.tagCache = null;
    this.mirrorClip = null;
    installMirrors(this);
  }

  async init() {
    translateDom();
    await ensureUnlocked();
    try {
      const rows = await api.getSettings();
      for (const [k, v] of rows) { try { this.settings[k] = JSON.parse(v); } catch { this.settings[k] = v; } }
    } catch (e) { console.error(e); }
    // el idioma elegido viaja en la base: si esta PC no lo tiene guardado, se aplica y se recarga
    try {
      const want = this.settings.lang;
      if (want && want !== (localStorage.getItem('treedots-lang') || 'auto')) { setLang(want); location.reload(); return; }
    } catch { /* nada */ }
    this.applyAppearance();
    this.applyZoom();
    this.outline = new Outline(this);
    this.buildRibbon();
    this.scratch = new Scratch(this);
    this.cmd = { palette: () => openPalette(this), journal: () => openJournal(this), focus: () => toggleFocus(this) };
    this.buildStatus();
    this.bindGlobalKeys();
    installA11y(this);
    this.bindPaneResize();
    await this.reloadDocs();
    if (!this.docs.length && !this.settings.welcomed) {
      this.setSetting('welcomed', true);
      try { await openWelcome(this); } catch (e) { console.error(e); }
    }
    const first = this.docs.find(d => d.id === this.settings.lastDoc && d.kind === 'doc') || this.docs.find(d => d.kind === 'doc');
    if (this.store) { /* ya abierto (bienvenida) */ }
    else if (first) await this.openDoc(first.id);
    else this.showEmpty();
    if (this.settings.scratchOpen && this.store) this.scratch.open();
    this.renderPane();
    startAutoBackup(this);
    startUpdateChecks(this);
    this.warnOpenElsewhere();
    try { api.onQuickCapture(() => quickCapture(this)); } catch (e) { console.warn(e); }
    window.addEventListener('beforeunload', () => { if (this.store) this.store.flush(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.store) this.store.flush(); });
  }

  setSetting(key, value) {
    this.settings[key] = value;
    api.setSetting(key, JSON.stringify(value)).catch(console.error);
  }

  // ---------------- Apariencia ----------------

  /** Tipos de tag (símbolo, nombre, color) y descripción al pasar el mouse. */
  applyTagTypes() {
    setTagTypes(this.settings.tagTypes);
    setTodoWords(this.settings.todoWords);
    setTagNoteLookup((k) => { const n = this.settings.tagNotes || {}; return n[canonTag(this, k)] || n[k] || ''; });
  }

  applyAppearance() {
    const s = this.settings;
    this.applyTagTypes();
    document.body.classList.toggle('theme-dark', s.theme === 'dark');
    document.body.classList.toggle('theme-light', s.theme !== 'dark');
    document.body.classList.toggle('has-threading', s.threading !== false);
    document.getElementById('hl-theme').href = s.theme === 'dark' ? 'vendor/hl-dark.css' : 'vendor/hl-light.css';
    const f = FONT_SIZES[s.fontSize] || FONT_SIZES.normal;
    const root = document.documentElement.style;
    root.setProperty('--fs', f.fs + 'px'); root.setProperty('--lh', f.lh + 'px');
    root.setProperty('--note-fs', f.note + 'px'); root.setProperty('--note-lh', f.noteLh + 'px');
    root.setProperty('--title-fs', f.title + 'px'); root.setProperty('--title-lh', f.titleLh + 'px');
    root.setProperty('--small-fs', f.small + 'px'); root.setProperty('--bullet', f.bullet + 'px');
    root.setProperty('--font', FONTS[s.font] || FONTS.default);
    this.paneEl.style.width = (s.paneWidth || 230) + 'px';
    this.paneEl.classList.toggle('is-collapsed', !s.paneOpen);
    document.getElementById('pane-resizer').classList.toggle('is-hidden', !s.paneOpen);
    if (this.ribbonButtons) this.updateRibbon();
  }

  /** Zoom general de la ventana (dir: 1 acercar, -1 alejar, 0 restablecer). */
  zoomUi(dir) {
    const steps = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5];
    const cur = Number(this.settings.uiZoom) || 1;
    let i = steps.findIndex(s => Math.abs(s - cur) < 0.001);
    if (i < 0) i = steps.indexOf(1);
    const next = dir === 0 ? 1 : steps[Math.max(0, Math.min(steps.length - 1, i + dir))];
    this.setSetting('uiZoom', next);
    this.applyZoom(true);
  }

  applyZoom(announce = false) {
    const z = Number(this.settings.uiZoom) || 1;
    const wv = window.__TAURI__ && window.__TAURI__.webview;
    if (wv && wv.getCurrentWebview) {
      wv.getCurrentWebview().setZoom(z).catch(() => { document.documentElement.style.zoom = z; });
    } else {
      document.documentElement.style.zoom = z;
    }
    if (announce) toast(tr("Zoom {0}%", Math.round(z * 100)), 900);
    this.updateZoomStatus();
  }

  /** En la barra de estado solo aparece cuando el zoom no es 100%. */
  updateZoomStatus() {
    if (!this.statusZoom) return;
    const z = Number(this.settings.uiZoom) || 1;
    const off = Math.abs(z - 1) < 0.001 || (this.settings.statusHidden || []).includes('zoom');
    this.statusZoom.classList.toggle('u-hidden', off);
    this.statusZoom.textContent = tr('Zoom {0}%', Math.round(z * 100));
  }

  toggleTheme() {
    this.setSetting('theme', this.settings.theme === 'dark' ? 'light' : 'dark');
    this.applyAppearance();
  }

  // ---------------- Barra lateral (ribbon) ----------------

  buildRibbon() {
    const top = this.ribbon.querySelector('.Ribbon-top');
    const bottom = this.ribbon.querySelector('.Ribbon-bottom');
    const btn = (icon, title, action, key) => {
      const b = h('div', { class: 'RibbonButton', html: icons[icon] });
      b.addEventListener('click', (e) => action(e, b));
      tooltip(b, title);
      if (key) this.ribbonButtons[key] = b;
      return b;
    };
    this.ribbonButtons = {};
    // sin logo: ya está en la barra de la ventana. La guía se crea sola en el primer inicio (y sigue en Comandos)
    // Los de arriba se ordenan arrastrando y se ocultan con clic derecho (settings ribbonOrder / ribbonHidden).
    this.ribbonDefs = [
      ['files', 'files', tr('Archivos (Ctrl+Shift+F)'), () => this.togglePane('files'), 'files'],
      ['bookmarks', 'star', tr('Marcadores (Ctrl+Shift+B)'), () => this.togglePane('bookmarks'), 'bookmarks'],
      ['tags', 'tag', tr('Tags'), () => this.togglePane('tags'), 'tags'],
      ['index', 'headings', tr('Índice del documento (Ctrl+Shift+I)'), () => this.togglePane('index'), 'index'],
      ['tasks', 'checkbox', tr('Tareas y "Para hacer" (Ctrl+Shift+K)'), () => this.togglePane('tasks'), 'tasks'],
      ['templates', 'template', tr('Plantillas'), () => this.togglePane('templates'), 'templates'],
      ['search', 'search', tr('Buscar en todos los documentos (Ctrl+Shift+O)'), () => this.itemFinder(''), null],
      ['journal', 'journal', tr('Diario: hoy (Ctrl+Shift+J)'), () => openJournal(this), null],
      ['chrono', 'hourglass', tr('Cronología (Ctrl+Shift+T)'), () => openChronology(this), null],
      ['command', 'command', tr('Comandos (Ctrl+Shift+P)'), () => openPalette(this), null],
    ];
    this.ribbonTopEls = new Map(this.ribbonDefs.map(([id, icon, title, action, key]) => {
      const b = btn(icon, title, action, key);
      b.dataset.rib = id;
      return [id, b];
    }));
    this.layoutRibbon();
    this.ribbon.addEventListener('contextmenu', (e) => { e.preventDefault(); this.ribbonMenu(e); });
    this.bindRibbonDrag(top);
    bottom.append(
      btn('help', tr('Atajos y formato (Ctrl+/)'), () => this.toggleHelp(), 'help'),
      btn('database', tr('Datos: exportar, importar, copia de seguridad'), (e, b) => this.dataMenu(b.getBoundingClientRect()), null),
      btn(this.settings.theme === 'dark' ? 'sun' : 'moon', tr('Cambiar tema claro/oscuro'), () => this.toggleTheme(), 'theme'),
      btn('gear', tr('Configuración (Ctrl+,)'), () => this.openSettings(), null),
    );
    this.updateRibbon();
  }

  /** Nombres para el menú de la barra lateral. */
  ribbonLabel(id) {
    return { files: tr('Documentos'), bookmarks: tr('Marcadores'), tags: tr('Tags'), index: tr('Índice'), tasks: tr('Tareas'), templates: tr('Plantillas'), search: tr('Buscar en todo'),
      journal: tr('Diario'), chrono: tr('Cronología'), command: tr('Comandos'), relations: tr('Relaciones') }[id] || id;
  }

  ribbonOrder() {
    const ids = this.ribbonDefs.map(d => d[0]);
    const saved = (this.settings.ribbonOrder || []).filter(id => ids.includes(id));
    return [...saved, ...ids.filter(id => !saved.includes(id))];
  }

  /** Pone los íconos de arriba en el orden guardado, sin los ocultos. */
  layoutRibbon() {
    const top = this.ribbon.querySelector('.Ribbon-top');
    const hidden = new Set(this.settings.ribbonHidden || []);
    top.textContent = '';
    for (const id of this.ribbonOrder()) if (!hidden.has(id)) top.append(this.ribbonTopEls.get(id));
  }

  ribbonMenu(e) {
    const hidden = new Set(this.settings.ribbonHidden || []);
    const items = this.ribbonOrder().map(id => ({ label: this.ribbonLabel(id), icon: hidden.has(id) ? null : 'check', action: () => {
      const hiding = !hidden.has(id);
      hiding ? hidden.add(id) : hidden.delete(id);
      this.setSetting('ribbonHidden', [...hidden]);
      this.layoutRibbon();
      if (hiding) toast(tr('"{0}" oculto. Clic derecho en la barra para volver a mostrarlo', this.ribbonLabel(id)), 6000, { run: () => {
        this.setSetting('ribbonHidden', (this.settings.ribbonHidden || []).filter(x => x !== id));
        this.layoutRibbon();
      } });
    } }));
    items.push('-', { label: tr('Orden por defecto'), action: () => { this.setSetting('ribbonOrder', null); this.setSetting('ribbonHidden', null); this.layoutRibbon(); } });
    showMenu(items, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 });
  }

  /** Arrastrar un ícono de arriba para cambiarlo de lugar. */
  bindRibbonDrag(top) {
    let drag = null;
    const line = h('div', { class: 'RibbonDrop' });
    top.addEventListener('mousedown', (e) => {
      const b = e.target.closest('.RibbonButton');
      if (!b || e.button !== 0) return;
      drag = { b, y: e.clientY, on: false };
    });
    window.addEventListener('mousemove', (e) => {
      if (!drag) return;
      if (!drag.on) {
        if (Math.abs(e.clientY - drag.y) < 5) return;
        drag.on = true;
        drag.b.classList.add('is-dragging');
        document.body.classList.add('is-ribbonDrag');
      }
      const btns = [...top.querySelectorAll('.RibbonButton')].filter(x => x !== drag.b);
      let before = null;
      for (const x of btns) { const r = x.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { before = x; break; } }
      drag.before = before;
      if (before) top.insertBefore(line, before); else top.append(line);
    });
    window.addEventListener('mouseup', () => {
      if (!drag) return;
      const d = drag; drag = null;
      line.remove();
      if (!d.on) return;
      d.b.classList.remove('is-dragging');
      document.body.classList.remove('is-ribbonDrag');
      // que el clic de soltar no active el botón
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      d.b.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => d.b.removeEventListener('click', stop, { capture: true }), 50);
      const order = this.ribbonOrder().filter(id => id !== d.b.dataset.rib);
      const at = d.before ? order.indexOf(d.before.dataset.rib) : order.length;
      order.splice(at < 0 ? order.length : at, 0, d.b.dataset.rib);
      this.setSetting('ribbonOrder', order);
      this.layoutRibbon();
    });
  }

  updateRibbon() {
    const b = this.ribbonButtons;
    for (const k of ['files', 'bookmarks', 'tags', 'index', 'tasks', 'templates']) b[k] && b[k].classList.toggle('is-active', this.settings.paneOpen && this.settings.pane === k);
    b.help && b.help.classList.toggle('is-active', !this.help.classList.contains('u-hidden'));
    if (b.theme) b.theme.innerHTML = this.settings.theme === 'dark' ? icons.sun : icons.moon;
  }

  togglePane(which) {
    if (this.settings.paneOpen && this.settings.pane === which) this.setSetting('paneOpen', false);
    else { this.setSetting('paneOpen', true); this.setSetting('pane', which); }
    this.applyAppearance();
    this.renderPane();
  }

  bindPaneResize() {
    const rz = document.getElementById('pane-resizer');
    rz.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const startX = e.clientX, startW = this.paneEl.getBoundingClientRect().width;
      const move = (ev) => { const w = Math.max(160, Math.min(500, startW + ev.clientX - startX)); this.paneEl.style.width = w + 'px'; };
      const up = () => {
        document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
        this.setSetting('paneWidth', Math.round(this.paneEl.getBoundingClientRect().width));
      };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
  }

  // ---------------- Panel: archivos / marcadores / tags ----------------

  async reloadDocs() {
    this.docs = await api.listDocs();
  }

  renderPane() {
    const pane = this.settings.pane;
    const header = this.paneEl.querySelector('.Pane-headerText');
    const tb = this.paneEl.querySelector('.Pane-headerToolbar');
    tb.innerHTML = '';
    const tbtn = (icon, title, fn) => { const b = h('span', { class: 'Pane-headerButton', html: icons[icon], onclick: fn }); tooltip(b, title); return b; };
    if (pane === 'bookmarks') {
      header.textContent = tr('Marcadores');
      tb.append(tbtn('collapsePane', tr('Ocultar panel'), () => this.togglePane('bookmarks')));
      this.renderBookmarks();
    } else if (pane === 'index') {
      header.textContent = tr('Índice');
      tb.append(tbtn('collapsePane', tr('Ocultar panel (Ctrl+Shift+I)'), () => this.togglePane('index')));
      this.renderIndex();
    } else if (pane === 'templates') {
      header.textContent = tr('Plantillas');
      tb.append(tbtn('collapsePane', tr('Ocultar panel'), () => this.togglePane('templates')));
      this.renderTemplates();
    } else if (pane === 'tasks') {
      header.textContent = tr('Tareas');
      tb.append(tbtn('collapsePane', tr('Ocultar panel'), () => this.togglePane('tasks')));
      renderTasks(this).catch(e => console.error(e));
    } else if (pane === 'tags') {
      header.textContent = tr('Tags');
      tb.append(tbtn('collapsePane', tr('Ocultar panel'), () => this.togglePane('tags')));
      this.renderTags();
    } else {
      header.textContent = tr('Mis archivos');
      tb.append(
        tbtn('plus', tr('Nuevo documento'), () => this.newDoc('doc')),
        tbtn('newFolder', tr('Nueva carpeta'), () => this.newDoc('folder')),
        tbtn('search', tr('Buscar archivo (Ctrl+O)'), () => this.fileFinder()),
        tbtn('collapsePane', tr('Ocultar panel (Ctrl+Shift+F)'), () => this.togglePane('files')),
      );
      this.renderFiles();
    }
  }

  childrenDocs(parentId) {
    return this.docs.filter(d => (d.parent_id || null) === (parentId || null)).sort((a, b) => a.position - b.position);
  }

  renderFiles() {
    const c = this.paneContent;
    c.innerHTML = '';
    const walk = (parentId, depth) => {
      for (const d of this.childrenDocs(parentId)) {
        const isFolder = d.kind === 'folder';
        const row = h('div', { class: 'DocumentItem-header' + (this.store && this.store.id === d.id ? ' is-active' : ''), 'data-id': d.id, draggable: 'true', title: isFolder ? null : tr('Clic: abrir · Ctrl+clic: vista rápida a la derecha'), style: { paddingLeft: (6 + depth * 16) + 'px' } },
          h('span', { class: 'DocumentItem-arrow' + (d.collapsed ? ' is-collapsed' : ''), html: isFolder ? icons.arrowDown : '' }),
          h('span', { class: 'DocumentItem-icon', html: isFolder ? (d.collapsed ? icons.folder : icons.folderOpen) : icons.doc }),
          h('span', { class: 'DocumentItem-title', text: d.title || tr('Sin título') }),
          (ex(d).lock || ex(d).sec || ex(d).open) ? h('span', { class: 'DocumentItem-lock' + (ex(d).open ? ' is-open' : ''), html: ex(d).sec || ex(d).lock ? icons.lock : icons.unlock, title: ex(d).sec ? tr('Protegido con contraseña') : ex(d).open ? tr('Abierto con su contraseña') : tr('Solo lectura') }) : null,
          h('span', { class: 'DocumentItem-menuTrigger', html: icons.more }));
        row.addEventListener('click', (e) => {
          if (e.target.closest('.DocumentItem-menuTrigger')) { this.docMenu(d, e.target.closest('.DocumentItem-menuTrigger').getBoundingClientRect()); return; }
          if (row.querySelector('input')) return;
          if (isFolder) { d.collapsed = !d.collapsed; api.saveDoc(d); this.renderFiles(); }
          else if (e.ctrlKey || e.metaKey) this.peekDoc(d.id);
          else this.openDoc(d.id);
        });
        row.addEventListener('dblclick', (e) => { e.preventDefault(); this.inlineRename(d, row); });
        row.addEventListener('contextmenu', (e) => { e.preventDefault(); this.docMenu(d, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }); });
        this.bindDocDrag(row, d);
        c.append(row);
        if (isFolder && !d.collapsed) walk(d.id, depth + 1);
      }
    };
    walk(null, 0);
    if (!this.docs.length) c.append(h('div', { class: 'PaneEmpty', text: tr('No hay documentos. Creá uno con el botón +.') }));
  }

  bindDocDrag(row, d) {
    row.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/treedots-doc', d.id); e.dataTransfer.effectAllowed = 'move'; });
    const clear = () => row.classList.remove('is-dragover', 'is-dropbefore', 'is-dropafter');
    row.addEventListener('dragover', (e) => {
      if (![...e.dataTransfer.types].includes('text/treedots-doc')) return;
      e.preventDefault();
      clear();
      const r = row.getBoundingClientRect();
      const y = e.clientY - r.top;
      if (d.kind === 'folder' && y > r.height * 0.25 && y < r.height * 0.75) row.classList.add('is-dragover');
      else row.classList.add(y < r.height / 2 ? 'is-dropbefore' : 'is-dropafter');
    });
    row.addEventListener('dragleave', clear);
    row.addEventListener('drop', async (e) => {
      const id = e.dataTransfer.getData('text/treedots-doc');
      const mode = row.classList.contains('is-dragover') ? 'inside' : row.classList.contains('is-dropbefore') ? 'before' : 'after';
      clear();
      if (!id || id === d.id) return;
      e.preventDefault();
      const moving = this.docs.find(x => x.id === id);
      // evitar meter una carpeta dentro de sí misma
      let p = d.id; while (p) { if (p === id) return; p = (this.docs.find(x => x.id === p) || {}).parent_id; }
      if (mode === 'inside') {
        moving.parent_id = d.id;
        moving.position = (Math.max(0, ...this.childrenDocs(d.id).map(x => x.position)) + 1);
        d.collapsed = false; await api.saveDoc(d);
      } else {
        moving.parent_id = d.parent_id || null;
        const sibs = this.childrenDocs(moving.parent_id).filter(x => x.id !== id);
        const idx = sibs.indexOf(d) + (mode === 'after' ? 1 : 0);
        sibs.splice(idx, 0, moving);
        for (let i = 0; i < sibs.length; i++) { if (sibs[i].position !== i + 1 || sibs[i] === moving) { sibs[i].position = i + 1; await api.saveDoc(sibs[i]); } }
      }
      await api.saveDoc(moving);
      this.renderFiles();
    });
  }

  inlineRename(d, row) {
    const t = row.querySelector('.DocumentItem-title');
    const input = h('input', { value: d.title });
    t.innerHTML = ''; t.append(input);
    input.focus(); input.select();
    const done = (save) => {
      if (save && input.value.trim() !== d.title) this.renameDoc(d, input.value.trim());
      else this.renderFiles();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); done(false); } e.stopPropagation(); });
    input.addEventListener('blur', () => done(true));
  }

  renameDoc(d, title, { fromTitle = false } = {}) {
    // los enlaces [Título](treedots://doc/ID) se actualizan cuando se termina de escribir el nombre
    if (d.title !== title) {
      const p = this.pendingLinkRename;
      if (p && p.id !== d.id) this.applyLinkRename();
      if (!this.pendingLinkRename) this.pendingLinkRename = { id: d.id, from: d.title };
      clearTimeout(this.linkRenameTimer);
      this.linkRenameTimer = setTimeout(() => this.applyLinkRename(), fromTitle ? 1500 : 50);
    }
    d.title = title;
    const local = this.docs.find(x => x.id === d.id);
    if (local && local !== d) local.title = title;
    clearTimeout(this.renameTimer);
    this.renameTimer = setTimeout(() => api.saveDoc(local || d).catch(console.error), fromTitle ? 400 : 0);
    if (!fromTitle) {
      if (this.store && this.store.id === d.id && this.outline) this.outline.renderAll();
    }
    if (this.settings.pane === 'files') {
      const row = this.paneContent.querySelector(`.DocumentItem-header[data-id="${d.id}"] .DocumentItem-title`);
      if (row && !row.querySelector('input')) row.textContent = title || tr('Sin título');
      else if (!fromTitle) this.renderFiles();
    }
    this.updateTitle();
  }

  docMenu(d, rect) {
    const isFolder = d.kind === 'folder';
    showMenu([
      !isFolder ? { label: tr('Abrir'), icon: 'doc', action: () => this.openDoc(d.id) } : null,
      !isFolder ? { label: tr('Vista rápida a la derecha'), icon: 'open', shortcut: 'Ctrl+clic', action: () => this.peekDoc(d.id) } : null,
      { label: tr('Renombrar'), icon: 'note', action: () => { const row = this.paneContent.querySelector(`.DocumentItem-header[data-id="${d.id}"]`); if (row) this.inlineRename(d, row); } },
      isFolder ? { label: tr('Nuevo documento aquí'), icon: 'plus', action: () => this.newDoc('doc', d.id) } : null,
      isFolder ? { label: tr('Nueva carpeta aquí'), icon: 'newFolder', action: () => this.newDoc('folder', d.id) } : null,
      !isFolder ? { label: tr('Duplicar'), icon: 'copy', action: () => this.duplicateDoc(d) } : null,
      !isFolder ? { label: tr('Exportar…'), icon: 'export', action: () => this.exportDialog(d, d.id) } : null,
      !isFolder ? { label: tr('Exportar a HTML'), icon: 'export', action: () => exportHtml(this, d.id) } : null,
      !isFolder ? { label: tr('Exportar a HTML con contraseña…'), icon: 'key', action: () => exportHtml(this, d.id, { password: true }) } : null,
      !isFolder ? { label: tr('Imprimir o guardar como PDF'), icon: 'export', action: () => printPdf(this, d.id) } : null,
      !isFolder ? '-' : null,
      ...(!isFolder ? docMenuItems(this, d) : []),
      '-',
      { label: tr('Eliminar'), icon: 'trash', action: () => this.deleteDoc(d) },
    ], rect);
  }

  async newDoc(kind, parentId = null) {
    const sibs = this.childrenDocs(parentId);
    const d = { id: uid(), parent_id: parentId, kind, title: kind === 'folder' ? tr('Nueva carpeta') : tr('Sin título'), position: (Math.max(0, ...sibs.map(x => x.position)) + 1), collapsed: false, created: Date.now(), modified: Date.now() };
    await api.saveDoc(d);
    if (parentId) { const p = this.docs.find(x => x.id === parentId); if (p && p.collapsed) { p.collapsed = false; await api.saveDoc(p); } }
    await this.reloadDocs();
    if (!this.settings.paneOpen || this.settings.pane !== 'files') { this.setSetting('paneOpen', true); this.setSetting('pane', 'files'); this.applyAppearance(); }
    if (kind === 'doc') {
      await this.openDoc(d.id);
      this.renderPane();
      // editar el título directamente
      this.outline.edit(d.id, 'content', 0, d.title.length);
    } else {
      this.renderPane();
      const row = this.paneContent.querySelector(`.DocumentItem-header[data-id="${d.id}"]`);
      if (row) this.inlineRename(this.docs.find(x => x.id === d.id), row);
    }
  }

  async applyLinkRename() {
    clearTimeout(this.linkRenameTimer);
    const p = this.pendingLinkRename;
    this.pendingLinkRename = null;
    if (!p) return;
    const d = this.docs.find(x => x.id === p.id);
    if (d) await updateDocLinks(this, p.id, p.from, d.title).catch(console.error);
  }

  async duplicateDoc(d) {
    const nodes = await api.loadDoc(d.id);
    const nd = { ...d, id: uid(), title: d.title + tr(' (copia)'), position: d.position + 0.5, created: Date.now(), modified: Date.now() };
    const map = new Map(nodes.map(n => [n.id, uid()]));
    const copies = nodes.map(n => ({ ...n, id: map.get(n.id), doc_id: nd.id, parent_id: n.parent_id === d.id ? nd.id : map.get(n.parent_id) || nd.id }));
    await api.saveDoc(nd);
    await api.saveNodes(nd.id, copies, []);
    await this.reloadDocs();
    this.renderPane();
    toast(tr('Documento duplicado'));
  }

  async deleteDoc(d) {
    const ok = await confirmDialog(d.kind === 'folder' ? tr("¿Eliminar la carpeta \"{0}\" y todo su contenido?", d.title) : tr("¿Eliminar el documento \"{0}\"?", d.title), { okLabel: tr('Eliminar'), danger: true });
    if (!ok) return;
    if (this.store) await this.store.flush();
    await api.deleteDoc(d.id);
    this.stores.delete(d.id);
    await this.reloadDocs();
    if (this.store && !this.docs.some(x => x.id === this.store.id)) {
      this.store = null;
      const next = this.docs.find(x => x.kind === 'doc');
      if (next) await this.openDoc(next.id); else this.showEmpty();
    }
    this.tagCache = null;
    if (this.settings.paneOpen && this.settings.pane === 'tags') this.renderTags();
    this.settings.bookmarks = (this.settings.bookmarks || []).filter(b => this.docs.some(x => x.id === b.doc));
    this.setSetting('bookmarks', this.settings.bookmarks);
    this.renderPane();
  }

  renderBookmarks() {
    const c = this.paneContent;
    c.innerHTML = '';
    const bms = this.settings.bookmarks || [];
    const searches = this.settings.savedSearches || [];
    if (searches.length) {
      c.append(h('div', { class: 'PaneSection', text: tr('Búsquedas guardadas') }));
      searches.forEach((sv, i) => {
        const row = h('div', { class: 'DocumentItem-header SavedSearch', title: sv.q, style: { paddingLeft: '10px' } },
          h('span', { class: 'DocumentItem-icon', html: icons.search }),
          h('span', { class: 'DocumentItem-title', text: sv.name }),
          h('span', { class: 'DocumentItem-menuTrigger', html: icons.more }));
        row.addEventListener('click', (e) => {
          if (e.target.closest('.DocumentItem-menuTrigger')) {
            showMenu([{ label: tr('Quitar búsqueda'), icon: 'trash', action: () => { searches.splice(i, 1); this.setSetting('savedSearches', searches); this.renderBookmarks(); } }], e.target.closest('.DocumentItem-menuTrigger').getBoundingClientRect());
            return;
          }
          this.itemFinder(sv.q, { title: sv.name });
        });
        c.append(row);
      });
      if (bms.length) c.append(h('div', { class: 'PaneSection', text: tr('Marcadores') }));
    }
    if (!bms.length) { c.append(h('div', { class: 'PaneEmpty', text: tr('Sin marcadores. Usá "Agregar a marcadores" en el menú de un ítem.') })); return; }
    bms.forEach((b, i) => {
      const row = h('div', { class: 'DocumentItem-header', title: tr('Clic: ir · Ctrl+clic: vista rápida a la derecha'), style: { paddingLeft: '10px' } },
        h('span', { class: 'DocumentItem-icon', html: icons.star }),
        h('span', { class: 'DocumentItem-title', text: b.title }),
        h('span', { class: 'DocumentItem-menuTrigger', html: icons.more }));
      row.addEventListener('click', (e) => {
        if (e.target.closest('.DocumentItem-menuTrigger')) {
          showMenu([{ label: tr('Quitar marcador'), icon: 'trash', action: () => { const [b] = bms.splice(i, 1); this.setSetting('bookmarks', bms); this.renderBookmarks(); if (b) this.bookmarksChanged(b.node); } }], e.target.closest('.DocumentItem-menuTrigger').getBoundingClientRect());
          return;
        }
        if (e.ctrlKey || e.metaKey) this.peekDoc(b.doc, b.node);
        else this.goTo(b.doc, b.node, b.group ? { group: true } : { zoom: true });
      });
      c.append(row);
    });
  }

  renderTemplates() {
    const c = this.paneContent;
    c.innerHTML = '';
    c.dataset.view = 'templates';
    const list = this.settings.templates || [];
    if (!list.length) { c.append(h('div', { class: 'PaneEmpty', text: tr('Sin plantillas. En el menú del punto de un ítem elegí "Guardar como plantilla": sus hijos se copian cada vez que la uses.') })); return; }
    list.forEach((t) => {
      const d = this.docs.find(x => x.id === t.doc);
      const row = h('div', { class: 'DocumentItem-header TemplateItem', title: tr('Clic: usar en el documento abierto') },
        h('span', { class: 'DocumentItem-icon', html: icons.template }),
        h('span', { class: 'TemplateItem-text' },
          h('span', { class: 'DocumentItem-title', text: t.name }),
          h('span', { class: 'TemplateItem-sub', text: '/' + t.name.split(/\s+/)[0].toLowerCase() + (d ? ' · ' + (d.title || tr('Sin título')) : '') })),
        h('span', { class: 'DocumentItem-menuTrigger', html: icons.more, title: tr('Opciones') }));
      row.addEventListener('mousedown', (e) => e.preventDefault()); // no saca el foco del ítem que se edita
      row.addEventListener('click', (e) => {
        const trig = e.target.closest('.DocumentItem-menuTrigger');
        if (trig) {
          showMenu([
            { label: tr('Usar en el documento abierto'), icon: 'plus', action: () => useTemplate(this, t) },
            { label: tr('Ir a la plantilla'), icon: 'zoomIn', action: () => this.goTo(t.doc, t.node, { zoom: true }) },
            '-',
            { label: tr('Quitar de plantillas'), icon: 'trash', action: () => removeTemplate(this, t.node) },
          ], trig.getBoundingClientRect());
          return;
        }
        useTemplate(this, t);
      });
      c.append(row);
    });
  }

  addBookmark(docId, nodeId, { group = false } = {}) {
    const store = this.stores.get(docId);
    const n = store && store.get(nodeId);
    const title = group && store ? (groupName(store, nodeId) || tr('Grupo')) : n ? (plain(n.content).trim() || tr('Ítem')) : tr('Ítem');
    const bms = this.settings.bookmarks || [];
    if (bms.some(b => b.node === nodeId)) { toast(tr('Ya está en marcadores')); return; }
    bms.push({ doc: docId, node: nodeId, title: title.slice(0, 80), ...(group ? { group: true } : {}) });
    this.setSetting('bookmarks', bms);
    toast(tr('Agregado a marcadores'));
    this.bookmarksChanged(nodeId);
  }

  isBookmarked(nodeId) { return (this.settings.bookmarks || []).some(b => b.node === nodeId); }

  removeBookmark(nodeId) {
    const bms = (this.settings.bookmarks || []).filter(b => b.node !== nodeId);
    this.setSetting('bookmarks', bms);
    toast(tr('Quitado de marcadores'));
    this.bookmarksChanged(nodeId);
  }

  /** Redibuja el ítem (su punto pasa a estrella o vuelve a punto) y el panel. */
  bookmarksChanged(nodeId) {
    if (this.outline && this.store && this.store.get(nodeId) && this.outline.selfOf(nodeId)) this.outline.rerenderNode(nodeId);
    if (this.settings.paneOpen && this.settings.pane === 'bookmarks') this.renderBookmarks();
  }

  /** Enlaces entrantes: id del ítem (o del documento) → lugares que lo enlazan. */
  async backlinks() {
    const LINK = /treedots:\/\/(node|doc)\/([^?#\s)\]]+)/g;
    const add = (map, text, from) => {
      if (!text || !text.includes('treedots://')) return;
      for (const m of text.matchAll(LINK)) {
        const k = m[2];
        if (k === from.node) continue;
        const arr = map.get(k) || [];
        if (!arr.some(x => x.node === from.node)) arr.push(from);
        map.set(k, arr);
      }
    };
    if (!this.linkCache || Date.now() - this.linkCache.time > 60000) {
      const rows = await api.searchMany('treedots://').catch(() => []);
      this.linkCache = { time: Date.now(), rows };
    }
    const cur = this.store && this.docs.some(d => d.id === this.store.id) ? this.store : null;
    const map = new Map();
    for (const r of this.linkCache.rows) {
      if (cur && r.doc_id === cur.id) continue; // el documento abierto se toma de lo que hay en pantalla
      add(map, r.content, { doc: r.doc_id, node: r.node_id }); add(map, r.note, { doc: r.doc_id, node: r.node_id });
    }
    if (cur) for (const id of cur.walk(cur.id)) { const n = cur.get(id); if (n) { add(map, n.content, { doc: cur.id, node: id }); add(map, n.note, { doc: cur.id, node: id }); } }
    return map;
  }

  async allTags(force = false) {
    if (!this.tagCache || force || Date.now() - this.tagCache.time > 30000) {
      const map = new Map(), aliases = new Map();
      try {
        // un ítem con # y @ aparece en las dos búsquedas: contarlo una sola vez
        const seen = new Set();
        for (const q of tagSymbols()) for (const r of await api.searchMany(q)) {
          const key = r.doc_id + '/' + r.node_id;
          if (seen.has(key)) continue;
          seen.add(key);
          extractTags(r.content, map); extractTags(r.note, map);
          extractAliases(r.content, aliases); extractAliases(r.note, aliases);
        }
      } catch { /* nada */ }
      this.tagCache = { time: Date.now(), map, aliases };
    }
    // alias escritos en el texto: los de la base más los del documento abierto
    const aliases = new Map(this.tagCache.aliases || []);
    if (this.store) for (const id of this.store.walk(this.store.id)) { const n = this.store.get(id); if (n) { extractAliases(n.content, aliases); extractAliases(n.note, aliases); } }
    this.textAliases = aliases;
    // fusionar con los tags del documento actual (cambios recientes sin guardar)
    const merged = new Map(this.tagCache.map);
    // solo si el documento abierto sigue existiendo (al borrar el último, el esquema queda con el viejo)
    if (this.outline && this.store && this.outline.store === this.store && this.docs.some(d => d.id === this.store.id)) {
      const local = this.outline.collectTags(new Map());
      for (const [k, v] of local) if (!merged.has(k)) merged.set(k, v);
    }
    return merged;
  }

  async renderTags() {
    const c = this.paneContent;
    c.innerHTML = '';
    if (this.store) await this.store.flush();
    const raw = await this.allTags(true);
    // los alias suman al tag principal
    const tags = new Map(), also = new Map();
    for (const [t, n] of raw) {
      const c = canonTag(this, t);
      tags.set(c, (tags.get(c) || 0) + n);
      if (c !== t) also.set(c, [...(also.get(c) || []), t]);
    }
    const list = [...tags.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
    if (!list.length) { c.append(h('div', { class: 'PaneEmpty', text: tr('Todavía no hay tags. Escribí @alguien, #tema o &lugar en un ítem (los tipos están en Configuración → Tags).') })); return; }
    // una sección por tipo de tag, en el orden de Configuración → Tags
    const notes = this.settings.tagNotes || {};
    const closed = new Set(this.settings.tagGroupsClosed || []);
    for (const tt of getTagTypes()) {
      const part = list.filter(([t]) => t[0] === tt.sym);
      if (!part.length) continue;
      const isClosed = closed.has(tt.sym);
      const head = h('div', { class: 'TagGroup' + (isClosed ? ' is-closed' : ''), role: 'button', tabindex: '0', 'aria-expanded': String(!isClosed), style: { '--tag-c': tt.color || '' } },
        h('span', { class: 'TagGroup-arrow', html: icons.arrowDown }),
        h('span', { class: 'TagGroup-sym', text: tt.sym }),
        h('span', { class: 'TagGroup-name', text: tr(tt.name) }),
        h('span', { class: 'TagGroup-count', text: part.length }));
      head.addEventListener('click', () => {
        const cl = new Set(this.settings.tagGroupsClosed || []);
        if (cl.has(tt.sym)) cl.delete(tt.sym); else cl.add(tt.sym);
        this.setSetting('tagGroupsClosed', [...cl]);
        this.renderTags();
      });
      c.append(head);
      if (isClosed) continue;
      for (const [t, n] of part) {
        const note = notes[t] || '';
        const row = h('div', { class: 'TagItem' + (note ? ' has-note' : ''), 'data-tag': t, title: note || (also.has(t) ? tr('También: {0}', also.get(t).join(', ')) : tr('Abrir la página del tag')), style: { '--tag-c': tt.color || '' } },
          h('span', { class: 'TagItem-main' },
            h('span', { class: 'TagItem-name' }, h('span', { class: 'TagItem-tag', text: t }), also.has(t) ? h('small', { class: 'TagItem-alias', text: ' = ' + also.get(t).join(', ') }) : null),
            note ? h('span', { class: 'TagItem-note', text: note.split('\n')[0] }) : null),
          h('span', { class: 'TagItem-count', text: n }));
        row.addEventListener('click', () => this.openTagPage(t));
        row.addEventListener('contextmenu', (e) => { e.preventDefault(); this.tagMenu(t, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }); });
        c.append(row);
      }
    }
  }

  /** Menú de un tag (clic derecho en el texto o en el panel). */
  tagMenu(tag, rect) {
    const t = canonTag(this, tag);
    showMenu([
      { label: tr('Abrir la página del tag'), icon: 'tag', action: () => this.openTagPage(t) },
      { label: (this.settings.tagNotes || {})[t] ? tr('Editar descripción…') : tr('Agregar descripción…'), icon: 'note', action: () => this.editTagNote(t) },
      { label: tr('Ver relaciones'), icon: 'share', action: () => openRelations(this, t) },
      { label: tr('Renombrar en toda la base…'), icon: 'edit', action: () => renameTag(this, t) },
      this.store ? { label: tr('Filtrar este documento'), icon: 'search', action: () => { closePage(this); this.outline.openSearch(t); } } : null,
    ], rect);
  }

  async editTagNote(tag) {
    const notes = { ...(this.settings.tagNotes || {}) };
    const v = await promptDialog(tr('Descripción de {0}', tag), notes[tag] || '', tr('¿Qué o quién es? Se ve al pasar el mouse sobre el tag.'));
    if (v === null || v === undefined) return;
    if (v.trim()) notes[tag] = v.trim(); else delete notes[tag];
    this.setSetting('tagNotes', notes);
    this.applyTagTypes();
    if (this.outline && this.store) this.outline.renderAll();
    if (this.settings.paneOpen && this.settings.pane === 'tags') this.renderTags();
  }

  /** Configuración → Tags: un renglón por tipo (símbolo, nombre, color). */
  tagTypeRows(row) {
    const list = () => (this.settings.tagTypes && this.settings.tagTypes.length ? this.settings.tagTypes : DEFAULT_TAG_TYPES).map(t => ({ ...t }));
    const save = (l) => {
      this.setSetting('tagTypes', l);
      this.applyTagTypes();
      this.tagCache = null;
      if (this.outline && this.store) this.outline.renderAll();
      if (this.settings.paneOpen && this.settings.pane === 'tags') this.renderTags();
    };
    const rows = list().map((t, i) => {
      const sym = h('input', { class: 'TagType-sym', value: t.sym, maxlength: '2', 'aria-label': tr('Símbolo'), spellcheck: 'false' });
      const name = h('input', { class: 'TagType-name', value: tr(t.name), 'aria-label': tr('Nombre del tipo') });
      const color = h('input', { class: 'TagType-color', type: 'color', value: t.color || '#7a7a7a', 'aria-label': tr('Color') });
      const del = h('button', { class: 'Btn TagType-del', text: '×', title: tr('Quitar este tipo'), 'aria-label': tr('Quitar este tipo') });
      sym.addEventListener('change', () => {
        const v = [...sym.value.trim()].pop() || '';
        const l = list();
        if (!v || /[\p{L}\p{N}\s]/u.test(v) || RESERVED_SYMS.includes(v)) { toast(tr('Ese símbolo no sirve: usá uno como @ # & $ % ? + ^')); sym.value = l[i].sym; return; }
        if (l.some((x, j) => j !== i && x.sym === v)) { toast(tr('Ese símbolo ya lo usa "{0}".', tr(l.find(x => x.sym === v).name))); sym.value = l[i].sym; return; }
        l[i].sym = v; save(l);
      });
      name.addEventListener('change', () => { const l = list(); l[i].name = name.value.trim() || l[i].name; save(l); });
      color.addEventListener('change', () => { const l = list(); l[i].color = color.value; save(l); });
      del.addEventListener('click', () => { const l = list(); if (l.length <= 1) return; l.splice(i, 1); save(l); this.openSettingsAgain(); });
      return row(h('span', { class: 'TagType' }, sym, name), h('span', { class: 'TagType-tools' }, color, del));
    });
    const add = h('button', { class: 'Btn', text: tr('+ Agregar tipo'), onclick: () => {
      const l = list();
      const free = [...'+^~!€£§°'].find(c => !RESERVED_SYMS.includes(c) && !l.some(x => x.sym === c));
      if (!free) return;
      l.push({ sym: free, name: tr('Nuevo tipo'), color: '#5a8fa8' });
      save(l); this.openSettingsAgain();
    } });
    const reset = h('button', { class: 'Btn', text: tr('Volver a los por defecto'), onclick: () => { save(null); this.setSetting('tagTypes', null); this.applyTagTypes(); this.openSettingsAgain(); } });
    rows.push(row(tr('Tipos de tag'), h('span', { class: 'TagType-tools' }, add, reset), tr('Un tag es el símbolo seguido de una letra: @Gandalf, &Rivendel, $Anillo. "50%" o "$100" siguen siendo texto.')));
    // relaciones: nombre al revés, uno por renglón
    const inv = h('textarea', { class: 'RelInverses', rows: '4', spellcheck: 'false', placeholder: tr('hijo de = padre de') });
    inv.value = inversesText(this);
    inv.addEventListener('change', () => { setInversesText(this, inv.value); inv.value = inversesText(this); });
    rows.push(row(tr('Relaciones al revés'), inv, tr('Una relación se escribe entre corchetes en cualquier parte del texto: [@Aldric hijo de @Bran]. El nombre al revés va en el texto con / ([@Aldric hijo de/padre de @Bran]) o acá, uno por renglón: "hijo de = padre de". Así la página de @Bran dice "padre de @Aldric". Si las dos palabras son iguales, la relación es simétrica (↔).')));
    // palabras de "Para hacer": una por renglón, "PALABRA #color"
    const tw = h('textarea', { class: 'RelInverses TodoWords', rows: '4', spellcheck: 'false', placeholder: 'TODO #e67e22' });
    const twText = () => getTodoWords().map(w => w.word + ' ' + w.color).join('\n');
    tw.value = twText();
    tw.addEventListener('change', () => {
      const list = tw.value.split('\n').map(l => l.trim().match(/^([\p{L}\p{N}_]+)\s*(#[0-9a-fA-F]{3,6})?$/u)).filter(Boolean)
        .map((m, i) => ({ word: m[1], color: m[2] || ['#e67e22', '#8e5bd0', '#c0392b', '#2e86c1', '#27ae60'][i % 5] }));
      this.setSetting('todoWords', list.length ? list : null);
      this.applyTagTypes(); tw.value = twText();
      if (this.outline) this.outline.renderAll();
      refreshTaskBadge(this);
    });
    rows.push(row(tr('Palabras de "Para hacer"'), tw, tr('Una por renglón, en mayúsculas, con su color: "TODO #e67e22". Al principio de un ítem lo suman al panel de Tareas. Vacío: TODO, IDEA y PENDIENTE.')));
    return rows;
  }

  openTagPage(tag) { return openTagPage(this, tag); }
  openChronology(at) { return openChronology(this, at); }

  // ---------------- Índice (cabeceras del documento) ----------------

  renderIndexSoon() {
    clearTimeout(this.indexTimer);
    this.indexTimer = setTimeout(() => { if (this.settings.paneOpen && this.settings.pane === 'index') this.renderIndex(); }, 300);
  }

  renderIndex() {
    const c = this.paneContent;
    const s = this.store;
    const out = this.outline;
    const list = [];
    // ítem actual: el que se edita o la raíz del zoom; el índice marca la cabecera que lo contiene
    const cur = out && out.editing ? out.editing.id : (out && out.rootId !== (s && s.id) ? out.rootId : null);
    let current = null;
    if (s) {
      const walk = (pid, depth) => {
        for (const id of s.children(pid)) {
          const n = s.get(id);
          const [md, text] = mdHeading(n.content);
          const level = n.heading || md;
          if (level) list.push({ id, level, title: plain(text).trim() || tr('Sin título'), kids: s.children(id).length });
          if (id === cur) current = list.length ? list[list.length - 1].id : null;
          walk(id, depth + 1);
        }
      };
      walk(s.id, 0);
    }
    const key = JSON.stringify([list, current, s && s.doc.title]);
    if (this.indexKey === key && c.querySelector('.IndexItem, .PaneEmpty') && c.dataset.view === 'index') return;
    this.indexKey = key;
    c.innerHTML = '';
    c.dataset.view = 'index';
    if (!list.length) { c.append(h('div', { class: 'PaneEmpty', text: s ? tr('Este documento no tiene cabeceras. Empezá un ítem con #, ## o ### para que aparezca acá.') : tr('Abrí un documento para ver su índice.') })); return; }
    const top = h('div', { class: 'IndexDoc', title: tr('Ir al principio del documento') },
      h('span', { class: 'IndexDoc-icon', html: icons.doc }), h('span', { class: 'IndexDoc-title', text: s.doc.title || tr('Sin título') }),
      h('span', { class: 'IndexDoc-count', text: String(list.length) }));
    top.addEventListener('click', () => { if (out.rootId !== s.id) out.zoom(null); const m = document.getElementById('main'); if (m) m.scrollTop = 0; });
    c.append(top);
    const min = Math.min(...list.map(x => x.level));
    const box = h('div', { class: 'IndexList' });
    for (const it of list) {
      const depth = it.level - min;
      const row = h('div', { class: `IndexItem is-level${it.level}` + (it.id === current ? ' is-current' : ''), title: it.title },
        h('span', { class: 'IndexItem-mark' }),
        h('span', { class: 'IndexItem-title', text: it.title }));
      row.style.setProperty('--depth', depth);
      row.addEventListener('click', () => this.goTo(s.id, it.id));
      box.append(row);
    }
    c.append(box);
  }

  // ---------------- Vista rápida de un documento (panel a la derecha) ----------------

  async peekDoc(docId, nodeId = null) {
    const d = this.docs.find(x => x.id === docId);
    if (!d || d.kind !== 'doc') return;
    let store = this.stores.get(docId);
    if (!store) store = new DocStore(d, await api.loadDoc(docId));
    const rootId = nodeId && store.get(nodeId) ? nodeId : store.id;
    this.closePeek(true);
    const ctx = this.outline.imageCtx();
    const body = h('div', { class: 'Peek-body' });
    const build = (id) => {
      const n = store.get(id);
      const [md, text] = mdHeading(n.content);
      const level = n.heading || md;
      const kids = store.children(id);
      const node = h('div', { class: 'Peek-node' + (n.checked ? ' is-checked' : '') });
      const bullet = h('span', { class: 'Peek-bullet' + (kids.length ? ' has-children' : '') + (n.collapsed && kids.length ? ' is-collapsed' : '') });
      const self = h('div', { class: 'Peek-self' + (level ? ` is-heading${level}` : '') }, bullet,
        h('div', { class: 'Peek-text' }, h('div', { class: 'Peek-content', html: render(text, ctx) }), n.note ? h('div', { class: 'Peek-note', html: render(n.note, ctx) }) : null));
      const children = h('div', { class: 'Peek-children' + (n.collapsed ? ' u-hidden' : '') });
      kids.forEach(k => children.append(build(k)));
      if (kids.length) bullet.addEventListener('click', () => { children.classList.toggle('u-hidden'); bullet.classList.toggle('is-collapsed'); });
      node.append(self, children);
      return node;
    };
    const title = rootId === store.id ? (d.title || tr('Sin título')) : plain(mdHeading(store.get(rootId).content)[1]);
    const kids = store.children(rootId);
    kids.forEach(k => body.append(build(k)));
    if (!kids.length) body.append(h('div', { class: 'PaneEmpty', text: tr('Documento vacío.') }));
    const open = h('button', { class: 'Btn', text: tr('Abrir'), onclick: () => { this.closePeek(); nodeId ? this.goTo(docId, nodeId, { zoom: true }) : this.openDoc(docId); } });
    const close = h('span', { class: 'Peek-close', text: '×', title: tr('Cerrar (Esc)'), onclick: () => this.closePeek() });
    const rz = h('div', { class: 'PdfPanel-resizer', title: tr('Arrastrá para cambiar el ancho') });
    const panel = h('aside', { class: 'Peek' }, rz,
      h('div', { class: 'Peek-header' }, h('span', { class: 'Peek-title', text: title }), open, close),
      body);
    // ancho recordado (setting peekWidth), como los otros paneles
    if (this.settings.peekWidth) panel.style.width = Math.max(300, Math.min(innerWidth - 360, this.settings.peekWidth)) + 'px';
    rz.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const x0 = e.clientX, w0 = panel.getBoundingClientRect().width;
      document.body.classList.add('is-resizing');
      const move = (ev) => { panel.style.width = Math.max(300, Math.min(innerWidth - 360, w0 - (ev.clientX - x0))) + 'px'; };
      const up = () => {
        document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
        document.body.classList.remove('is-resizing');
        this.setSetting('peekWidth', Math.round(panel.getBoundingClientRect().width));
      };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
    body.addEventListener('click', (e) => {
      const link = e.target.closest('.node-link');
      if (link) { e.preventDefault(); const href = link.dataset.href; if (href && href.startsWith('treedots://') && (e.ctrlKey || e.metaKey)) this.peekLink(href); else { this.closePeek(); this.openLink(href); } return; }
      const img = e.target.closest('.node-image');
      if (img) lightbox(img.src);
    });
    document.getElementById('app').append(panel);
    drawMermaidIn(panel);
    this.peekEl = panel;
    requestAnimationFrame(() => panel.classList.add('is-open'));
  }

  /** Ctrl+clic en un enlace interno: lo muestra en la vista rápida. */
  peekLink(href) {
    if (href.startsWith('treedots://pdf/')) { openPdfLink(this, href); return true; }
    if (href.startsWith('treedots://map/')) { openMapLink(this, href); return true; }
    const m = /^treedots:\/\/node\/([^?#\s]+)(?:\?doc=([^&#\s]+))?/.exec(href);
    if (m) { this.peekDoc(m[2] || (this.store && this.store.id), m[1]); return true; }
    const dm = /^treedots:\/\/doc\/([^?#\s]+)/.exec(href);
    if (dm) { this.peekDoc(dm[1]); return true; }
    return false;
  }

  closePeek(now = false) {
    const p = this.peekEl;
    if (!p) return;
    this.peekEl = null;
    if (now) { p.remove(); return; }
    p.classList.remove('is-open');
    setTimeout(() => p.remove(), 200);
  }

  // ---------------- Pasar un ítem a un documento nuevo ----------------

  async itemToNewDoc(nodeId) {
    const s = this.store;
    const n = s && s.get(nodeId);
    if (!n) return;
    await s.flush();
    const title = plain(mdHeading(n.content)[1]).trim().slice(0, 200) || tr('Sin título');
    const cur = this.docs.find(x => x.id === s.id);
    const parentId = cur ? cur.parent_id || null : null;
    const sibs = this.childrenDocs(parentId);
    const d = { id: uid(), parent_id: parentId, kind: 'doc', title, position: cur ? cur.position + 0.5 : Math.max(0, ...sibs.map(x => x.position)) + 1, collapsed: false, created: Date.now(), modified: Date.now() };
    await api.saveDoc(d);
    const target = new DocStore(d, []);
    target.onSaveState = (st, err) => this.setSaveState(st, err);
    this.stores.set(d.id, target);
    const trees = s.children(nodeId).map(k => s.cloneTree(k, true));
    if (n.note) trees.unshift({ content: n.note, note: '', children: [] });
    trees.forEach((t, i) => target.insertTree(target.id, i, t));
    await target.flush();
    // en el documento original el ítem queda como enlace al documento nuevo
    this.outline.op(() => {
      for (const k of [...s.children(nodeId)]) s.remove(k);
      s.update(nodeId, { content: `[${title.replace(/[\[\]]/g, '')}](treedots://doc/${d.id})`, note: '', collapsed: false });
    });
    await this.reloadDocs();
    this.renderPane();
    toast(tr('Ítem pasado a un documento nuevo'));
  }

  // ---------------- Documentos ----------------

  async openDoc(id, { zoom = undefined } = {}) {
    const d = this.docs.find(x => x.id === id);
    if (!d || d.kind !== 'doc') return;
    if (this.pdfPanel && this.pdfPanel.wide) this.pdfPanel.toggleWide(); // el grafo ampliado tapaba el documento
    closePage(this, false);
    // al salir de un documento: lo abierto con contraseña se vuelve a cifrar
    if (this.store && this.store.id !== id) {
      await sealOpenItems(this, this.store).catch(console.error);
      await this.store.flush();
      await resealDoc(this, this.store.doc).catch(console.error);
      if (!this.stores.has(this.store.id)) this.store = null;
    }
    if (this.store) await this.store.flush();
    if (ex(d).sec) {
      this.store = null;
      this.outline.store = null;
      showDocBanner(this);
      if (!(await docGate(this, d))) return;
    }
    let store = this.stores.get(id);
    if (!store) {
      const nodes = await api.loadDoc(id);
      store = new DocStore(d, nodes);
      store.onSaveState = (s, err) => this.setSaveState(s, err);
      this.stores.set(id, store);
    }
    store.doc = d;
    this.store = store;
    document.querySelector('.EmptyState').classList.add('u-hidden');
    this.docElVisible(true);
    const z = zoom !== undefined ? zoom : (this.settings.zooms || {})[id] || null;
    this.outline.setStore(store, z);
    if (!store.children(store.id).length) this.outline.addFirstChild();
    this.setSetting('lastDoc', id);
    this.allTags().catch(() => {}); // también deja listos los alias escritos en el texto
    if (!(this.settings.paneOpen && this.settings.pane === 'tasks')) setTimeout(() => refreshTaskBadge(this).catch(() => {}), 800);
    if (this.settings.pane === 'files') {
      this.paneContent.querySelectorAll('.DocumentItem-header').forEach(r => r.classList.toggle('is-active', r.dataset.id === id));
    }
    if (this.settings.pane === 'index') this.renderIndex();
    this.updateTitle();
    this.scratch.setDoc(id);
    showDocBanner(this);
  }

  docElVisible(v) {
    document.querySelector('.Document').classList.toggle('u-hidden', !v);
    document.querySelector('.DocumentTools').classList.toggle('u-hidden', !v);
  }

  showEmpty() {
    this.docElVisible(false);
    this.scratch && this.scratch.setDoc(null);
    const e = document.querySelector('.EmptyState');
    e.classList.remove('u-hidden');
    e.innerHTML = '';
    e.append(h('span', { html: icons.dots }), h('div', { text: tr('Creá un documento para empezar.') }));
    const b = h('button', { class: 'Btn', text: tr('Nuevo documento'), style: { marginTop: '14px' }, onclick: () => this.newDoc('doc') });
    e.append(b);
    this.updateStats();
  }

  rememberZoom(docId, zoomId) {
    const z = this.settings.zooms || {};
    if (zoomId) z[docId] = zoomId; else delete z[docId];
    this.setSetting('zooms', z);
  }

  async goTo(docId, nodeId, { zoom = false, group = false } = {}) {
    closePage(this, false);
    if (!this.store || this.store.id !== docId) await this.openDoc(docId, { zoom: null });
    const s = this.store;
    if (!s || s.id !== docId) return;
    if (!nodeId || !s.get(nodeId)) return;
    if (zoom) { this.outline.zoom(nodeId); return; }
    // expandir ancestros y si hace falta salir del zoom
    const anc = s.ancestors(nodeId);
    if (this.outline.zoomId && !anc.includes(this.outline.zoomId) && this.outline.zoomId !== nodeId) this.outline.zoomId = null;
    let changed = false;
    for (const a of anc) if (s.get(a).collapsed) { s.update(a, { collapsed: false }); changed = true; }
    if (this.outline.filter) this.outline.closeSearch();
    if (changed || true) this.outline.renderAll();
    if (group) { const m = groupMembers(s, nodeId); this.outline.setSelection(m[0], m[m.length - 1]); }
    else this.outline.edit(nodeId, 'content', 'end');
    const el = this.outline.selfOf(nodeId);
    if (el) { el.scrollIntoView({ block: 'center' }); el.animate([{ background: 'var(--select)' }, { background: 'transparent' }], { duration: 1200 }); }
  }

  openLink(href) {
    if (!href) return;
    if (href.startsWith('treedots://pdf/')) { openPdfLink(this, href); return; }
    if (href.startsWith('treedots://map/')) { openMapLink(this, href); return; }
    if (href.startsWith('treedots://epub/')) { openEpubLink(this, href); return; }
    const m = /^treedots:\/\/node\/([^?#\s]+)(?:\?doc=([^&#\s]+))?/.exec(href);
    if (m) {
      const nodeId = m[1];
      let docId = m[2] || (this.store && this.store.id);
      const group = /[?&]group=1/.test(href);
      this.goTo(docId, nodeId, group ? { group } : { zoom: true });
      return;
    }
    const dm = /^treedots:\/\/doc\/([^?#\s]+)/.exec(href);
    if (dm) { this.openDoc(dm[1]); return; }
    let url = href;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
    api.openUrl(url).catch(e => toast(tr('No se pudo abrir el enlace: ') + e));
  }

  // ---------------- Estado y estadísticas ----------------

  buildStatus() {
    this.statusSaved = h('span', { class: 'saved' });
    this.statusPath = h('span', { class: 'st-path' });
    this.statusSel = h('span', { class: 'st-sel' });
    this.statusTasks = h('span', { title: tr('Tareas con checkbox completadas') });
    this.statusWords = h('span'); this.statusItemsW = h('span'); this.statusNotesW = h('span'); this.statusItems = h('span');
    this.statusBackup = h('span', { class: 'st-click', title: tr('Última copia de seguridad. Clic: hacer una ahora'), onclick: async () => { await runBackup(this, true); this.updateStats(); } });
    this.statusZoom = h('span', { class: 'st-zoom st-click u-hidden', title: tr('Zoom de la ventana distinto de 100%. Clic: volver a 100% (Ctrl+0)'), onclick: () => this.zoomUi(0) });
    this.statusScratch = h('span', { class: 'st-scratch st-click', title: tr('Anotador del documento (Ctrl+Shift+N)'), html: icons.note + '<span>' + tr('Anotador') + '</span>', onclick: () => this.scratch.toggle() });
    this.status.append(this.statusSaved, this.statusPath, this.statusSel, this.statusTasks, this.statusWords, this.statusItemsW, this.statusNotesW, this.statusItems, this.statusZoom, this.statusBackup, this.statusScratch);
    this.status.addEventListener('contextmenu', (e) => { e.preventDefault(); this.statusMenu(e); });
    // selección: texto marcado o varios ítems elegidos
    document.addEventListener('selectionchange', () => { clearTimeout(this.selTimer); this.selTimer = setTimeout(() => this.updateSelection(), 150); });
    this.setSaveState('saved');
  }

  /** Partes de la barra de estado que se pueden ocultar (clic derecho). */
  statusParts() {
    return [['path', tr('Ubicación (ruta del zoom)'), [this.statusPath]], ['selection', tr('Selección'), [this.statusSel]], ['tasks', tr('Tareas'), [this.statusTasks]],
      ['words', tr('Palabras e ítems'), [this.statusWords, this.statusItemsW, this.statusNotesW, this.statusItems]], ['zoom', tr('Zoom de la ventana (si no es 100%)'), []], ['backup', tr('Última copia de seguridad'), [this.statusBackup]], ['scratch', tr('Anotador'), [this.statusScratch]]];
  }

  statusMenu(e) {
    const hidden = new Set(this.settings.statusHidden || []);
    showMenu(this.statusParts().map(([k, label]) => ({ label, icon: hidden.has(k) ? null : 'check', action: () => {
      hidden.has(k) ? hidden.delete(k) : hidden.add(k);
      this.setSetting('statusHidden', [...hidden]);
      this.updateStats();
    } })), { left: e.clientX, right: e.clientX, top: e.clientY - 4, bottom: e.clientY - 4, width: 0, height: 0 }, { side: 'above' });
  }

  setSaveState(s, err) {
    this.saveState = s;
    const txt = { saved: tr('Guardado'), pending: tr('Guardando…'), saving: tr('Guardando…'), error: tr('Error al guardar: ') + (err || '') }[s] || '';
    this.statusSaved.textContent = txt;
    this.statusSaved.style.color = s === 'error' ? '#c0392b' : '';
    if (s === 'saved') { this.tagCache = null; this.linkCache = null; this.relCache = null; this.outline && this.outline.backlinksSoon(); }
  }

  updateStatsSoon() {
    clearTimeout(this.statsTimer);
    this.statsTimer = setTimeout(() => this.updateStats(), 400);
  }

  updateStats() {
    if (this.settings.paneOpen && this.settings.pane === 'index') this.renderIndexSoon();
    if (this.settings.paneOpen && this.settings.pane === 'tasks') { clearTimeout(this.tasksTimer); this.tasksTimer = setTimeout(() => renderTasks(this).catch(() => {}), 600); }
    const hidden = new Set(this.settings.statusHidden || []);
    for (const [k, , els] of this.statusParts()) els.forEach(el => el.classList.toggle('u-hidden', hidden.has(k)));
    this.updateZoomStatus();
    const out = this.outline;
    const st = out && this.store ? out.stats() : null;
    const f = (n) => n.toLocaleString(locale);
    // anotador y copia: valen aunque no haya documento
    this.statusScratch.classList.toggle('has-text', !!(this.scratch && this.scratch.hasText));
    this.statusScratch.classList.toggle('is-open', !!(this.scratch && this.scratch.isOpen));
    this.statusScratch.title = tr('Anotador del documento (Ctrl+Shift+N)') + (this.scratch && this.scratch.hasText ? tr(' · tiene notas') : '');
    const lb = Number(this.settings.lastBackup) || 0;
    this.statusBackup.textContent = tr('Copia: ') + (lb ? whenText(lb) : tr('nunca'));
    if (!st) {
      [this.statusWords, this.statusItemsW, this.statusNotesW, this.statusItems, this.statusTasks, this.statusPath].forEach(e => e.textContent = '');
      return;
    }
    this.statusWords.textContent = tr('{0} palabras', f(st.words));
    this.statusItemsW.textContent = tr('{0} en ítems', f(st.wItems));
    this.statusNotesW.textContent = tr('{0} en notas', f(st.wNotes));
    this.statusItems.textContent = tr('{0} ítems', f(st.items));
    this.statusTasks.textContent = st.tasks ? tr('{0} de {1} tareas', f(st.done), f(st.tasks)) : '';
    this.renderStatusPath();
    this.updateSelection();
  }

  /** Ruta del zoom: documento › padres › ítem; cada parte lleva ahí. */
  renderStatusPath() {
    const p = this.statusPath, out = this.outline, s = this.store;
    p.textContent = '';
    if (!s || !out) return;
    const mk = (label, id) => h('a', { text: label, title: label, onclick: () => out.zoom(id) });
    p.append(mk(s.doc.title || tr('Sin título'), null));
    if (!out.zoomId) return;
    const trail = [...s.ancestors(out.zoomId), out.zoomId];
    for (const id of trail) {
      const t = plain((s.get(id) || {}).content || '').trim() || '…';
      p.append(h('span', { text: '›' }), mk(t.length > 28 ? t.slice(0, 28) + '…' : t, id));
    }
  }

  /** Palabras del texto marcado, o ítems y palabras de los ítems elegidos. */
  updateSelection() {
    const el = this.statusSel;
    if (!el) return;
    const f = (n) => n.toLocaleString(locale);
    const wc = (t) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;
    const out = this.outline, s = this.store;
    const ids = out && out.selection && out.selection.length > 1 ? out.selection : null;
    if (ids && s) {
      let words = 0, items = 0;
      const seen = new Set();
      for (const id of ids) for (const x of s.walk(id)) { const n = s.get(x); if (!n || seen.has(x)) continue; seen.add(x); items++; words += wc(plain(n.content)) + wc(plain(n.note || '')); }
      el.textContent = tr('Selección: {0} ítems, {1} palabras', f(items), f(words));
      return;
    }
    const sel = window.getSelection();
    const txt = sel && !sel.isCollapsed && sel.anchorNode && document.getElementById('main').contains(sel.anchorNode) ? sel.toString() : '';
    const n = txt ? wc(txt) : 0;
    el.textContent = n ? (n === 1 ? tr('Selección: 1 palabra') : tr('Selección: {0} palabras', f(n))) : '';
  }

  updateTitle() {
    const t = this.store ? (this.store.doc.title || tr('Sin título')) : '';
    const db = this.settings.dbName ? this.settings.dbName + ' - ' : '';
    document.title = t ? `${t} - ${db}treedots` : `${db}treedots`;
  }

  // ---------------- Buscadores ----------------

  fileFinder() {
    const input = h('input', { class: 'Finder-input', placeholder: tr('Buscar documento…') });
    const list = h('div');
    let items = [], idx = 0;
    const draw = () => {
      const q = input.value.toLowerCase().trim();
      items = this.docs.filter(d => d.kind === 'doc' && (!q || d.title.toLowerCase().includes(q))).slice(0, 50);
      idx = Math.min(idx, Math.max(0, items.length - 1));
      list.innerHTML = '';
      items.forEach((d, i) => {
        const folder = d.parent_id ? (this.docs.find(x => x.id === d.parent_id) || {}).title : '';
        const row = h('div', { class: 'Finder-item' + (i === idx ? ' is-active' : '') }, h('span', { html: icons.doc, style: { width: '16px', color: 'var(--muted)' } }), h('span', { class: 'hit', text: d.title || tr('Sin título') }), folder ? h('small', { text: folder }) : null);
        row.addEventListener('click', () => { m.close(); this.openDoc(d.id); });
        list.append(row);
      });
    };
    const m = modal({ title: tr('Abrir documento'), body: h('div', {}, input, list), width: 520 });
    input.addEventListener('input', () => { idx = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      if (e.key === 'Enter' && items[idx]) { e.preventDefault(); m.close(); this.openDoc(items[idx].id); }
    });
    draw();
    setTimeout(() => input.focus(), 0);
  }

  itemFinder(initial = '', { title = tr('Buscar en todos los documentos'), onPick = null, extra = null } = {}) {
    const input = h('input', { class: 'Finder-input', placeholder: tr('Buscar ítems… (filtros: pendiente, color:azul, fecha:semana, -palabra…)'), value: initial });
    const list = h('div');
    const help = h('div', { class: 'Finder-help u-hidden' }, ...(lang === 'es' ? FILTER_HELP : FILTER_HELP_EN).map(([k, v]) => h('span', {}, h('code', { text: k }), ' ' + tr(v))));
    const saveBtn = h('button', { class: 'Btn Finder-save', html: icons.star + '<span>' + tr('Guardar búsqueda') + '</span>', title: tr('Aparece en el panel de marcadores'), onclick: async () => {
      const q = input.value.trim();
      if (!q) return;
      const { promptDialog } = await import('./ui.js');
      const name = ((await promptDialog(tr('Nombre de la búsqueda'), q, tr('Por ejemplo: Pendientes de la semana'))) || '').trim();
      if (!name) return;
      const list = (this.settings.savedSearches || []).filter(x => x.q !== q);
      list.push({ name, q });
      this.setSetting('savedSearches', list);
      if (this.settings.paneOpen && this.settings.pane === 'bookmarks') this.renderBookmarks();
      toast(tr('Búsqueda guardada en el panel de marcadores'));
      input.focus();
    } });
    const tools = onPick ? null : h('div', { class: 'Finder-tools' },
      h('a', { class: 'Finder-helpLink', text: tr('Filtros'), onclick: () => help.classList.toggle('u-hidden') }), saveBtn);
    let items = [], idx = 0, seq = 0;
    const draw = () => {
      list.innerHTML = '';
      if (!items.length && input.value.trim()) list.append(h('div', { class: 'Autocomplete-empty', text: tr('Sin resultados') }));
      items.forEach((it, i) => {
        const row = h('div', { class: 'Finder-item' + (i === idx ? ' is-active' : '') }, h('span', { class: 'hit', text: it.label }), h('small', { text: it.sub }));
        row.addEventListener('click', () => pick(i));
        list.append(row);
      });
      const act = list.querySelector('.is-active'); act && act.scrollIntoView({ block: 'nearest' });
    };
    const pick = (i) => {
      const it = items[i]; if (!it) return;
      m.close();
      if (onPick) onPick(it); else this.goTo(it.doc, it.node);
    };
    const run = async () => {
      const my = ++seq;
      const q = input.value.trim();
      if (this.store) await this.store.flush();
      let res = [];
      if (extra) res = [...extra(q)];
      if (q) {
        const f = parseQuery(q);
        const now = new Date();
        // un tag con alias ("@ilúvatar" = "@eru"): buscar también con cada nombre
        if (!this.textAliases) await this.allTags().catch(() => {});
        const syms = tagSymbols();
        const w = f.words.find(x => syms.includes(x[0]) && tagNames(this, x).length > 1);
        const variants = w ? tagNames(this, w).map(n => ({ ...f, words: f.words.map(x => x === w ? n : x) })) : [f];
        const seen = new Set();
        for (const fv of variants) {
          const bq = baseQuery(fv);
          const hits = (bq || hasFilters(fv)) ? await api.search(bq, !bq) : [];
          for (const r of hits) if (!seen.has(r.node_id) && matches(r, fv, now)) {
            seen.add(r.node_id);
            res.push({ doc: r.doc_id, node: r.node_id, label: plain(r.content).slice(0, 140) || tr('(vacío)'), sub: r.doc_title });
          }
        }
      }
      if (my !== seq) return;
      items = res.slice(0, 200); idx = 0; draw();
    };
    const m = modal({ title, body: h('div', {}, input, tools, help, h('div', { style: { maxHeight: '50vh', overflowY: 'auto' } }, list)), width: 640 });
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 120); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      if (e.key === 'Enter') { e.preventDefault(); pick(idx); }
    });
    run();
    setTimeout(() => { input.focus(); input.select(); }, 0);
  }

  showBacklinks(id) {
    const isDoc = this.docs.some(d => d.id === id);
    this.itemFinder(`treedots://${isDoc ? 'doc' : 'node'}/${id}`, { title: isDoc ? tr('Referencias a este documento') : tr('Referencias a este ítem') });
  }

  showReferences(docId, nodeId) {
    this.itemFinder(`treedots://node/${nodeId}`, { title: tr('Referencias a este ítem') });
  }

  /** Mover ítems a otro lugar (otro ítem o la raíz de cualquier documento). */
  moveTo(ids) {
    const out = this.outline;
    const s = this.store;
    const tops = out.topLevel(ids).filter(id => id !== s.id && id !== out.rootId);
    if (!tops.length) return;
    const docTargets = (q) => this.docs.filter(d => d.kind === 'doc' && (!q || d.title.toLowerCase().includes(q.toLowerCase())))
      .slice(0, 8).map(d => ({ doc: d.id, node: null, label: '📄 ' + (d.title || tr('Sin título')) + tr(' (raíz)'), sub: tr('documento') }));
    this.itemFinder('', {
      title: (tops.length === 1 ? tr('Mover ítem a…') : tr('Mover {0} ítems a…', tops.length)),
      extra: docTargets,
      onPick: async (it) => {
        if (it.node && tops.some(t => t === it.node || (it.doc === s.id && s.isDescendant(it.node, t)))) { toast(tr('No se puede mover un ítem dentro de sí mismo')); return; }
        const trees = tops.map(id => s.cloneTree(id, true));
        if (it.doc === s.id) {
          out.op(() => tops.forEach(id => s.move(id, it.node || s.id, s.children(it.node || s.id).length)));
        } else {
          let target = this.stores.get(it.doc);
          if (!target) {
            const d = this.docs.find(x => x.id === it.doc);
            target = new DocStore(d, await api.loadDoc(it.doc));
            target.onSaveState = (st, err) => this.setSaveState(st, err);
            this.stores.set(it.doc, target);
          }
          const parent = it.node || target.id;
          trees.forEach(tr => target.insertTree(parent, target.children(parent).length, tr));
          await target.flush();
          out.op(() => tops.forEach(id => s.remove(id)));
        }
        toast(tr('Movido'));
      },
    });
  }

  // ---------------- Exportar / importar ----------------

  exportDialog(doc, rootId) {
    const title = rootId === doc.id ? doc.title : plain((this.stores.get(doc.id) || {}).get?.(rootId)?.content || doc.title);
    let format = 'markdown';
    const ta = h('textarea', { class: 'Export-text', readonly: true, spellcheck: 'false' });
    const tabs = h('div', { class: 'Export-tabs' });
    const formats = [['markdown', 'Markdown'], ['text', tr('Texto plano')], ['opml', 'OPML']];
    const load = async () => {
      tabs.querySelectorAll('.Export-tab').forEach(t => t.classList.toggle('is-active', t.dataset.f === format));
      if (this.store) await this.store.flush();
      ta.value = await api.exportDoc(doc.id, rootId, title, format);
    };
    formats.forEach(([f, label]) => { const t = h('span', { class: 'Export-tab', 'data-f': f, text: label, onclick: () => { format = f; load(); } }); tabs.append(t); });
    modal({
      title: tr('Exportar'), width: 680,
      body: h('div', {}, tabs, ta),
      buttons: [
        { label: tr('Copiar'), action: () => { navigator.clipboard.writeText(ta.value).then(() => toast(tr('Copiado'))); return false; } },
        { label: tr('Guardar archivo…'), primary: true, action: () => {
          const ext = format === 'markdown' ? 'md' : format === 'opml' ? 'opml' : 'txt';
          const name = (title || 'documento').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) + '.' + ext;
          api.saveTextFile(name, ta.value, ext).then(p => { if (p) toast(tr('Guardado en ') + p); }).catch(e => toast(String(e)));
          return false;
        } },
      ],
    });
    load();
  }

  dataMenu(rect) {
    showMenu([
      { label: tr('Bases de datos…'), icon: 'database', shortcut: 'Ctrl+Alt+O', action: () => this.openDatabases() },
      '-',
      { label: tr('Exportar documento actual…'), icon: 'export', disabled: !this.store, action: () => this.exportDialog(this.store.doc, this.outline.rootId) },
      { label: tr('Importar OPML / Markdown / texto…'), icon: 'upload', action: () => this.importFile() },
      '-',
      { label: tr('Copia de seguridad completa (JSON)…'), icon: 'download', action: () => this.backup() },
      { label: tr('Restaurar copia de seguridad…'), icon: 'upload', action: () => this.restore() },
      '-',
      { label: tr('Guardar copia de la base de datos…'), icon: 'database', action: () => this.copyDb() },
      '-',
      { label: tr('Borrar todos los datos…'), icon: 'trash', action: () => this.resetAll() },
    ], rect, { side: 'right' });
  }

  // ---------------- Varias bases de datos ----------------

  /** Preferencias de la app (no del contenido): pasan a la base a la que cambiás. */
  appPrefs() {
    const keys = ['theme', 'uiZoom', 'font', 'lang', 'shortcuts', 'ribbonOrder', 'ribbonHidden', 'statusHidden', 'spellcheck', 'threading', 'formatBar',
      'checkUpdates', 'skipVersion', 'lastUpdateCheck', 'welcomed', 'paneWidth', 'pdfWidth', 'peekWidth', 'relWidth', 'autoBackup', 'backupKeep', 'showChecked'];
    const out = {};
    for (const k of keys) if (this.settings[k] !== undefined) out[k] = this.settings[k];
    for (const k of Object.keys(this.settings)) if (/^(fontSize|lineHeight|size)/i.test(k)) out[k] = this.settings[k];
    return out;
  }

  async switchDb(fn) {
    try {
      if (this.store) await this.store.flush();
      const prefs = this.appPrefs();
      prefs.welcomed = true; // la guía de bienvenida no se repite en cada base nueva
      const p = await fn();
      if (!p) return null;
      await ensureUnlocked();
      // limpiar lo que era de la base anterior y llevar las preferencias de la app
      for (const k of Object.keys(this.settings)) delete this.settings[k];
      Object.assign(this.settings, DEFAULT_SETTINGS, { zooms: {}, bookmarks: [] });
      const rows = await api.getSettings();
      const have = new Set(rows.map(r => r[0]));
      for (const [k, v] of Object.entries(prefs)) if (!have.has(k)) await api.setSetting(k, JSON.stringify(v));
      await this.reloadAll();
      return p;
    } catch (e) { toast(tr('Error: ') + e, 4000); return null; }
  }

  /** Ventana "Bases de datos": cambiar, crear, renombrar, mostrar, quitar o borrar. */
  async openDatabases() {
    const list = h('div', { class: 'DbList' });
    const fmtSize = (b) => b >= 1048576 ? (b / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
    const fileName = (p) => p.split(/[\\/]/).pop().replace(/\.db$/i, '');
    let m = null;
    const draw = async () => {
      const dbs = await api.listDatabases().catch(() => []);
      list.textContent = '';
      for (const d of dbs) {
        const name = d.name || fileName(d.path);
        const meta = [d.desc, d.encrypted && !d.current ? tr('cifrada') : null, d.exists ? (d.encrypted && !d.current ? null : (d.items === 1 ? tr('1 ítem') : tr('{0} ítems', d.items.toLocaleString(locale)))) : tr('no se encontró el archivo'), d.exists && d.bytes ? fmtSize(d.bytes) : null].filter(Boolean).join(' · ');
        const more = h('button', { class: 'DbRow-more', html: icons.more, title: tr('Opciones'), 'aria-label': tr('Opciones') });
        const row = h('div', { class: 'DbRow' + (d.current ? ' is-current' : '') + (d.exists ? '' : ' is-missing'), tabindex: '0', title: d.path },
          h('span', { class: 'DbRow-icon', html: d.encrypted ? (icons.lock || icons.database) : icons.database }),
          h('div', { class: 'DbRow-main' },
            h('div', { class: 'DbRow-name' }, h('b', { text: name }), d.current ? h('span', { class: 'DbRow-open', text: ' · ' + tr('abierta') }) : null),
            h('div', { class: 'DbRow-meta', text: meta })),
          more);
        const open = async () => { if (d.current || !d.exists) return; m.close(); await this.switchDb(() => api.switchDatabase(d.path)); };
        row.addEventListener('click', (e) => { if (!e.target.closest('.DbRow-more')) open(); });
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
        more.addEventListener('click', (e) => {
          e.stopPropagation();
          const items = d.current ? [
            { label: tr('Renombrar y descripción…'), icon: 'edit', action: async () => { if (await this.editDbInfo()) draw(); } },
            { label: tr('Mostrar el archivo'), icon: 'folderOpen', action: () => api.revealDatabase(d.path).catch(err => toast(String(err))) },
            '-',
            { label: tr('Exportar documento actual…'), icon: 'export', disabled: !this.store, action: () => { m.close(); this.exportDialog(this.store.doc, this.outline.rootId); } },
            { label: tr('Copia de seguridad completa (JSON)…'), icon: 'download', action: () => { m.close(); this.backup(); } },
            { label: tr('Guardar copia de la base de datos…'), icon: 'database', action: () => { m.close(); this.copyDb(); } },
            '-',
            { label: tr('Vaciar…'), icon: 'trash', action: () => { m.close(); this.resetAll(); } },
          ] : [
            { label: tr('Abrir'), icon: 'folderOpen', disabled: !d.exists, action: open },
            { label: tr('Mostrar el archivo'), icon: 'folderOpen', disabled: !d.exists, action: () => api.revealDatabase(d.path).catch(err => toast(String(err))) },
            '-',
            { label: tr('Quitar de la lista'), icon: 'close', action: async () => {
              await api.forgetDatabase(d.path); draw();
              toast(tr('"{0}" quitada de la lista (el archivo sigue en su carpeta)', name), 6000, { run: async () => { await api.unforgetDatabase(d.path); if (list.isConnected) draw(); } });
            } },
            { label: tr('Borrar el archivo…'), icon: 'trash', disabled: !d.exists, action: async () => {
              if (!(await confirmDialog(tr('¿Borrar la base "{0}"? El archivo se mueve a la carpeta de copias de seguridad; si te arrepentís, lo abrís desde ahí con "Abrir un archivo .db…".', name), { okLabel: tr('Borrar'), danger: true }))) return;
              try { await api.deleteDatabase(d.path); toast(tr('Base borrada (quedó en la carpeta de copias)')); } catch (err) { toast(tr('Error: ') + err, 4000); }
              draw();
            } },
          ];
          showMenu(items, more.getBoundingClientRect(), { align: 'right' });
        });
        list.append(row);
      }
    };
    const footer = h('div', { class: 'DbFooter' },
      h('button', { class: 'Btn', text: tr('+ Nueva base'), onclick: async () => {
        const name = ((await promptDialog(tr('Nombre de la base nueva'), '', tr('Por ejemplo: Campañas de rol'))) || '').trim();
        if (!name) return;
        m.close();
        const p = await this.switchDb(() => api.createDatabase(name));
        if (p) { this.setSetting('dbName', name); this.updateTitle && this.updateTitle(); toast(tr('Base "{0}" creada', name)); }
      } }),
      h('button', { class: 'Btn', text: tr('Abrir un archivo .db…'), onclick: async () => { m.close(); await this.switchDb(() => api.openDatabase(false)); } }),
      h('span', { class: 'DbFooter-hint', text: 'Ctrl+Alt+O' }));
    m = modal({ title: tr('Bases de datos'), body: h('div', {}, list, footer), width: 560 });
    await draw();
    const first = list.querySelector('.DbRow'); first && first.focus();
  }

  /** Nombre y descripción de la base abierta (viajan dentro del archivo). */
  async editDbInfo() {
    const name = h('input', { class: 'Finder-input', value: this.settings.dbName || '', placeholder: tr('Nombre') });
    const desc = h('textarea', { class: 'Finder-input DbDesc', rows: '3', placeholder: tr('Descripción (opcional)') });
    desc.value = this.settings.dbDesc || '';
    return new Promise((resolve) => {
      let done = false;
      modal({
        title: tr('Renombrar y descripción'), width: 460,
        body: h('div', { class: 'DbEdit' }, name, desc),
        buttons: [
          { label: tr('Cancelar'), action: () => {} },
          { label: tr('Guardar'), primary: true, action: () => {
            done = true;
            this.setSetting('dbName', name.value.trim() || null);
            this.setSetting('dbDesc', desc.value.trim() || null);
            this.updateTitle && this.updateTitle();
            resolve(true);
          } },
        ],
        onClose: () => { if (!done) resolve(false); },
      });
      setTimeout(() => name.focus(), 0);
    });
  }

  /** Borra todo, con aviso y escribiendo una palabra para confirmar. Antes guarda una copia. */
  async resetAll() {
    const word = tr('BORRAR');
    const input = h('input', { class: 'Finder-input', placeholder: word, spellcheck: 'false' });
    const body = h('div', { class: 'Cipher-body' },
      h('p', { text: tr('Se borran todos los documentos, ítems, archivos, anotaciones, anotadores, historial y configuración. treedots queda como recién instalado.') }),
      h('p', { text: tr('Antes se guarda una copia completa en la carpeta de copias de seguridad, por si te arrepentís (se abre con "Abrir otra base de datos…").') }),
      h('p', { class: 'Cipher-warn', text: tr('Para confirmar, escribí {0}:', word) }),
      input);
    const ok = await new Promise((resolve) => {
      let done = false;
      const m = modal({
        title: tr('Borrar todos los datos'),
        body,
        buttons: [
          { label: tr('Cancelar'), action: () => { done = true; resolve(false); } },
          { label: tr('Borrar todo'), danger: true, action: () => {
            if (input.value.trim().toUpperCase() !== word.toUpperCase()) { input.focus(); input.classList.add('is-error'); toast(tr('Escribí {0} para confirmar.', word)); return false; }
            done = true; resolve(true);
          } },
        ],
        width: 460,
        onClose: () => { if (!done) resolve(false); },
      });
      setTimeout(() => input.focus(), 50);
      return m;
    });
    if (!ok) return;
    try {
      if (this.store) await this.store.flush();
      const copy = await api.resetAll(this.settings.backupDir);
      document.querySelectorAll('.Modal-backdrop').forEach(el => el.remove());
      if (this.pdfPanel) { try { this.pdfPanel.close(); } catch { /* nada */ } }
      this.settings = {};
      await this.reloadAll(tr('Datos borrados. Copia previa: ') + copy);
    } catch (e) { toast(tr('Error: ') + e, 5000); }
  }

  async backup() {
    try {
      if (this.store) await this.store.flush();
      const p = await api.exportBackup();
      if (p) toast(tr('Copia guardada en ') + p, 3500);
    } catch (e) { toast(tr('Error: ') + e, 4000); }
  }

  async restore() {
    const ok = await confirmDialog(tr('Restaurar una copia reemplaza TODO el contenido actual por el de la copia. ¿Continuar?'), { okLabel: tr('Elegir archivo…'), danger: true });
    if (!ok) return;
    try {
      if (this.store) await this.store.flush();
      if (await api.importBackup()) await this.reloadAll(tr('Copia restaurada'));
    } catch (e) { toast(tr('Error: ') + e, 4000); }
  }

  async copyDb() {
    try {
      if (this.store) await this.store.flush();
      const p = await api.copyDatabase();
      if (p) toast(tr('Base de datos copiada a ') + p, 3500);
    } catch (e) { toast(tr('Error: ') + e, 4000); }
  }

  async openDb(create) {
    try {
      if (this.store) await this.store.flush();
      await this.switchDb(() => api.openDatabase(create));
    } catch (e) { toast(tr('Error: ') + e, 4000); }
  }

  async reloadAll(msg) {
    this.stores.clear();
    this.store = null;
    const rows = await api.getSettings();
    for (const [k, v] of rows) { try { this.settings[k] = JSON.parse(v); } catch { this.settings[k] = v; } }
    this.applyAppearance();
    await this.reloadDocs();
    if (!this.docs.length && !this.settings.welcomed) {
      this.setSetting('welcomed', true);
      try { await openWelcome(this); } catch (e) { console.error(e); }
    }
    const first = this.docs.find(d => d.id === this.settings.lastDoc && d.kind === 'doc') || this.docs.find(d => d.kind === 'doc');
    if (first) await this.openDoc(first.id); else this.showEmpty();
    this.updateTitle();
    this.renderPane();
    if (msg) toast(msg, 3500);
    this.warnOpenElsewhere();
  }

  /** Avisa si al abrir la base otra PC la tenía abierta (carpeta sincronizada en dos máquinas). */
  async warnOpenElsewhere() {
    let o = null;
    try { o = await api.openElsewhere(); } catch { return; }
    if (!o) return;
    modal({
      title: tr('La base está abierta en otra PC'),
      body: h('div', {},
        h('p', { text: tr('"{0}" tiene esta base abierta (dio señales hace {1} min).', o.host, o.minutes) }),
        h('p', { style: { color: 'var(--muted)' }, text: tr('Si la usás en las dos PCs a la vez, la sincronización puede pisar los cambios de una con los de la otra. Lo más seguro es cerrar treedots allá primero.') })),
      width: 460,
      buttons: [
        { label: tr('Cerrar treedots'), action: async () => { if (this.store) await this.store.flush(); api.quit(); } },
        { label: tr('Abrir igual'), primary: true },
      ],
    });
  }

  async importFile() {
    try {
      const res = await api.importFile();
      if (!res) return;
      const d = { id: uid(), parent_id: null, kind: 'doc', title: res.name, position: Math.max(0, ...this.childrenDocs(null).map(x => x.position)) + 1, collapsed: false, created: Date.now(), modified: Date.now() };
      await api.saveDoc(d);
      const store = new DocStore(d, []);
      store.onSaveState = (s, err) => this.setSaveState(s, err);
      const add = (parent, items) => items.forEach((it, i) => {
        const { children, ...fields } = it;
        const n = store.create(parent, i, fields);
        add(n.id, children || []);
      });
      add(d.id, res.items);
      await store.flush();
      await this.reloadDocs();
      this.stores.set(d.id, store);
      await this.openDoc(d.id);
      this.renderPane();
      toast(tr("Importado: {0}", res.name));
    } catch (e) { toast(tr('Error al importar: ') + e, 4000); }
  }

  // ---------------- Configuración ----------------

  async openSettings() {
    const s = this.settings;
    const info = await api.getInfo().catch(() => ({ db_path: '?', version: '?' }));
    const sel = (key, options, onChange) => {
      const el = h('select', {}, options.map(([v, l]) => h('option', { value: v, text: l, selected: s[key] === v ? 'selected' : null })));
      el.addEventListener('change', () => { this.setSetting(key, el.value); this.applyAppearance(); onChange && onChange(); });
      return el;
    };
    const row = (label, ctl, sub) => h('div', { class: 'Settings-row' }, h('div', { class: 'Settings-label' }, label, sub ? (sub instanceof Node ? sub : h('small', { text: sub })) : null), ctl);
    const onOff = (key, after) => {
      const el = h('select', {}, [['1', tr('Activado')], ['0', tr('Desactivado')]].map(([v, l]) => h('option', { value: v, text: l, selected: ((s[key] !== false) ? '1' : '0') === v ? 'selected' : null })));
      el.addEventListener('change', () => { this.setSetting(key, el.value === '1'); after && after(); });
      return el;
    };
    const checked = h('select', {}, [['1', tr('Mostrar')], ['0', tr('Ocultar')]].map(([v, l]) => h('option', { value: v, text: l, selected: (s.showChecked ? '1' : '0') === v ? 'selected' : null })));
    checked.addEventListener('change', () => { this.setSetting('showChecked', checked.value === '1'); this.outline.renderAll(); });
    const fontPreview = h('small', { class: 'Settings-fontPreview', text: tr('Así se ve: notas, ideas y tareas 1234') });
    const fontSel = h('select', { class: 'Settings-font' });
    for (const group of [...new Set(FONT_LIST.map(f => f[3]))]) {
      fontSel.append(h('optgroup', { label: group }, FONT_LIST.filter(f => f[3] === group).map(([v, l, css]) =>
        h('option', { value: v, text: l, style: { fontFamily: css }, selected: ((s.font === 'source' ? 'default' : s.font) || 'default') === v ? 'selected' : null }))));
    }
    const showFont = () => { fontPreview.style.fontFamily = FONTS[fontSel.value] || FONTS.default; };
    fontSel.addEventListener('change', () => { this.setSetting('font', fontSel.value); this.applyAppearance(); showFont(); });
    showFont();
    const secRows = await securityRows(this, row);
    let curLang = 'auto';
    try { curLang = localStorage.getItem('treedots-lang') || 'auto'; } catch { /* nada */ }
    const langSel = h('select', { class: 'Settings-lang' }, [['auto', tr('Automático')], ...LANGS].map(([v, l]) => h('option', { value: v, text: l, selected: curLang === v ? 'selected' : null })));
    langSel.addEventListener('change', async () => {
      setLang(langSel.value);
      this.setSetting('lang', langSel.value);
      if (this.store) await this.store.flush();
      if (this.scratch) await this.scratch.flush();
      location.reload();
    });
    const scroll = this.page && this.page.classList.contains('SettingsPage') ? document.getElementById('main').scrollTop : 0;
    this.openSettingsAgain = () => this.openSettings();
    const sections = [
      ['appearance', tr('Apariencia'), [
        row(tr('Idioma'), langSel, tr('Automático = el del sistema (si no está, inglés). Se aplica al reiniciar la interfaz.')),
        row(tr('Tema'), sel('theme', [['light', tr('Claro')], ['dark', tr('Oscuro')]])),
        row(tr('Tamaño de letra'), sel('fontSize', [['small', tr('Chico')], ['medium', tr('Mediano')], ['normal', 'Normal'], ['large', tr('Grande')]], () => this.outline.renderAll())),
        row(tr('Fuente'), fontSel, fontPreview),
        row(tr('Ítems completados'), checked),
      ]],
      ['editing', tr('Edición'), [
        row(tr('Barra de formato'), onOff('formatBar'), tr('Al seleccionar texto aparece una barra con negrita, itálica, tachado, resaltado, código y enlace')),
        row(tr('Hilo de bullets'), onOff('threading', () => { this.applyAppearance(); this.outline.scheduleThread(); }), tr('Resalta la línea desde los ítems padre hasta el ítem activo')),
      ]],
      ['shortcuts', tr('Atajos'), [
        ...shortcutRows(this, row, isMac),
      ]],
      ['tags', tr('Tags'), [
        ...this.tagTypeRows(row),
      ]],
      ['books', tr('Cronología'), [
        row(tr('Eras de la cronología'), h('button', { class: 'Btn', text: this.settings.bookEras ? tr('Cambiar…') : tr('Definir…'), onclick: async () => { if (await editEras(this)) this.openSettingsAgain(); } }),
          this.settings.bookEras ? this.settings.bookEras : tr('Para ordenar fechas con era, como !!(300 a.C.) o !!(T.E. 3018): de la más antigua a la más nueva. Sin eras se ordena por número.')),
      ]],
      ['templates', tr('Plantillas'), [
        ...templateSettingsRows(this, row),
      ]],
      ['backups', tr('Copias de seguridad'), [
        ...backupSettingsRows(this, row),
      ]],
      ['spell', tr('Corrector'), [
        row(tr('Corrector ortográfico'), onOff('spellcheck', () => { const ed = this.outline.editing; if (ed) ed.el.spellcheck = this.settings.spellcheck; }), tr('El del sistema; marca en rojo las palabras mal escritas')),
      ]],
      ['security', tr('Seguridad'), [
        ...secRows,
      ]],
      ['data', tr('Datos'), [
        row(tr('Base de datos'), h('button', { class: 'Btn', text: tr('Opciones…'), onclick: (e) => this.dataMenu(e.target.getBoundingClientRect()) }), info.db_path),
      ]],
      ['about', tr('Acerca de'), [
        row('treedots', h('span', { text: 'v' + info.version, style: { color: 'var(--muted)' } }), isTauri ? tr('Rust + Tauri · datos 100% locales') : tr('Modo navegador (pruebas)')),
        row(tr('Avisar si hay versiones nuevas'), onOff('checkUpdates'), tr('Consulta GitHub una vez por día; no envía ningún dato tuyo')),
        row(tr('Registro de errores'), h('button', { class: 'Btn', text: tr('Abrir carpeta'), onclick: () => api.openLogs().catch(e => toast(tr('No se pudo abrir: ') + e)) }), tr('Si algo falla, el detalle queda acá (no se envía a ningún lado)')),
        row(tr('Buscar actualizaciones'), h('button', { class: 'Btn', text: tr('Buscar ahora'), onclick: () => checkForUpdates(this, true) }), tr('Código y descargas: github.com/benabhi/treedots')),
      ]],
    ];
    this.showSettingsPage(sections, scroll);
  }

  /** Configuración como página propia: secciones a la izquierda, buscador arriba. */
  showSettingsPage(sections, scroll = 0) {
    const main = document.getElementById('main');
    const nav = h('nav', { class: 'SettingsNav' });
    const body = h('div', { class: 'SettingsPage-body' });
    const empty = h('div', { class: 'Page-empty u-hidden', text: tr('Ninguna opción coincide.') });
    const els = [];
    for (const [id, title, rows] of sections) {
      const sec = h('section', { class: 'SettingsSection', 'data-sec': id }, h('h2', { class: 'Settings-section', text: title }), ...rows);
      const link = h('a', { class: 'SettingsNav-item', 'data-sec': id, text: title, onclick: () => {
        search.value = ''; filter();
        main.scrollTop += sec.getBoundingClientRect().top - main.getBoundingClientRect().top - 12;
        mark(id);
        hold = Date.now() + 400; // que el scroll del salto no cambie la marca
      } });
      nav.append(link);
      body.append(sec);
      els.push({ id, sec, link });
    }
    let hold = 0;
    const mark = (id) => els.forEach(e => e.link.classList.toggle('is-active', e.id === id));
    const search = h('input', { class: 'SettingsSearch', type: 'search', placeholder: tr('Buscar una opción…'), spellcheck: 'false' });
    const norm = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const filter = () => {
      const q = norm(search.value.trim());
      let any = false;
      for (const e of els) {
        let n = 0;
        const titleHit = q && norm(e.sec.querySelector('h2').textContent).includes(q);
        for (const r of e.sec.querySelectorAll(':scope > .Settings-row')) {
          const hit = !q || titleHit || norm(r.textContent).includes(q);
          r.classList.toggle('u-hidden', !hit);
          if (hit) n++;
        }
        e.sec.classList.toggle('u-hidden', !!q && !n);
        e.link.classList.toggle('is-dim', !!q && !n);
        if (n) any = true;
      }
      empty.classList.toggle('u-hidden', any);
    };
    search.addEventListener('input', filter);
    const page = h('div', { class: 'Page SettingsPage' },
      pageHeader(this, '', tr('Configuración')),
      h('div', { class: 'SettingsPage-layout' }, nav, h('div', { class: 'SettingsPage-main' }, search, empty, body)));
    showPage(this, page);
    main.scrollTop = scroll;
    // la sección que se está viendo queda marcada a la izquierda
    const spy = () => {
      if (this.page !== page) { main.removeEventListener('scroll', spy); return; }
      if (Date.now() < hold) return;
      const top = main.getBoundingClientRect().top + 60;
      let cur = els[0] && els[0].id;
      for (const e of els) if (!e.sec.classList.contains('u-hidden') && e.sec.getBoundingClientRect().top <= top) cur = e.id;
      mark(cur);
    };
    main.addEventListener('scroll', spy, { passive: true });
    spy();
    if (!scroll) search.focus({ preventScroll: true });
  }

  // ---------------- Ayuda ----------------

  toggleHelp() {
    if (this.help.classList.contains('u-hidden')) { this.buildHelp(); this.help.classList.remove('u-hidden'); }
    else this.help.classList.add('u-hidden');
    this.updateRibbon();
  }

  buildHelp() {
    const c = isMac ? (k) => k.replace(/Ctrl/g, '⌘') : (k) => k;
    const row = (a, b, isKbd = true) => h('div', { class: 'HelpPane-row' }, h('span', { text: a }), isKbd ? h('kbd', { text: c(shownKey(this, b)) }) : h('span', { html: b }));
    const sec = (t) => h('h4', { text: t });
    this.help.innerHTML = '';
    this.help.append(
      h('span', { class: 'HelpPane-close', text: '×', onclick: () => this.toggleHelp() }),
      h('a', { class: 'HelpPane-manual', text: '📖 ' + tr('Manual de usuario completo'), href: '#', onclick: (e) => { e.preventDefault(); api.openUrl(MANUAL_URL).catch(() => {}); } }),
      h('h3', { text: tr('Disparadores') }),
      row(tr('Autocompletar tag'), [...tagSymbols()].join(' ')),
      row(tr('Elegir fecha'), '!'),
      row(tr('Fecha en la cronología'), '!!(1810)'),
      row(tr('Enlace a otro ítem o documento'), '[['),
      row(tr('Relación entre tags'), '[@A ' + tr('hijo de') + ' @B]'),
      row(tr('Varios tags y nombre al revés'), '[@A, @B ' + tr('hijo de') + '/' + tr('padre de') + ' @C]'),
      row(tr('Alias rápido'), '@Eru=Ilúvatar=Único'),
      row(tr('Vista previa de enlaces o adjuntos'), 'Ctrl + ' + tr('mouse encima')),
      h('h3', { text: tr('Formato') }),
      row(tr('**Negrita**'), '<b>' + tr('negrita') + '</b>', false),
      row(tr('__Itálica__'), '<i>' + tr('Itálica') + '</i>', false),
      row(tr('~~Tachado~~'), '<span class="node-strike">' + tr('Tachado') + '</span>', false),
      row(tr('==Resaltado=='), '<span class="node-highlight">' + tr('Resaltado') + '</span>', false),
      row(tr('`código`'), '<span class="node-inline-code">' + tr('código') + '</span>', false),
      row(tr('```rust ...```'), '<span class="node-inline-code" style="color:var(--text)">' + tr('bloque') + '</span>', false),
      row(tr('Salir del bloque de código'), tr('↓ en la última línea'), false),
      row(tr('# Título'), '<b>' + tr('Título') + '</b>', false),
      row(tr('> cita'), '<span class="node-quote" style="display:inline-block">' + tr('cita') + '</span>', false),
      row(tr('TODO al principio'), '<span class="node-todo" style="--todo-c:#e67e22">TODO</span> ' + tr('panel de Tareas'), false),
      row(tr('[] al principio'), '☐ ' + tr('checkbox'), false),
      row(tr('$fórmula$ (LaTeX)'), renderMath('x^2+\\sqrt{y}', false), false),
      row(tr('$$fórmula$$ (centrada)'), renderMath('\\frac{a}{b}', false), false),
      row(tr('[texto](url)'), '<span class="node-link">' + tr('texto') + '</span>', false),
      row(tr('![imagen](url)'), tr('imagen'), false),
      row(tr('Pegar / soltar archivo'), tr('se guarda'), false),
      row(tr('![nombre](archivo)'), tr('se ve en la app'), false),
      row(tr('[nombre](archivo)'), tr('adjunto') + ' 📎', false),
      row(tr('Clic derecho en un archivo'), tr('opciones'), false),
      h('h3', { text: tr('Atajos') }),
      sec(tr('Básicos')),
      row(tr('Indentar'), 'Tab'), row(tr('Desindentar'), 'Shift+Tab'), row(tr('Expandir/colapsar'), 'Ctrl+.'),
      row(tr('Zoom'), 'Ctrl+]'), row(tr('Salir del zoom'), 'Ctrl+['), row(tr('Eliminar ítem'), 'Ctrl+Shift+⌫'),
      sec(tr('General')),
      row(tr('Mostrar ayuda'), 'Ctrl+/'), row(tr('Configuración'), 'Ctrl+,'), row(tr('Panel de archivos'), 'Ctrl+Shift+F'),
      row(tr('Panel de marcadores'), 'Ctrl+Shift+B'), row(tr('Índice del documento'), 'Ctrl+Shift+I'), row(tr('Panel de tareas'), 'Ctrl+Shift+K'), row(tr('Vista rápida de un documento'), 'Ctrl+clic'),
      row(tr('Comandos'), 'Ctrl+Shift+P'), row(tr('Diario: hoy'), 'Ctrl+Shift+J'), row(tr('Cronología'), 'Ctrl+Shift+T'), row(tr('Modo foco'), 'F11'), row(tr('Captura rápida (global)'), 'Ctrl+Alt+Espacio'), row(tr('Usar una plantilla'), tr('/ en ítem vacío')), row(tr('Guardar versión del ítem'), 'Ctrl+S'), row(tr('Tema claro/oscuro'), 'Ctrl+Shift+D'),
      row(tr('Acercar / alejar'), 'Ctrl + / Ctrl -'), row(tr('Zoom normal'), 'Ctrl+0'), row(tr('Bases de datos'), 'Ctrl+Alt+O'),
      row(tr('Ordenar u ocultar íconos de la barra lateral'), tr('arrastrar / clic derecho'), false),
      sec(tr('PDF')),
      row(tr('Anotar un PDF'), tr('menú del PDF → Anotar'), false),
      row(tr('Resaltar'), tr('seleccionar texto → color'), false),
      row(tr('Recortar un área'), 'Alt + arrastrar', false),
      row(tr('Ir al ítem del resaltado'), tr('clic en el resaltado'), false),
      sec(tr('Mapas')),
      row(tr('Anotar una imagen'), tr('menú del ítem → Anotar imagen (marcadores, dibujos y textos)'), false),
      row(tr('Poner un marcador'), tr('doble clic en el mapa'), false),
      row(tr('Mover el mapa / zoom'), 'arrastrar / rueda', false),
      row(tr('Mover un marcador'), 'arrastrarlo', false),
      row(tr('Ficha del marcador (enlaces, color, nombre, capa)'), tr('clic en el marcador'), false),
      row(tr('Dibujar (texto, lápiz, flecha, línea, rectángulo, elipse)'), tr('barra de herramientas del mapa'), false),
      row(tr('Elegir y mover un dibujo'), '✋ + clic / arrastrar', false),
      row(tr('Curvar una flecha o línea'), tr('elegirla y arrastrar el puntito del medio'), false),
      row(tr('Editar un texto'), tr('doble clic en el texto'), false),
      row(tr('Borrar el dibujo elegido'), 'Supr', false),
      row(tr('Deshacer en el dibujo'), tr('Ctrl+Z (con el mapa enfocado)'), false),
      row(tr('Herramientas'), 'V M T P A L R E', false),
      row(tr('Copia con los dibujos'), tr('botón PNG (disquete)'), false),
      sec(tr('Anotador')),
      row(tr('Abrir o cerrar el anotador del documento'), 'Ctrl+Shift+N'),
      row(tr('Cambiar su altura'), tr('arrastrar el borde de arriba'), false),
      row(tr('Despegarlo como ventanita / acoplarlo'), tr('botón de su cabecera'), false),
      row(tr('Partes de la barra de estado'), tr('clic derecho en la barra'), false),
      sec(tr('Listas')),
      row(tr('Ítem ↔ nota'), 'Shift+↵'), row(tr('Marcar completado'), 'Ctrl+↵'), row(tr('Expandir/colapsar todo'), 'Ctrl+Shift+.'),
      row(tr('Checkbox'), 'Ctrl+Shift+C'), row(tr('Lista numerada'), 'Ctrl+Shift+X'), row(tr('Seleccionar con anterior'), 'Shift+↑'),
      row(tr('Seleccionar con siguiente'), 'Shift+↓'), row(tr('Seleccionar todo'), 'Ctrl+Shift+A'), row(tr('Deshacer'), 'Ctrl+Z'), row(tr('Rehacer'), 'Ctrl+Y'),
      sec(tr('Navegar y mover')),
      row(tr('Mover ítem a…'), 'Ctrl+Shift+M'), row(tr('Subir'), 'Ctrl+↑'), row(tr('Bajar'), 'Ctrl+↓'),
      row(tr('Zoom al anterior'), 'Ctrl+Shift+['), row(tr('Zoom al siguiente'), 'Ctrl+Shift+]'),
      row(tr('Ir al primer ítem'), 'Ctrl+Home'), row(tr('Ir al último ítem'), 'Ctrl+End'),
      sec(tr('Espejos')),
      row(tr('Copiar ítem como espejo'), 'Ctrl+Alt+C'), row(tr('Pegar espejo aquí'), 'Ctrl+Alt+V'),
      row(tr('Agrupar los ítems seleccionados'), 'Ctrl+G'), row(tr('Desagrupar'), 'Ctrl+Shift+G'),
      row(tr('Otros lugares / desvincular'), tr('menú del ítem'), false),
      sec(tr('Teclado y lector de pantalla')),
      row(tr('Pasar entre barra, panel y documento'), 'F6 / Shift+F6'), row(tr('Menú del ítem'), 'Shift+F10'),
      row(tr('Moverse en paneles y menús'), '↑ ↓ ← →'), row(tr('Renombrar documento (en el panel)'), 'F2'),
      sec(tr('Buscar')),
      row(tr('Buscar en el documento'), 'Ctrl+F'), row(tr('Buscar en todo'), 'Ctrl+Shift+O'), row(tr('Abrir documento'), 'Ctrl+O'),
      sec(tr('Formato')),
      row(tr('Negrita'), 'Ctrl+B'), row(tr('Itálica'), 'Ctrl+I'), row(tr('Resaltado'), 'Ctrl+U'), row(tr('Código'), 'Ctrl+`'),
      row(tr('Enlace'), 'Ctrl+K'), row(tr('Fecha'), 'Ctrl+D'), row(tr('Nueva línea en el ítem'), 'Ctrl+Shift+↵'),
      row(tr('Cambiar título (H1-H3)'), 'Ctrl+Shift+H'), row(tr('Cambiar color'), 'Ctrl+Shift+L'),
    );
  }

  // ---------------- Atajos globales ----------------

  bindGlobalKeys() {
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented) return;
      if (isMenuOpen()) return;
      if (document.querySelector('.Modal-backdrop')) return;
      const ctrl = mod(e);
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const out = this.outline;
      const inEditor = out && out.editing && e.target === out.editing.el;

      if (ctrl && !e.shiftKey && key === 'z') { if (out && this.store) { e.preventDefault(); out.undo(); } return; }
      if (ctrl && ((key === 'y' && !e.shiftKey) || (key === 'z' && e.shiftKey))) { if (out && this.store) { e.preventDefault(); out.redo(); } return; }
      // Zoom de la interfaz: Ctrl + / Ctrl - / Ctrl 0
      if (ctrl && !e.altKey && (key === '+' || key === '=' || e.code === 'NumpadAdd' || e.code === 'Equal' || e.code === 'BracketRight' && key === '+')) { e.preventDefault(); this.zoomUi(1); return; }
      if (ctrl && !e.altKey && (key === '-' || e.code === 'NumpadSubtract' || e.code === 'Minus' || e.code === 'Slash' && key === '-')) { e.preventDefault(); this.zoomUi(-1); return; }
      if (ctrl && !e.altKey && !e.shiftKey && (key === '0' || e.code === 'Numpad0' || e.code === 'Digit0')) { e.preventDefault(); this.zoomUi(0); return; }
      if (ctrl && key === 's') {
        e.preventDefault();
        if (!this.store) return;
        this.store.flush().then(() => out ? out.saveVersionNow() : null)
          .then(ok => toast(ok ? tr('Guardado. Versión agregada al historial del ítem') : tr('Guardado')));
        return;
      }
      // atajos configurables (Configuración → Atajos)
      if (runShortcut(this, e)) return;
      if (ctrl && !e.shiftKey && key === 'k' && !inEditor) { e.preventDefault(); openPalette(this); return; }
      if (ctrl && e.altKey && e.code === 'Space' && !isTauri) { e.preventDefault(); quickCapture(this); return; }
      if (key === 'Escape' && document.body.classList.contains('is-focus') && !inEditor && !(out && out.selection && out.selection.length)) { e.preventDefault(); toggleFocus(this, false); return; }
      if (key === 'Escape' && this.peekEl && !document.querySelector('#layer > *')) { e.preventDefault(); this.closePeek(); return; }
      if (key === 'Escape' && this.pdfPanel && !inEditor && !document.querySelector('#layer > *') && !(out && out.selection && out.selection.length)) { e.preventDefault(); this.pdfPanel.close(); return; }
      if (inEditor) return; // el editor maneja el resto
      if (this.page) return; // en una página (tag, cronología, configuración) las teclas no van al documento oculto
      if (out && out.onSelectionKey(e)) return;
      if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
      // con el foco en un panel, botón o lista, las teclas son de ese control
      if (e.target.closest && e.target.closest('#pane, #ribbon, #status, .PdfPanel, .Peek, .HelpPane, .Scratch, button, [role="button"], a[href]')) return;
      if (!this.store) return;
      // Sin nada enfocado: Enter o flechas empiezan a editar
      if (key === 'Enter' || key === 'ArrowDown' || key === 'ArrowUp') {
        const v = out.visibleIds();
        const target = key === 'ArrowUp' ? v[v.length - 1] : v[1] || v[0];
        if (target) { e.preventDefault(); out.edit(target, 'content', 'end'); }
      } else if (ctrl && e.code === 'BracketLeft') { e.preventDefault(); out.zoomOut(); }
    });
  }
}

const app = new App();
window.treedots = app;

// Errores inesperados de la interfaz: quedan en el registro local (Configuración → Registro de errores)
let lastErr = '';
const report = (msg) => {
  if (!msg || msg === lastErr) return; // evita repetir el mismo error en bucle
  lastErr = msg;
  api.logError(msg).catch(() => {});
};
window.addEventListener('error', (e) => report(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno})${e.error && e.error.stack ? ' ' + e.error.stack : ''}`));
window.addEventListener('unhandledrejection', (e) => report('Promesa rechazada: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
app.init().catch(e => {
  console.error(e);
  document.body.append(h('div', { class: 'Toast', text: tr('Error al iniciar: ') + e }));
});

/** "hoy 9:00", "ayer 18:30" o la fecha corta. */
function whenText(ms) {
  const d = new Date(ms), now = new Date();
  const hm = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return tr('hoy ') + hm;
  if (diff === 1) return tr('ayer ') + hm;
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}
