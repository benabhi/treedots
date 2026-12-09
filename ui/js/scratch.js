// Anotador del documento: una hoja de texto libre (sin bullets) que sube desde abajo, encima
// de los ítems. Cada documento tiene el suyo y se guarda en la base junto al documento.
import { api } from './api.js';
import { h, toast } from './ui.js';
import { icons } from './icons.js';

export class Scratch {
  constructor(app) {
    this.app = app;
    this.docId = null;
    this.text = '';
    this.dirty = false;
    this.ta = h('textarea', { class: 'Scratch-text', placeholder: 'Notas, borradores, cosas para recordar… (se guarda solo)', spellcheck: app.settings.spellcheck === false ? 'false' : 'true' });
    this.title = h('span', { class: 'Scratch-title' });
    this.saved = h('span', { class: 'Scratch-saved' });
    this.el = h('section', { class: 'Scratch u-hidden' },
      h('div', { class: 'Scratch-grip', title: 'Arrastrá para cambiar la altura' }),
      h('div', { class: 'Scratch-header' },
        h('span', { class: 'Scratch-icon', html: icons.note }), this.title, this.saved,
        h('button', { class: 'Scratch-close', title: 'Cerrar (Ctrl+Shift+N o Esc)', text: '×', onclick: () => this.close() })),
      this.ta);
    // fija sobre el área de los ítems (#main se desplaza, por eso va afuera y sigue su tamaño)
    document.getElementById('app').append(this.el);
    const main = document.getElementById('main');
    this.place = () => { const r = main.getBoundingClientRect(); Object.assign(this.el.style, { left: r.left + 'px', width: r.width + 'px', bottom: (window.innerHeight - r.bottom) + 'px', maxHeight: (r.height - 40) + 'px' }); };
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
    this.applyHeight();
  }

  get isOpen() { return !this.el.classList.contains('u-hidden'); }
  get hasText() { return !!(this.text || '').trim(); }

  applyHeight() {
    const hgt = Number(this.app.settings.scratchHeight) || 0;
    this.el.style.height = hgt ? hgt + 'px' : '42%';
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
    this.title.textContent = 'Anotador' + (d ? ' · ' + (d.title || 'Sin título') : '');
  }

  open() {
    if (!this.docId) { toast('Abrí un documento para usar su anotador'); return; }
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
      if (doc === this.docId) this.saved.textContent = 'Guardado';
    } catch (e) {
      this.dirty = true;
      toast('No se pudo guardar el anotador: ' + e);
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
