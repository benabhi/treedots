// Puente con el backend en Rust (Tauri). Si se abre en un navegador común,
// usa un backend simulado en localStorage para poder probar la interfaz.

const tauri = window.__TAURI__;
export const isTauri = !!(tauri && tauri.core);
const isWindows = navigator.userAgent.includes('Windows');

function invoke(cmd, args = {}, options) {
  return tauri.core.invoke(cmd, args, options);
}

// ---------------- Backend simulado (solo para pruebas en navegador) ----------------
const LS = 'treedots-mock';
// varias bases simuladas: la principal en 'treedots-mock', las demás en 'treedots-mock:<ruta>'
const MOCK_MAIN = 'treedots.db';
const mockCur = () => localStorage.getItem('treedots-mock-cur') || MOCK_MAIN;
const mockKey = (p = mockCur()) => p === MOCK_MAIN ? LS : LS + ':' + p;
const mockRecent = () => { try { return JSON.parse(localStorage.getItem('treedots-mock-recent')) || [MOCK_MAIN]; } catch { return [MOCK_MAIN]; } };
const mockRemember = (p) => { const r = mockRecent().filter(x => x !== p); r.unshift(p); localStorage.setItem('treedots-mock-recent', JSON.stringify(r)); localStorage.setItem('treedots-mock-cur', p); };
function mockLoad() {
  try { return JSON.parse(localStorage.getItem(mockKey())) || null; } catch { return null; }
}
let mock = null;
function mockDb() {
  if (mock) return mock;
  mock = mockLoad();
  if (!mock) mock = { docs: [], nodes: {}, images: {}, settings: {} };
  return mock;
}
function mockSave() { try { localStorage.setItem(mockKey(), JSON.stringify(mock)); } catch (e) { console.warn(e); } }

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const mockApi = {
  async logError(message) { (window.__tdErrors = window.__tdErrors || []).push(message); },
  async openLogs() { return ''; },
  async getInfo() { return { db_path: '(navegador: localStorage)', data_dir: '-', version: 'dev' }; },
  async listDocs() { return mockDb().docs.slice().sort((a, b) => a.position - b.position); },
  async saveDoc(doc) {
    const db = mockDb(); const i = db.docs.findIndex(d => d.id === doc.id);
    if (i >= 0) db.docs[i] = doc; else db.docs.push(doc); mockSave();
  },
  async deleteDoc(id) {
    const db = mockDb(); const kill = new Set([id]); let grew = true;
    while (grew) { grew = false; for (const d of db.docs) if (d.parent_id && kill.has(d.parent_id) && !kill.has(d.id)) { kill.add(d.id); grew = true; } }
    db.docs = db.docs.filter(d => !kill.has(d.id));
    for (const k in db.nodes) if (kill.has(db.nodes[k].doc_id)) delete db.nodes[k];
    mockSave();
  },
  async loadDoc(docId) { return Object.values(mockDb().nodes).filter(n => n.doc_id === docId).sort((a, b) => a.position - b.position); },
  async saveNodes(docId, upserts, deletes) {
    const db = mockDb();
    for (const n of upserts) { db.nodes[n.id] = n; if ((n.extra || '').includes('"sec"') && db.history) delete db.history[n.id]; }
    // espejos: lo compartido llega a los otros lugares (como hace la base real)
    const SHARED = ['content', 'note', 'checked', 'checkbox', 'color', 'heading'];
    for (const n of upserts) {
      if (!n.mirror) continue;
      for (const o of Object.values(db.nodes)) if (o.mirror === n.mirror && o.id !== n.id && SHARED.some(f => o[f] !== n[f])) { SHARED.forEach(f => { o[f] = n[f]; }); o.modified = n.modified; }
    }
    for (const id of deletes) { delete db.nodes[id]; if (db.history) delete db.history[id]; }
    mockSave();
  },
  async mirrorPlaces(group) { return Object.values(mockDb().nodes).filter(n => n.mirror === group).sort((a, b) => a.created - b.created).map(n => [n.id, n.doc_id]); },
  async addVersion(nodeId, docId, content, note, manual = false) {
    const db = mockDb(); db.history ||= {};
    if (!content && !note) return false;
    const h = (db.history[nodeId] ||= []);
    if (h.length && h[0].content === content && h[0].note === note) {
      if (!manual) return false;
      h[0].manual = true; h[0].ts = Date.now(); mockSave(); return true;
    }
    h.unshift({ ts: Date.now(), content, note, manual: !!manual }); h.length = Math.min(h.length, 50);
    mockSave(); return true;
  },
  async pdfAnnotations(fileId) { return ((mockDb().pdfAnn) || []).filter(a => a.file_id === fileId); },
  async savePdfAnnotation(a) {
    const db = mockDb(); db.pdfAnn ||= [];
    db.pdfAnn = db.pdfAnn.filter(x => x.id !== a.id); db.pdfAnn.push({ ...a, created: a.created || Date.now() }); mockSave();
  },
  async deletePdfAnnotation(id) { const db = mockDb(); db.pdfAnn = (db.pdfAnn || []).filter(x => x.id !== id); mockSave(); },
  async dbStatus() { const pw = localStorage.getItem('treedots-mock-pw'); return { locked: !!pw && sessionStorage.getItem('treedots-mock-open') !== '1', encrypted: !!pw, path: '(navegador)' }; },
  async unlockDb(password) { const ok = password === localStorage.getItem('treedots-mock-pw'); if (ok) sessionStorage.setItem('treedots-mock-open', '1'); return ok; },
  async setDbPassword(current, password) {
    const pw = localStorage.getItem('treedots-mock-pw');
    if (pw && current !== pw) throw 'La contraseña actual no es correcta';
    if (password) { localStorage.setItem('treedots-mock-pw', password); sessionStorage.setItem('treedots-mock-open', '1'); } else localStorage.removeItem('treedots-mock-pw');
  },
  async lockDb() { sessionStorage.removeItem('treedots-mock-open'); },
  async getScratch(docId) { return ((mockDb().scratch) || {})[docId] || ''; },
  async saveScratch(docId, text) { const db = mockDb(); db.scratch ||= {}; if (text.trim()) db.scratch[docId] = text; else delete db.scratch[docId]; mockSave(); },
  async nodeHistory(nodeId) { return (mockDb().history || {})[nodeId] || []; },
  async resetAll() { mock = { docs: [], nodes: {}, images: {}, settings: {} }; mockSave(); return '(navegador)'; },
  async autoBackup() { const db = mockDb(); db.backups = (db.backups || 0) + 1; mockSave(); return '(navegador) copia ' + db.backups; },
  async pickFolder() { return null; },
  async openFolder() {},
  onQuickCapture(cb) { window.addEventListener('td-quick-capture', cb); },
  async searchMany(query) { return this.search(query); },
  async search(query, all = false) {
    const db = mockDb(); const terms = query.toLowerCase().split(/\s+/).filter(Boolean); const out = [];
    if (!terms.length && !all) return out;
    for (const d of db.docs) for (const n of Object.values(db.nodes)) {
      if (n.doc_id !== d.id) continue;
      const t = (n.content + '\n' + n.note).toLowerCase();
      if (terms.every(x => t.includes(x))) out.push({ doc_id: d.id, doc_title: d.title, node_id: n.id, content: n.content, note: n.note, checkbox: !!n.checkbox, checked: !!n.checked, color: n.color || 0, modified: n.modified || 0, mirror: n.mirror || '', extra: n.extra || '' });
      if (out.length >= (all ? 20000 : 500)) return out;
    }
    return out;
  },
  async getSettings() { return Object.entries(mockDb().settings); },
  async setSetting(key, value) { mockDb().settings[key] = value; mockSave(); },
  async saveImage(id, mime, data) { mockDb().images[id] = `data:${mime};base64,${data}`; mockSave(); },
  imageUrl(id) { return mockBlobs.get(id)?.url || (mockDb().images[id]) || ''; },
  async saveBlob(id, file) {
    mockBlobs.set(id, { url: URL.createObjectURL(file), name: file.name });
    // los archivos chicos también quedan guardados para la próxima vez
    if (file.size < 1.5e6) {
      const r = new FileReader();
      await new Promise(ok => { r.onload = ok; r.readAsDataURL(file); });
      mockDb().images[id] = r.result; mockSave();
    }
  },
  async pickFiles() { return null; },
  async saveFileAs(id, name) {
    const a = document.createElement('a'); a.href = this.imageUrl(id); a.download = name; a.click(); return name;
  },
  async openFile(id) { window.open(this.imageUrl(id), '_blank'); },
  async exportDoc(docId, rootId, title, format) {
    const nodes = await this.loadDoc(docId);
    const kids = {}; nodes.forEach(n => (kids[n.parent_id] ||= []).push(n));
    const lines = [];
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const walk = (pid, d) => (kids[pid] || []).forEach(n => {
      if (format === 'opml') lines.push(`${'  '.repeat(d + 2)}<outline text="${esc(n.content)}"${n.note ? ` _note="${esc(n.note)}"` : ''}>`);
      else lines.push(`${'    '.repeat(d)}- ${n.content}`);
      walk(n.id, d + 1);
      if (format === 'opml') lines.push(`${'  '.repeat(d + 2)}</outline>`);
    });
    walk(rootId, 0);
    if (format === 'opml') return `<?xml version="1.0" encoding="utf-8"?>\n<opml version="2.0">\n  <head><title>${esc(title)}</title></head>\n  <body>\n${lines.join('\n')}\n  </body>\n</opml>\n`;
    return (format === 'markdown' ? `# ${title}\n\n` : '') + lines.join('\n') + '\n';
  },
  async saveTextFile(name, content) { download(name, content); return name; },
  async exportBackup() {
    const db = mockDb();
    download('treedots-backup.json', JSON.stringify({ app: 'treedots', version: 1, exported_at: Date.now(), docs: db.docs, nodes: Object.values(db.nodes), images: [], settings: Object.entries(db.settings) }));
    return 'treedots-backup.json';
  },
  async importBackup() { alert('Disponible en la app de escritorio'); return false; },
  async importFile() { alert('Disponible en la app de escritorio'); return null; },
  async copyDatabase() { alert('Disponible en la app de escritorio'); return null; },
  async openDatabase() { alert('Disponible en la app de escritorio'); return null; },
  async listDatabases() {
    const cur = mockCur();
    return mockRecent().concat(mockRecent().includes(cur) ? [] : [cur]).map(p => {
      let d = null; try { d = p === cur ? mockDb() : JSON.parse(localStorage.getItem(mockKey(p))); } catch { /* nada */ }
      const st = (d && d.settings) || {};
      const txt = (v) => { try { return v == null ? '' : (typeof v === 'string' && v.startsWith('"') ? JSON.parse(v) : v); } catch { return v; } };
      return { path: p, name: txt(st.dbName) || '', desc: txt(st.dbDesc) || '', items: d ? Object.keys(d.nodes || {}).length : 0, bytes: d ? JSON.stringify(d).length : 0, encrypted: false, current: p === cur, exists: p === cur || !!d };
    });
  },
  async switchDatabase(path) { mockSave(); mockRemember(path); mock = null; return path; },
  async createDatabase(name) {
    const base = (name || 'base').toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'base';
    let p = `bases/${base}.db`, i = 2;
    while (localStorage.getItem(mockKey(p))) p = `bases/${base}-${i++}.db`;
    mockSave(); mockRemember(p); mock = { docs: [], nodes: {}, images: {}, settings: {} }; mockSave();
    return p;
  },
  async forgetDatabase(path) { localStorage.setItem('treedots-mock-recent', JSON.stringify(mockRecent().filter(x => x !== path))); },
  async unforgetDatabase(path) { const r = mockRecent(); if (!r.includes(path)) localStorage.setItem('treedots-mock-recent', JSON.stringify([...r, path])); },
  async deleteDatabase(path) { localStorage.removeItem(mockKey(path)); await this.forgetDatabase(path); return 'copias/borrada.db'; },
  async revealDatabase() { return null; },
  async openUrl(url) { window.open(url, '_blank'); },
  async installUpdate(url, name) { window.__tdInstall = { url, name }; },
  async quit() { window.__tdQuit = true; },
  async openElsewhere() { return JSON.parse(localStorage.getItem('treedots-mock-elsewhere') || 'null'); },
};

const mockBlobs = new Map();

// ---------------- Backend real ----------------
const tauriApi = {
  getInfo: () => invoke('get_info'),
  listDocs: () => invoke('list_docs'),
  saveDoc: (doc) => invoke('save_doc', { doc }),
  deleteDoc: (id) => invoke('delete_doc', { id }),
  loadDoc: (docId) => invoke('load_doc', { docId }),
  saveNodes: (docId, upserts, deletes) => invoke('save_nodes', { docId, upserts, deletes }),
  mirrorPlaces: (group) => invoke('mirror_places', { group }),
  search: (query, all = false) => invoke('search', { query, all }),
  logError: (message) => invoke('log_error', { message }),
  openLogs: () => invoke('open_logs'),
  getSettings: () => invoke('get_settings'),
  setSetting: (key, value) => invoke('set_setting', { key, value }),
  saveImage: (id, mime, data) => invoke('save_image', { id, mime, data }),
  saveBlob: async (id, file) => invoke('save_blob', new Uint8Array(await file.arrayBuffer()), {
    headers: { 'x-id': id, 'x-mime': encodeURIComponent(file.type || ''), 'x-name': encodeURIComponent(file.name || '') },
  }),
  pickFiles: (imagesOnly = false) => invoke('pick_files', { imagesOnly }),
  saveFileAs: (id, name) => invoke('save_file_as', { id, name }),
  openFile: (id, name) => invoke('open_file', { id, name }),
  imageUrl: (id) => isWindows ? `http://tdimg.localhost/${id}` : `tdimg://localhost/${id}`,
  exportDoc: (docId, rootId, title, format) => invoke('export_doc', { docId, rootId, title, format }),
  saveTextFile: (defaultName, content, ext) => invoke('save_text_file', { defaultName, content, ext }),
  exportBackup: () => invoke('export_backup'),
  importBackup: () => invoke('import_backup'),
  importFile: () => invoke('import_file'),
  copyDatabase: () => invoke('copy_database'),
  openDatabase: (create) => invoke('open_database', { create }),
  listDatabases: () => invoke('list_databases'),
  switchDatabase: (path) => invoke('switch_database', { path }),
  createDatabase: (name) => invoke('create_database', { name }),
  forgetDatabase: (path) => invoke('forget_database', { path }),
  unforgetDatabase: (path) => invoke('unforget_database', { path }),
  deleteDatabase: (path) => invoke('delete_database', { path }),
  revealDatabase: (path) => invoke('reveal_database', { path }),
  nodeHistory: (nodeId) => invoke('node_history', { nodeId }),
  searchMany: (query) => invoke('search_many', { query }),
  pdfAnnotations: (fileId) => invoke('pdf_annotations', { fileId }),
  savePdfAnnotation: (annotation) => invoke('save_pdf_annotation', { annotation }),
  deletePdfAnnotation: (id) => invoke('delete_pdf_annotation', { id }),
  dbStatus: () => invoke('db_status'),
  unlockDb: (password) => invoke('unlock_db', { password }),
  setDbPassword: (current, newPassword) => invoke('set_db_password', { current, newPassword }),
  lockDb: () => invoke('lock_db'),
  getScratch: (docId) => invoke('get_scratch', { docId }),
  saveScratch: (docId, text) => invoke('save_scratch', { docId, text }),
  addVersion: (nodeId, docId, content, note, manual = false) => invoke('add_version', { nodeId, docId, content, note, manual }),
  autoBackup: (dir, keep) => invoke('auto_backup', { dir: dir || null, keep }),
  resetAll: (dir) => invoke('reset_all', { dir: dir || null }),
  pickFolder: () => invoke('pick_folder'),
  openFolder: (path) => invoke('open_folder', { path }),
  onQuickCapture: (cb) => tauri.event.listen('quick-capture', cb),
  installUpdate: (url, name) => invoke('install_update', { url, name }),
  openElsewhere: () => invoke('open_elsewhere'),
  quit: () => invoke('quit_app'),
  openUrl: (url) => tauri.opener ? tauri.opener.openUrl(url) : invoke('plugin:opener|open_url', { url }),
};

export const api = isTauri ? tauriApi : mockApi;
