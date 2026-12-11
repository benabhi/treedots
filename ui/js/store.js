// Modelo en memoria de un documento: árbol de ítems, cambios pendientes y deshacer/rehacer.
import { api } from './api.js';

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const EMPTY = Object.freeze([]);
const FIELDS = ['content', 'note', 'checked', 'checkbox', 'color', 'heading', 'collapsed', 'numbered', 'extra'];
/** Lo que comparten los espejos de un ítem (los hijos y el plegado son de cada lugar). */
export const MIRROR_FIELDS = ['content', 'note', 'checked', 'checkbox', 'color', 'heading'];

export class DocStore {
  constructor(doc, nodes) {
    this.doc = doc;
    this.id = doc.id;
    this.nodes = new Map();
    this.kids = new Map();
    this.dirty = new Set();
    this.deleted = new Set();
    this.undoStack = [];
    this.redoStack = [];
    this.lastCheckpoint = null;
    this.onSaveState = null; // callback(estado)
    this.saveTimer = null;
    this.saving = null;
    // cambios desde la última vez que la vista los pidió (para redibujar solo lo necesario)
    this.changes = { parents: new Set(), nodes: new Set(), full: false };
    this.load(nodes);
  }

  load(nodes) {
    this.nodes.clear();
    this.kids.clear();
    const sorted = nodes.slice().sort((a, b) => a.position - b.position);
    for (const n of sorted) this.nodes.set(n.id, { ...n });
    for (const n of sorted) {
      // ítems huérfanos (padre inexistente) se cuelgan de la raíz
      if (n.parent_id !== this.id && !this.nodes.has(n.parent_id)) {
        this.nodes.get(n.id).parent_id = this.id;
        this.dirty.add(n.id);
      }
      const pid = this.nodes.get(n.id).parent_id;
      if (!this.kids.has(pid)) this.kids.set(pid, []);
      this.kids.get(pid).push(n.id);
    }
  }

  /** Devuelve y reinicia los cambios acumulados. */
  takeChanges() {
    const c = this.changes;
    this.changes = { parents: new Set(), nodes: new Set(), full: false };
    return c;
  }

  get(id) { return this.nodes.get(id); }
  children(pid) { return this.kids.get(pid) || EMPTY; }
  hasChildren(id) { return this.children(id).length > 0; }
  parentOf(id) { const n = this.nodes.get(id); return n ? n.parent_id : null; }
  indexOf(id) { return this.children(this.parentOf(id)).indexOf(id); }
  isRoot(id) { return id === this.id; }

  ancestors(id) {
    const out = [];
    let p = this.parentOf(id);
    while (p && p !== this.id) { out.unshift(p); p = this.parentOf(p); }
    return out;
  }

  isDescendant(id, ofId) {
    let p = this.parentOf(id);
    while (p) { if (p === ofId) return true; if (p === this.id) return false; p = this.parentOf(p); }
    return false;
  }

  /** Recorre el subárbol en orden (sin incluir la raíz). */
  *walk(rootId) {
    const stack = [...this.children(rootId)].reverse();
    while (stack.length) {
      const id = stack.pop();
      yield id;
      const k = this.children(id);
      for (let i = k.length - 1; i >= 0; i--) stack.push(k[i]);
    }
  }

  // ---------------- Mutaciones ----------------

  markDirty(id) { this.dirty.add(id); this.scheduleSave(); }

  renumber(pid) {
    const k = this.children(pid);
    for (let i = 0; i < k.length; i++) {
      const n = this.nodes.get(k[i]);
      if (n.position !== i + 1) { n.position = i + 1; this.dirty.add(n.id); }
    }
    this.scheduleSave();
  }

  create(parentId, index, fields = {}) {
    const t = Date.now();
    const n = {
      id: uid(), doc_id: this.id, parent_id: parentId, position: 0,
      content: '', note: '', checked: false, checkbox: false, color: 0, heading: 0,
      collapsed: false, numbered: false, mirror: '', extra: '', created: t, modified: t, ...fields,
    };
    n.parent_id = parentId;
    n.doc_id = this.id;
    this.nodes.set(n.id, n);
    if (!this.kids.has(parentId)) this.kids.set(parentId, []);
    const k = this.kids.get(parentId);
    k.splice(index < 0 || index > k.length ? k.length : index, 0, n.id);
    this.dirty.add(n.id);
    this.changes.parents.add(parentId);
    this.renumber(parentId);
    return n;
  }

  update(id, fields) {
    const n = this.nodes.get(id);
    if (!n) return;
    let changed = false;
    for (const k in fields) if (n[k] !== fields[k]) { n[k] = fields[k]; changed = true; }
    if (changed) {
      n.modified = Date.now(); this.markDirty(id); this.changes.nodes.add(id);
      // espejos: lo mismo en los otros lugares del ítem
      if (n.mirror && DocStore.onMirror && !DocStore.syncing) {
        const shared = {};
        for (const k of MIRROR_FIELDS) if (k in fields) shared[k] = n[k];
        if (Object.keys(shared).length) DocStore.onMirror(this, id, n.mirror, shared);
      }
    }
    return changed;
  }

  move(id, newParent, index) {
    const n = this.nodes.get(id);
    if (!n || id === newParent || this.isDescendant(newParent, id)) return false;
    const old = this.kids.get(n.parent_id);
    const oldIdx = old.indexOf(id);
    old.splice(oldIdx, 1);
    if (n.parent_id === newParent && index > oldIdx) index--;
    const oldParent = n.parent_id;
    n.parent_id = newParent;
    if (!this.kids.has(newParent)) this.kids.set(newParent, []);
    const k = this.kids.get(newParent);
    k.splice(Math.max(0, Math.min(index, k.length)), 0, id);
    n.modified = Date.now();
    this.dirty.add(id);
    this.changes.parents.add(oldParent).add(newParent);
    this.renumber(oldParent);
    if (oldParent !== newParent) this.renumber(newParent);
    return true;
  }

  remove(id) {
    const n = this.nodes.get(id);
    if (!n) return;
    const all = [id, ...this.walk(id)];
    const k = this.kids.get(n.parent_id);
    k.splice(k.indexOf(id), 1);
    for (const x of all) {
      this.nodes.delete(x);
      this.kids.delete(x);
      this.dirty.delete(x);
      this.deleted.add(x);
    }
    this.changes.parents.add(n.parent_id);
    this.renumber(n.parent_id);
  }

  /** Copia profunda de un subárbol (para duplicar, mover a otro documento, portapapeles).
   *  keepMirror: al mover, el ítem sigue siendo espejo; al duplicar o copiar, no. */
  cloneTree(id, keepMirror = false, gmap = null) {
    const n = this.nodes.get(id);
    const out = {};
    for (const f of FIELDS) out[f] = n[f];
    if (keepMirror && n.mirror) out.mirror = n.mirror;
    // una copia de un grupo es un grupo nuevo (pasar el mismo gmap a todos los ítems copiados juntos)
    if (!keepMirror && out.extra && out.extra.includes('"g"')) {
      try {
        const e = JSON.parse(out.extra);
        if (e.g) { gmap ||= new Map(); if (!gmap.has(e.g)) gmap.set(e.g, uid()); e.g = gmap.get(e.g); out.extra = JSON.stringify(e); }
      } catch { /* nada */ }
    }
    out.children = this.children(id).map(c => this.cloneTree(c, keepMirror, gmap));
    return out;
  }

  insertTree(parentId, index, tree) {
    const { children, ...fields } = tree;
    const n = this.create(parentId, index, fields);
    (children || []).forEach((c, i) => this.insertTree(n.id, i, c));
    return n;
  }

  // ---------------- Deshacer / rehacer ----------------

  snapshot() {
    return Array.from(this.nodes.values(), n => ({ ...n }));
  }

  /** Punto de restauración. Las ediciones de texto seguidas en el mismo ítem se agrupan. */
  checkpoint(kind = 'op', nodeId = null, focus = null) {
    const now = Date.now();
    const lc = this.lastCheckpoint;
    if (kind === 'typing' && lc && lc.kind === 'typing' && lc.nodeId === nodeId && now - lc.time < 1500) {
      lc.time = now;
      return;
    }
    this.undoStack.push({ nodes: this.snapshot(), focus });
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack.length = 0;
    this.lastCheckpoint = { kind, nodeId, time: now };
  }

  breakTyping() { this.lastCheckpoint = null; }

  restore(nodes) {
    const ids = new Set(nodes.map(n => n.id));
    for (const id of this.nodes.keys()) if (!ids.has(id)) this.deleted.add(id);
    const before = this.nodes;
    const same = (a, b) => a && b && a.parent_id === b.parent_id && a.position === b.position && (a.mirror || '') === (b.mirror || '') && FIELDS.every(f => a[f] === b[f]);
    const changed = nodes.filter(n => !same(before.get(n.id), n)).map(n => n.id);
    this.nodes = new Map();
    this.load(nodes);
    // solo se guardan los ítems que cambiaron (antes se reescribía todo el documento)
    for (const id of changed) { this.dirty.add(id); this.deleted.delete(id); }
    // deshacer en un espejo también vuelve atrás los otros lugares
    if (DocStore.onMirror && !DocStore.syncing) {
      for (const id of changed) {
        const n = this.nodes.get(id), b = before.get(id);
        if (!n || !n.mirror || !b || MIRROR_FIELDS.every(f => n[f] === b[f])) continue;
        const shared = {};
        for (const k of MIRROR_FIELDS) shared[k] = n[k];
        DocStore.onMirror(this, id, n.mirror, shared);
      }
    }
    this.changes.full = true;
    this.scheduleSave();
  }

  undo(focus) {
    const s = this.undoStack.pop();
    if (!s) return null;
    this.redoStack.push({ nodes: this.snapshot(), focus });
    this.restore(s.nodes);
    this.lastCheckpoint = null;
    return s.focus;
  }

  redo(focus) {
    const s = this.redoStack.pop();
    if (!s) return null;
    this.undoStack.push({ nodes: this.snapshot(), focus });
    this.restore(s.nodes);
    this.lastCheckpoint = null;
    return s.focus;
  }

  // ---------------- Guardado ----------------

  scheduleSave() {
    if (this.onSaveState) this.onSaveState('pending');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 350);
  }

  async flush() {
    clearTimeout(this.saveTimer);
    if (this.saving) await this.saving;
    if (!this.dirty.size && !this.deleted.size) { if (this.onSaveState) this.onSaveState('saved'); return; }
    const upserts = [...this.dirty].map(id => this.nodes.get(id)).filter(Boolean).map(n => ({ ...n }));
    const deletes = [...this.deleted];
    this.dirty.clear();
    this.deleted.clear();
    if (this.onSaveState) this.onSaveState('saving');
    this.saving = api.saveNodes(this.id, upserts, deletes)
      .then(() => { if (this.onSaveState) this.onSaveState(this.dirty.size ? 'pending' : 'saved'); })
      .catch(e => {
        console.error(e);
        for (const n of upserts) if (this.nodes.has(n.id)) this.dirty.add(n.id);
        for (const d of deletes) this.deleted.add(d);
        if (this.onSaveState) this.onSaveState('error', String(e));
        this.saveTimer = setTimeout(() => this.flush(), 3000);
      })
      .finally(() => { this.saving = null; });
    return this.saving;
  }
}
