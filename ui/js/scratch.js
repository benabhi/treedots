// Anotador del documento: una hoja de texto libre (sin bullets) que sube desde abajo, encima
// de los ítems. Cada documento tiene el suyo y se guarda en la base junto al documento.
import { api } from './api.js';
import { h, toast } from './ui.js';
import { icons } from './icons.js';
import { t as tr } from './i18n.js';

export class Scratch {
  constructor(app) {
    this.app = app;
    this.docId = null;
    this.text = '';
    this.dirty = false;
    this.ta = h('textarea', { class: 'Scratch-text', placeholder: tr('Notas, borradores, cosas para recordar… (se guarda solo)'), spellcheck: app.settings.spellcheck === false ? 'false' : 'true' });
    this.title = h('span', { class: 'Scratch-title' });
    this.saved = h('span', { class: 'Scratch-saved' });
    this.el = h('section', { class: 'Scratch u-hidden' },
      h('div', { class: 'Scratch-grip', title: tr('Arrastrá para cambiar la altura') }),
      h('div', { class: 'Scratch-header' },
        h('span', { class: 'Scratch-icon', html: icons.note }), this.title, this.saved,
        this.floatBtn = h('button', { class: 'Scratch-btn', onclick: () => this.setFloating(!this.floating) }),
        h('button', { class: 'Scratch-close', title: tr('Cerrar (Ctrl+Shift+N o Esc)'), text: '×', onclick: () => this.close() })),
      this.ta);
    // fija sobre el área de los ítems (#main se desplaza, por eso va afuera y sigue su tamaño)
    document.getElementById('app').append(this.el);
    const main = document.getElementById('main');
    this.place = () => {
      if (this.floating) return this.placeFloating();
      const r = main.getBoundingClientRect();
      Object.assign(this.el.style, { left: r.left + 'px', top: '', width: r.width + 'px', bottom: (window.innerHeight - r.bottom) + 'px', maxHeight: (r.height - 40) + 'px' });
    };
    new ResizeObserver(this.place).observe(main);
    window.addEventListener('resize', this.place);
    this.ta.addEventListener('input', () => { this.dirty = true; this.saved.textContent = ''; this.saveSoon(); });
    this.ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); }
      // Tab escribe una sangría en vez de salir del cuadro
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const { selectionStart: a, selectionEnd: b, value } = this.ta;
        this.ta.value = value.slice(0, a) + '\t' + value.slice(b);
        this.ta.selectionStart = this.ta.selectionEnd = a + 1;
        this.ta.dispatchEvent(new Event('input'));
      }
      e.stopPropagation();
    });
    this.ta.addEventListener('blur', () => this.flush());
    this.bindResize();
    this.bindFloat();
    this.setFloating(!!app.settings.scratchFloat, false);
  }

  get isOpen() { return !this.el.classList.contains('u-hidden'); }
  get hasText() { return !!(this.text || '').trim(); }

  applyHeight() {
    const hgt = Number(this.app.settings.scratchHeight) || 0;
    this.el.style.height = hgt ? hgt + 'px' : '42%';
  }

  /** Despegar (ventanita flotante dentro de treedots) o acoplar abajo. */
  setFloating(on, save = true) {
    this.floating = on;
    this.el.classList.toggle('is-floating', on);
    this.floatBtn.innerHTML = on ? icons.dockBottom : icons.popOut;
    this.floatBtn.title = on ? tr('Acoplar abajo') : tr('Despegar como ventana flotante');
    if (save) this.app.setSetting('scratchFloat', on);
    if (on) this.placeFloating();
    else { this.el.style.width = ''; this.applyHeight(); this.place(); }
    if (this.isOpen) this.ta.focus();
  }

  /** Posición y tamaño guardados, siempre dentro de la ventana. */
  placeFloating() {
    const r = this.app.settings.scratchRect || {};
    const W = window.innerWidth, H = window.innerHeight;
    const w = Math.max(240, Math.min(W - 20, r.w || 420)), hh = Math.max(140, Math.min(H - 40, r.h || 320));
    const x = Math.max(0, Math.min(W - w, r.x ?? W - w - 40)), y = Math.max(0, Math.min(H - hh - 20, r.y ?? 80));
    Object.assign(this.el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px', bottom: '', maxHeight: '' });
  }

  saveRect() {
    const b = this.el.getBoundingClientRect();
    this.app.setSetting('scratchRect', { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) });
  }

  bindFloat() {
    // flotante: se mueve arrastrando la cabecera
    this.el.querySelector('.Scratch-header').addEventListener('mousedown', (e) => {
      if (!this.floating || e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      const b = this.el.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
      document.body.classList.add('is-moving');
      const move = (ev) => {
        this.el.style.left = Math.max(0, Math.min(window.innerWidth - b.width, b.left + ev.clientX - sx)) + 'px';
        this.el.style.top = Math.max(0, Math.min(window.innerHeight - 40, b.top + ev.clientY - sy)) + 'px';
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('is-moving');
        this.saveRect();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
    // y se achica con la esquina (resize de CSS): se guarda el tamaño al soltar
    this.el.addEventListener('mouseup', () => { if (this.floating) this.saveRect(); });
  }

  /** Al cambiar de documento: guarda el anterior y carga el nuevo. */
  async setDoc(docId) {
    if (docId === this.docId) return;
    await this.flush();
    this.docId = docId;
    this.text = docId ? await api.getScratch(docId).catch(() => '') : '';
    if (this.docId !== docId) return;
    this.ta.value = this.text;
    this.dirty = false;
    this.saved.textContent = '';
    this.updateTitle();
    if (!docId && this.isOpen) this.close();
    this.app.updateStats && this.app.updateStats();
  }

  updateTitle() {
    const d = this.app.docs && this.app.docs.find(x => x.id === this.docId);
    this.title.textContent = tr('Anotador') + (d ? ' · ' + (d.title || tr('Sin título')) : '');
  }

  open() {
    if (!this.docId) { toast(tr('Abrí un documento para usar su anotador')); return; }
    if (this.app.outline && this.app.outline.editing) this.app.outline.exitEdit();
    this.updateTitle();
    this.el.classList.remove('u-hidden');
    this.place();
    // entra con una animación desde abajo
    this.el.classList.add('is-entering'); void this.el.offsetWidth; this.el.classList.remove('is-entering');
    this.app.setSetting('scratchOpen', true);
    this.ta.focus();
    this.app.updateStats && this.app.updateStats();
  }

  close() {
    this.flush();
    this.el.classList.add('u-hidden');
    this.app.setSetting('scratchOpen', false);
    this.app.updateStats && this.app.updateStats();
  }

  toggle() { this.isOpen ? this.close() : this.open(); }

  saveSoon() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 600); }

  async flush() {
    clearTimeout(this.timer);
    if (!this.dirty || !this.docId) return;
    const doc = this.docId, text = this.ta.value;
    this.dirty = false;
    this.text = text;
    try {
      await api.saveScratch(doc, text);
      if (doc === this.docId) this.saved.textContent = tr('Guardado');
    } catch (e) {
      this.dirty = true;
      toast(tr('No se pudo guardar el anotador: ') + e);
    }
    this.app.updateStats && this.app.updateStats();
  }

  bindResize() {
    const grip = this.el.querySelector('.Scratch-grip');
    grip.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const main = document.getElementById('main');
      const startY = e.clientY, startH = this.el.getBoundingClientRect().height;
      const max = main.getBoundingClientRect().height - 60;
      document.body.classList.add('is-resizing-v');
      const move = (ev) => { this.el.style.height = Math.max(90, Math.min(max, startH - (ev.clientY - startY))) + 'px'; };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('is-resizing-v');
        this.app.setSetting('scratchHeight', Math.round(this.el.getBoundingClientRect().height));
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }
}
