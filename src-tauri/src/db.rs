//! Capa de almacenamiento: un único archivo SQLite fácil de copiar a otra PC.

use crate::model::*;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::{Path, PathBuf};

pub type Result<T> = std::result::Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

pub struct Db {
    pub conn: Connection,
    pub path: PathBuf,
    /// Contraseña con la que se abrió (None = base sin cifrar).
    key: Option<String>,
    /// La base está cifrada y todavía no se puso la contraseña: `conn` es una base vacía en memoria.
    pub locked: bool,
}

/// Error que devuelve `open_with_key` cuando falta la contraseña o no es la correcta.
pub const LOCKED: &str = "BASE_CIFRADA";

fn sql_str(s: &str) -> String { format!("'{}'", s.replace('\'', "''")) }

/// Versión de la estructura de la base (PRAGMA user_version).
/// Al cambiar la estructura: subir este número y agregar el paso en `migrate`.
pub const SCHEMA_VERSION: i64 = 6;

const SCHEMA: &str = r#"
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS docs (
    id        TEXT PRIMARY KEY,
    parent_id TEXT,
    kind      TEXT NOT NULL DEFAULT 'doc',
    title     TEXT NOT NULL DEFAULT '',
    position  REAL NOT NULL DEFAULT 0,
    collapsed INTEGER NOT NULL DEFAULT 0,
    created   INTEGER NOT NULL DEFAULT 0,
    modified  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS nodes (
    id        TEXT PRIMARY KEY,
    doc_id    TEXT NOT NULL,
    parent_id TEXT NOT NULL,
    position  REAL NOT NULL DEFAULT 0,
    content   TEXT NOT NULL DEFAULT '',
    note      TEXT NOT NULL DEFAULT '',
    checked   INTEGER NOT NULL DEFAULT 0,
    checkbox  INTEGER NOT NULL DEFAULT 0,
    color     INTEGER NOT NULL DEFAULT 0,
    heading   INTEGER NOT NULL DEFAULT 0,
    collapsed INTEGER NOT NULL DEFAULT 0,
    numbered  INTEGER NOT NULL DEFAULT 0,
    created   INTEGER NOT NULL DEFAULT 0,
    modified  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS nodes_doc ON nodes(doc_id);

CREATE TABLE IF NOT EXISTS images (
    id      TEXT PRIMARY KEY,
    mime    TEXT NOT NULL,
    data    BLOB NOT NULL,
    created INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Versiones anteriores de cada ítem (historial)
CREATE TABLE IF NOT EXISTS node_history (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    node_id TEXT NOT NULL,
    doc_id  TEXT NOT NULL,
    content TEXT NOT NULL,
    note    TEXT NOT NULL,
    ts      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS node_history_node ON node_history(node_id, ts);
"#;

const PDF_SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS pdf_annotations (
    id      TEXT PRIMARY KEY,
    file_id TEXT NOT NULL,
    page    INTEGER NOT NULL,
    kind    TEXT NOT NULL,
    rects   TEXT NOT NULL,
    text    TEXT NOT NULL DEFAULT '',
    color   TEXT NOT NULL DEFAULT '',
    node_id TEXT NOT NULL,
    doc_id  TEXT NOT NULL,
    created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pdf_annotations_file ON pdf_annotations(file_id);
"#;

const SCRATCH_SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS doc_scratch (
    doc_id   TEXT PRIMARY KEY,
    text     TEXT NOT NULL,
    modified INTEGER NOT NULL
);
"#;

impl Db {
    pub fn open(path: &Path) -> Result<Db> {
        Self::open_with_key(path, None)
    }

    /// Base cifrada que espera su contraseña (no se puede usar hasta `open_with_key`).
    pub fn locked_placeholder(path: &Path) -> Db {
        Db { conn: Connection::open_in_memory().expect("base en memoria"), path: path.to_path_buf(), key: None, locked: true }
    }

    pub fn is_encrypted(&self) -> bool { self.key.is_some() }

    /// Nombre, descripción (settings dbName / dbDesc) y cantidad de ítems.
    pub fn meta(&self) -> Result<(String, String, i64)> {
        let get = |k: &str| -> String {
            self.conn.query_row("SELECT value FROM settings WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok()
                .map(|s| serde_json::from_str::<String>(&s).unwrap_or(s)).unwrap_or_default()
        };
        let items = self.conn.query_row("SELECT count(*) FROM nodes", [], |r| r.get::<_, i64>(0)).map_err(err)?;
        Ok((get("dbName"), get("dbDesc"), items))
    }

    pub fn password_matches(&self, pw: &str) -> bool { self.key.as_deref() == Some(pw) }

    /// ¿El archivo es una base cifrada? (sin contraseña no se puede leer)
    #[cfg(test)]
    pub fn needs_password(path: &Path) -> bool {
        if !path.exists() { return false; }
        match Connection::open(path) {
            Ok(c) => c.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get::<_, i64>(0)).is_err(),
            Err(_) => false,
        }
    }

    pub fn open_with_key(path: &Path, key: Option<&str>) -> Result<Db> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(err)?;
        }
        let conn = Connection::open(path).map_err(err)?;
        let key = key.filter(|k| !k.is_empty()).map(|k| k.to_string());
        if let Some(k) = &key {
            conn.execute_batch(&format!("PRAGMA key = {};", sql_str(k))).map_err(err)?;
        }
        // si está cifrada (o la contraseña no es la correcta) no se puede leer nada
        if conn.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get::<_, i64>(0)).is_err() {
            return Err(LOCKED.into());
        }
        // minúsculas de verdad (SQLite solo baja A-Z): la búsqueda encuentra "Ángel" escribiendo "ángel"
        conn.create_scalar_function("td_lower", 1, rusqlite::functions::FunctionFlags::SQLITE_UTF8 | rusqlite::functions::FunctionFlags::SQLITE_DETERMINISTIC, |ctx| {
            Ok(ctx.get::<Option<String>>(0)?.map(|s| s.to_lowercase()))
        }).map_err(err)?;
        let db = Db { conn, path: path.to_path_buf(), key, locked: false };
        db.migrate()?;
        let _ = db.conn.query_row("PRAGMA journal_mode = WAL", [], |_| Ok(()));
        // Al abrir, se borran las anotaciones de PDF cuyo ítem ya no existe y las imágenes que ya no usa
        // ningún ítem (durante la sesión se conservan, así Ctrl+Z las recupera)
        if let Err(e) = db.purge_orphan_annotations() {
            crate::log::error(&format!("no se pudieron limpiar anotaciones de PDF: {e}"));
        }
        if let Err(e) = db.purge_lonely_mirrors() {
            crate::log::error(&format!("no se pudieron limpiar espejos: {e}"));
        }
        if let Err(e) = db.purge_unused_images() {
            crate::log::error(&format!("no se pudieron limpiar imágenes: {e}"));
        }
        Ok(db)
    }

    /// Cifra la base, cambia su contraseña o (con None) la deja sin cifrar. Se exporta a un archivo
    /// nuevo y se reemplaza el original; si algo falla, el original queda como estaba.
    pub fn set_password(&mut self, new_key: Option<&str>) -> Result<()> {
        let new_key = new_key.filter(|k| !k.is_empty());
        let tmp = self.path.with_extension("db.cifrando");
        let _ = std::fs::remove_file(&tmp);
        self.conn
            .execute_batch(&format!(
                "ATTACH DATABASE {} AS nueva KEY {}; SELECT sqlcipher_export('nueva'); PRAGMA nueva.user_version = {}; DETACH DATABASE nueva;",
                sql_str(&tmp.to_string_lossy()),
                sql_str(new_key.unwrap_or("")),
                self.schema_version()?
            ))
            .map_err(err)?;
        // la copia nueva se tiene que poder abrir con la contraseña nueva antes de tocar el original
        drop(Db::open_with_key(&tmp, new_key).map_err(|e| { let _ = std::fs::remove_file(&tmp); e })?);
        let old = std::mem::replace(&mut self.conn, Connection::open_in_memory().map_err(err)?);
        drop(old);
        let bak = self.path.with_extension("db.reemplazando");
        std::fs::rename(&self.path, &bak).map_err(err)?;
        if let Err(e) = std::fs::rename(&tmp, &self.path) {
            let _ = std::fs::rename(&bak, &self.path);
            return Err(err(e));
        }
        for ext in ["db-wal", "db-shm"] { let _ = std::fs::remove_file(self.path.with_extension(ext)); }
        let reopened = Db::open_with_key(&self.path, new_key)?;
        *self = reopened;
        let _ = std::fs::remove_file(&bak);
        Ok(())
    }

    pub fn schema_version(&self) -> Result<i64> {
        self.conn.query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(err)
    }

    /// Lleva la base a SCHEMA_VERSION, paso por paso. Antes de cambiar una base que ya tiene
    /// versión, guarda una copia al lado ("treedots.db.antes-de-v2"). Una base creada por una
    /// versión más nueva de treedots no se toca.
    fn migrate(&self) -> Result<()> {
        let v = self.schema_version()?;
        if v > SCHEMA_VERSION {
            return Err(format!(
                "esta base de datos es de una versión más nueva de treedots (estructura v{v}, esta app entiende hasta v{SCHEMA_VERSION}). Actualizá treedots para abrirla."
            ));
        }
        if v == SCHEMA_VERSION {
            return Ok(());
        }
        if v >= 1 {
            let backup = self.path.with_extension(format!("db.antes-de-v{SCHEMA_VERSION}"));
            if !backup.exists() {
                self.conn
                    .execute("VACUUM INTO ?1", params![backup.to_string_lossy()])
                    .map_err(err)?;
            }
        }
        for step in (v + 1)..=SCHEMA_VERSION {
            match step {
                // v1: estructura de treedots 1.0 (las bases sin versión también pasan por acá)
                1 => {
                    self.conn.execute_batch(SCHEMA).map_err(err)?;
                    // bases de antes de 1.0: los archivos no guardaban su nombre
                    let has_name: bool = self
                        .conn
                        .prepare("SELECT 1 FROM pragma_table_info('images') WHERE name = 'name'")
                        .and_then(|mut st| st.exists([]))
                        .map_err(err)?;
                    if !has_name {
                        self.conn
                            .execute("ALTER TABLE images ADD COLUMN name TEXT NOT NULL DEFAULT ''", [])
                            .map_err(err)?;
                    }
                }
                // v2: versiones guardadas a mano con Ctrl+S
                2 => {
                    let has_manual: bool = self
                        .conn
                        .prepare("SELECT 1 FROM pragma_table_info('node_history') WHERE name = 'manual'")
                        .and_then(|mut st| st.exists([]))
                        .map_err(err)?;
                    if !has_manual {
                        self.conn
                            .execute("ALTER TABLE node_history ADD COLUMN manual INTEGER NOT NULL DEFAULT 0", [])
                            .map_err(err)?;
                    }
                }
                // v3: anotaciones de PDF (resaltados y recortes unidos a un ítem)
                3 => {
                    self.conn.execute_batch(PDF_SCHEMA).map_err(err)?;
                }
                // v4: anotador de cada documento (texto libre)
                4 => {
                    self.conn.execute_batch(SCRATCH_SCHEMA).map_err(err)?;
                }
                // v5: espejos de ítems
                5 => {
                    let has_mirror: bool = self
                        .conn
                        .prepare("SELECT 1 FROM pragma_table_info('nodes') WHERE name = 'mirror'")
                        .and_then(|mut st| st.exists([]))
                        .map_err(err)?;
                    if !has_mirror {
                        self.conn
                            .execute("ALTER TABLE nodes ADD COLUMN mirror TEXT NOT NULL DEFAULT ''", [])
                            .map_err(err)?;
                    }
                    self.conn
                        .execute_batch("CREATE INDEX IF NOT EXISTS nodes_mirror ON nodes(mirror) WHERE mirror <> ''")
                        .map_err(err)?;
                }
                // v6: datos extra de ítems y documentos (grupo, bloqueo, spoiler, cifrado)
                6 => {
                    for table in ["nodes", "docs"] {
                        let has: bool = self
                            .conn
                            .prepare(&format!("SELECT 1 FROM pragma_table_info('{table}') WHERE name = 'extra'"))
                            .and_then(|mut st| st.exists([]))
                            .map_err(err)?;
                        if !has {
                            self.conn
                                .execute(&format!("ALTER TABLE {table} ADD COLUMN extra TEXT NOT NULL DEFAULT ''"), [])
                                .map_err(err)?;
                        }
                    }
                }
                _ => unreachable!("falta el paso de migración a v{step}"),
            }
            self.conn
                .execute_batch(&format!("PRAGMA user_version = {step}"))
                .map_err(err)?;
        }
        Ok(())
    }

    /// Borra las imágenes cuyo id no aparece en el texto ni en la nota de ningún ítem
    /// y que tampoco son el PDF de alguna anotación.
    pub fn purge_unused_images(&self) -> Result<usize> {
        let n = self
            .conn
            .execute(
                "DELETE FROM images WHERE NOT EXISTS (
                    SELECT 1 FROM nodes
                    WHERE instr(nodes.content, images.id) > 0 OR instr(nodes.note, images.id) > 0
                ) AND NOT EXISTS (SELECT 1 FROM pdf_annotations WHERE pdf_annotations.file_id = images.id)",
                [],
            )
            .map_err(err)?;
        if n > 0 {
            // devolver el espacio al disco
            let _ = self.conn.execute_batch("VACUUM");
        }
        Ok(n)
    }

    // ---------- Anotaciones de PDF ----------

    pub fn purge_orphan_annotations(&self) -> Result<usize> {
        self.conn
            .execute("DELETE FROM pdf_annotations WHERE node_id NOT IN (SELECT id FROM nodes)", [])
            .map_err(err)
    }

    pub fn pdf_annotations(&self, file_id: &str) -> Result<Vec<PdfAnnotation>> {
        let mut st = self
            .conn
            .prepare("SELECT id, file_id, page, kind, rects, text, color, node_id, doc_id, created FROM pdf_annotations WHERE file_id=?1 ORDER BY page, created")
            .map_err(err)?;
        let rows = st
            .query_map([file_id], |r| {
                Ok(PdfAnnotation {
                    id: r.get(0)?,
                    file_id: r.get(1)?,
                    page: r.get(2)?,
                    kind: r.get(3)?,
                    rects: r.get(4)?,
                    text: r.get(5)?,
                    color: r.get(6)?,
                    node_id: r.get(7)?,
                    doc_id: r.get(8)?,
                    created: r.get(9)?,
                })
            })
            .map_err(err)?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(err)?;
        Ok(rows)
    }

    pub fn save_pdf_annotation(&self, a: &PdfAnnotation) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO pdf_annotations (id, file_id, page, kind, rects, text, color, node_id, doc_id, created)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![a.id, a.file_id, a.page, a.kind, a.rects, a.text, a.color, a.node_id, a.doc_id, if a.created > 0 { a.created } else { now_ms() }],
            )
            .map_err(err)?;
        Ok(())
    }

    /// Anotador del documento ("" si no tiene).
    pub fn scratch(&self, doc_id: &str) -> Result<String> {
        self.conn
            .query_row("SELECT text FROM doc_scratch WHERE doc_id=?1", [doc_id], |r| r.get(0))
            .optional()
            .map_err(err)
            .map(|t: Option<String>| t.unwrap_or_default())
    }

    /// Guarda el anotador; vacío lo borra.
    pub fn save_scratch(&self, doc_id: &str, text: &str) -> Result<()> {
        if text.trim().is_empty() {
            self.conn.execute("DELETE FROM doc_scratch WHERE doc_id=?1", [doc_id]).map_err(err)?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO doc_scratch (doc_id, text, modified) VALUES (?1, ?2, ?3)
                     ON CONFLICT(doc_id) DO UPDATE SET text=?2, modified=?3",
                    params![doc_id, text, now_ms()],
                )
                .map_err(err)?;
        }
        Ok(())
    }

    fn all_scratch(&self) -> Result<Vec<(String, String)>> {
        let mut st = self.conn.prepare("SELECT doc_id, text FROM doc_scratch").map_err(err)?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>().map_err(err)
    }

    fn all_pdf_annotations(&self) -> Result<Vec<PdfAnnotation>> {
        let mut st = self
            .conn
            .prepare("SELECT DISTINCT file_id FROM pdf_annotations")
            .map_err(err)?;
        let files: Vec<String> = st.query_map([], |r| r.get(0)).map_err(err)?.collect::<std::result::Result<_, _>>().map_err(err)?;
        let mut out = Vec::new();
        for f in files {
            out.extend(self.pdf_annotations(&f)?);
        }
        Ok(out)
    }

    pub fn delete_pdf_annotation(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM pdf_annotations WHERE id=?1", [id]).map_err(err)?;
        Ok(())
    }

    // ---------- Documentos ----------

    pub fn list_docs(&self) -> Result<Vec<Doc>> {
        let mut st = self
            .conn
            .prepare("SELECT id,parent_id,kind,title,position,collapsed,created,modified,extra FROM docs ORDER BY position")
            .map_err(err)?;
        let rows = st
            .query_map([], |r| {
                Ok(Doc {
                    id: r.get(0)?,
                    parent_id: r.get(1)?,
                    kind: r.get(2)?,
                    title: r.get(3)?,
                    position: r.get(4)?,
                    collapsed: r.get::<_, i64>(5)? != 0,
                    created: r.get(6)?,
                    modified: r.get(7)?,
                    extra: r.get(8)?,
                })
            })
            .map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>().map_err(err)
    }

    pub fn upsert_doc(&self, d: &Doc) -> Result<()> {
        self.conn
            .execute(
                "INSERT INTO docs (id,parent_id,kind,title,position,collapsed,created,modified,extra)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
                 ON CONFLICT(id) DO UPDATE SET parent_id=?2,kind=?3,title=?4,position=?5,collapsed=?6,modified=?8,extra=?9",
                params![d.id, d.parent_id, d.kind, d.title, d.position, d.collapsed as i64, d.created, d.modified, d.extra],
            )
            .map_err(err)?;
        Ok(())
    }

    /// Borra un documento o carpeta (con todo su contenido).
    pub fn delete_doc(&mut self, id: &str) -> Result<()> {
        let docs = self.list_docs()?;
        let mut to_delete = vec![id.to_string()];
        let mut i = 0;
        while i < to_delete.len() {
            let cur = to_delete[i].clone();
            for d in &docs {
                if d.parent_id.as_deref() == Some(cur.as_str()) {
                    to_delete.push(d.id.clone());
                }
            }
            i += 1;
        }
        let tx = self.conn.transaction().map_err(err)?;
        for d in &to_delete {
            tx.execute("DELETE FROM nodes WHERE doc_id=?1", [d]).map_err(err)?;
            tx.execute("DELETE FROM docs WHERE id=?1", [d]).map_err(err)?;
            tx.execute("DELETE FROM doc_scratch WHERE doc_id=?1", [d]).map_err(err)?;
        }
        tx.commit().map_err(err)
    }

    // ---------- Ítems ----------

    fn row_to_node(r: &rusqlite::Row) -> rusqlite::Result<Node> {
        Ok(Node {
            id: r.get(0)?,
            doc_id: r.get(1)?,
            parent_id: r.get(2)?,
            position: r.get(3)?,
            content: r.get(4)?,
            note: r.get(5)?,
            checked: r.get::<_, i64>(6)? != 0,
            checkbox: r.get::<_, i64>(7)? != 0,
            color: r.get(8)?,
            heading: r.get(9)?,
            collapsed: r.get::<_, i64>(10)? != 0,
            numbered: r.get::<_, i64>(11)? != 0,
            created: r.get(12)?,
            modified: r.get(13)?,
            mirror: r.get(14)?,
            extra: r.get(15)?,
        })
    }

    const NODE_COLS: &'static str =
        "id,doc_id,parent_id,position,content,note,checked,checkbox,color,heading,collapsed,numbered,created,modified,mirror,extra";

    pub fn load_doc(&self, doc_id: &str) -> Result<Vec<Node>> {
        let sql = format!("SELECT {} FROM nodes WHERE doc_id=?1 ORDER BY position", Self::NODE_COLS);
        let mut st = self.conn.prepare(&sql).map_err(err)?;
        let rows = st.query_map([doc_id], Self::row_to_node).map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>().map_err(err)
    }

    pub fn all_nodes(&self) -> Result<Vec<Node>> {
        let sql = format!("SELECT {} FROM nodes ORDER BY doc_id, position", Self::NODE_COLS);
        let mut st = self.conn.prepare(&sql).map_err(err)?;
        let rows = st.query_map([], Self::row_to_node).map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>().map_err(err)
    }

    fn upsert_node_with(conn: &Connection, n: &Node) -> Result<()> {
        conn.execute(
            "INSERT INTO nodes (id,doc_id,parent_id,position,content,note,checked,checkbox,color,heading,collapsed,numbered,created,modified,mirror,extra)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
             ON CONFLICT(id) DO UPDATE SET doc_id=?2,parent_id=?3,position=?4,content=?5,note=?6,checked=?7,
               checkbox=?8,color=?9,heading=?10,collapsed=?11,numbered=?12,modified=?14,mirror=?15,extra=?16",
            params![
                n.id, n.doc_id, n.parent_id, n.position, n.content, n.note, n.checked as i64,
                n.checkbox as i64, n.color, n.heading, n.collapsed as i64, n.numbered as i64,
                n.created, n.modified, n.mirror, n.extra
            ],
        )
        .map_err(err)?;
        Ok(())
    }

    /// Lleva lo compartido de un espejo a los otros lugares (también los de documentos que no están abiertos).
    fn sync_mirror_with(conn: &Connection, n: &Node) -> Result<()> {
        if n.mirror.is_empty() {
            return Ok(());
        }
        conn.execute(
            "UPDATE nodes SET content=?1,note=?2,checked=?3,checkbox=?4,color=?5,heading=?6,modified=?7
             WHERE mirror=?8 AND id<>?9 AND (content<>?1 OR note<>?2 OR checked<>?3 OR checkbox<>?4 OR color<>?5 OR heading<>?6)",
            params![n.content, n.note, n.checked as i64, n.checkbox as i64, n.color, n.heading, n.modified, n.mirror, n.id],
        )
        .map_err(err)?;
        Ok(())
    }

    /// Lugares de un espejo: (id del ítem, id del documento).
    pub fn mirror_places(&self, group: &str) -> Result<Vec<(String, String)>> {
        let mut st = self
            .conn
            .prepare("SELECT id, doc_id FROM nodes WHERE mirror=?1 ORDER BY created")
            .map_err(err)?;
        let rows = st.query_map([group], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>().map_err(err)
    }

    /// Un espejo que quedó en un solo lugar vuelve a ser un ítem común.
    pub fn purge_lonely_mirrors(&self) -> Result<usize> {
        self.conn
            .execute(
                "UPDATE nodes SET mirror='' WHERE mirror<>'' AND mirror IN
                   (SELECT mirror FROM nodes WHERE mirror<>'' GROUP BY mirror HAVING count(*) = 1)",
                [],
            )
            .map_err(err)
    }

    /// Guarda en una sola transacción los ítems cambiados y borrados.
    pub fn save_nodes(&mut self, doc_id: &str, upserts: &[Node], deletes: &[String]) -> Result<()> {
        let tx = self.conn.transaction().map_err(err)?;
        for n in upserts {
            Self::upsert_node_with(&tx, n)?;
            // ítem protegido con contraseña: sus versiones anteriores (en claro) se borran
            if n.extra.contains("\"sec\"") {
                tx.execute("DELETE FROM node_history WHERE node_id=?1", [&n.id]).map_err(err)?;
            }
        }
        for n in upserts {
            Self::sync_mirror_with(&tx, n)?;
        }
        for id in deletes {
            tx.execute("DELETE FROM nodes WHERE id=?1", [id]).map_err(err)?;
            tx.execute("DELETE FROM node_history WHERE node_id=?1", [id]).map_err(err)?;
        }
        tx.execute("UPDATE docs SET modified=?1 WHERE id=?2", params![now_ms(), doc_id])
            .map_err(err)?;
        tx.commit().map_err(err)
    }

    /// Guarda una versión de un ítem: la anterior al terminar de editarlo, o la actual con Ctrl+S (`manual`).
    /// No repite la última versión guardada (si se repite a mano, la marca como manual) y conserva las 50 más nuevas.
    pub fn add_version(&self, node_id: &str, doc_id: &str, content: &str, note: &str, manual: bool) -> Result<bool> {
        if content.is_empty() && note.is_empty() {
            return Ok(false);
        }
        let last: Option<(i64, String, String)> = self
            .conn
            .query_row(
                "SELECT id, content, note FROM node_history WHERE node_id=?1 ORDER BY ts DESC, id DESC LIMIT 1",
                [node_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(err)?;
        if let Some((id, c, n)) = &last {
            if c == content && n == note {
                if manual {
                    self.conn
                        .execute("UPDATE node_history SET manual=1, ts=?2 WHERE id=?1", params![id, now_ms()])
                        .map_err(err)?;
                    return Ok(true);
                }
                return Ok(false);
            }
        }
        self.conn
            .execute(
                "INSERT INTO node_history (node_id, doc_id, content, note, ts, manual) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![node_id, doc_id, content, note, now_ms(), manual],
            )
            .map_err(err)?;
        self.conn
            .execute(
                "DELETE FROM node_history WHERE node_id=?1 AND id NOT IN (SELECT id FROM node_history WHERE node_id=?1 ORDER BY ts DESC, id DESC LIMIT 50)",
                [node_id],
            )
            .map_err(err)?;
        Ok(true)
    }

    /// Versiones de un ítem, de la más nueva a la más vieja: (fecha, texto, nota, guardada a mano).
    pub fn node_history(&self, node_id: &str) -> Result<Vec<(i64, String, String, bool)>> {
        let mut st = self
            .conn
            .prepare("SELECT ts, content, note, manual FROM node_history WHERE node_id=?1 ORDER BY ts DESC, id DESC")
            .map_err(err)?;
        let rows = st
            .query_map([node_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .map_err(err)?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(err)?;
        Ok(rows)
    }

    /// Copia de seguridad automática: guarda una copia de la base en `dir` y deja solo las últimas `keep`.
    pub fn auto_backup(&self, dir: &Path, keep: usize) -> Result<PathBuf> {
        std::fs::create_dir_all(dir).map_err(err)?;
        let name = format!("treedots-{}.db", chrono::Local::now().format("%Y-%m-%d_%H%M%S"));
        let dest = dir.join(name);
        self.copy_to(&dest)?;
        let mut olds: Vec<PathBuf> = std::fs::read_dir(dir)
            .map_err(err)?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                let n = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                n.starts_with("treedots-") && n.ends_with(".db")
            })
            .collect();
        olds.sort();
        let keep = keep.max(1);
        if olds.len() > keep {
            for p in &olds[..olds.len() - keep] {
                let _ = std::fs::remove_file(p);
            }
        }
        Ok(dest)
    }

    /// Borra todo el contenido (documentos, ítems, archivos, anotaciones, anotadores, historial y
    /// configuración). Antes guarda una copia completa en `dir` ("antes-de-borrar-…"), que no se
    /// rota con las copias automáticas. Devuelve la ruta de esa copia.
    pub fn reset_all(&mut self, dir: &Path) -> Result<PathBuf> {
        std::fs::create_dir_all(dir).map_err(err)?;
        let dest = dir.join(format!("antes-de-borrar-{}.db", chrono::Local::now().format("%Y-%m-%d_%H%M%S")));
        self.copy_to(&dest)?;
        let tx = self.conn.transaction().map_err(err)?;
        tx.execute_batch(
            "DELETE FROM nodes; DELETE FROM docs; DELETE FROM images; DELETE FROM pdf_annotations;
             DELETE FROM doc_scratch; DELETE FROM node_history; DELETE FROM settings;",
        )
        .map_err(err)?;
        tx.commit().map_err(err)?;
        let _ = self.conn.execute_batch("VACUUM");
        Ok(dest)
    }

    // ---------- Búsqueda ----------

    /// Busca ítems que tengan todas las palabras. Con `all`, una búsqueda sin palabras devuelve
    /// todos los ítems (para filtrar después por estado, color o fecha).
    pub fn search_with(&self, query: &str, limit: i64, all: bool) -> Result<Vec<SearchHit>> {
        let terms: Vec<String> = query
            .split_whitespace()
            .map(|t| format!("%{}%", t.to_lowercase().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")))
            .collect();
        if terms.is_empty() && !all {
            return Ok(vec![]);
        }
        let mut sql = String::from(
            "SELECT n.doc_id, d.title, n.id, n.content, n.note, n.checkbox, n.checked, n.color, n.modified, n.mirror, n.extra FROM nodes n JOIN docs d ON d.id = n.doc_id WHERE 1=1",
        );
        for i in 0..terms.len() {
            sql.push_str(&format!(
                " AND (td_lower(n.content) LIKE ?{0} ESCAPE '\\' OR td_lower(n.note) LIKE ?{0} ESCAPE '\\')",
                i + 1
            ));
        }
        sql.push_str(&format!(" ORDER BY d.position, n.position LIMIT {}", limit.max(1)));
        let mut st = self.conn.prepare(&sql).map_err(err)?;
        let rows = st
            .query_map(rusqlite::params_from_iter(terms.iter()), |r| {
                Ok(SearchHit {
                    doc_id: r.get(0)?,
                    doc_title: r.get(1)?,
                    node_id: r.get(2)?,
                    content: r.get(3)?,
                    note: r.get(4)?,
                    checkbox: r.get::<_, i64>(5)? != 0,
                    checked: r.get::<_, i64>(6)? != 0,
                    color: r.get(7)?,
                    modified: r.get(8)?,
                    mirror: r.get(9)?,
                    extra: r.get(10)?,
                })
            })
            .map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>().map_err(err)
    }

    // ---------- Archivos (imágenes, audio, video, adjuntos) ----------

    pub fn save_image(&self, id: &str, mime: &str, data: &[u8]) -> Result<()> {
        self.save_file(id, mime, "", data)
    }

    pub fn save_file(&self, id: &str, mime: &str, name: &str, data: &[u8]) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO images (id,mime,name,data,created) VALUES (?1,?2,?3,?4,?5)",
                params![id, mime, name, data, now_ms()],
            )
            .map_err(err)?;
        Ok(())
    }

    pub fn get_image(&self, id: &str) -> Result<Option<(String, Vec<u8>)>> {
        self.conn
            .query_row("SELECT mime, data FROM images WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(err)
    }

    /// (rowid, mime, nombre, tamaño) sin leer el contenido.
    pub fn file_info(&self, id: &str) -> Result<Option<(i64, String, String, u64)>> {
        self.conn
            .query_row(
                "SELECT rowid, mime, name, length(data) FROM images WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get::<_, i64>(3)? as u64)),
            )
            .optional()
            .map_err(err)
    }

    /// Lee un tramo del archivo sin cargarlo entero (para videos y audios largos).
    pub fn read_file_range(&self, rowid: i64, start: u64, len: usize) -> Result<Vec<u8>> {
        let blob = self
            .conn
            .blob_open(rusqlite::DatabaseName::Main, "images", "data", rowid, true)
            .map_err(err)?;
        let mut buf = vec![0u8; len];
        let n = blob.read_at(&mut buf, start as usize).map_err(err)?;
        buf.truncate(n);
        Ok(buf)
    }

    pub fn all_images(&self) -> Result<Vec<(String, String, String, Vec<u8>)>> {
        let mut st = self.conn.prepare("SELECT id, mime, name, data FROM images").map_err(err)?;
        let rows = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>().map_err(err)
    }

    // ---------- Configuración ----------

    pub fn settings(&self) -> Result<Vec<(String, String)>> {
        let mut st = self.conn.prepare("SELECT key, value FROM settings").map_err(err)?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>().map_err(err)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.conn
            .execute(
                "INSERT INTO settings (key,value) VALUES (?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2",
                params![key, value],
            )
            .map_err(err)?;
        Ok(())
    }

    // ---------- Copias de seguridad ----------

    /// Copia consistente del archivo de base de datos (sirve para llevarla a otra PC).
    pub fn copy_to(&self, dest: &Path) -> Result<()> {
        if dest.exists() {
            std::fs::remove_file(dest).map_err(err)?;
        }
        self.conn
            .execute("VACUUM INTO ?1", [dest.to_string_lossy().to_string()])
            .map_err(err)?;
        Ok(())
    }

    pub fn backup(&self) -> Result<Backup> {
        use base64::Engine;
        let images = self
            .all_images()?
            .into_iter()
            .map(|(id, mime, name, data)| ImageData {
                id,
                mime,
                name,
                data: base64::engine::general_purpose::STANDARD.encode(data),
            })
            .collect();
        Ok(Backup {
            app: "treedots".into(),
            version: 1,
            exported_at: now_ms(),
            docs: self.list_docs()?,
            nodes: self.all_nodes()?,
            images,
            settings: self.settings()?,
            annotations: self.all_pdf_annotations()?,
            scratch: self.all_scratch()?,
        })
    }

    /// Reemplaza todo el contenido por el de una copia de seguridad.
    pub fn restore(&mut self, b: &Backup) -> Result<()> {
        use base64::Engine;
        let tx = self.conn.transaction().map_err(err)?;
        tx.execute_batch("DELETE FROM nodes; DELETE FROM docs; DELETE FROM images; DELETE FROM pdf_annotations; DELETE FROM doc_scratch;")
            .map_err(err)?;
        for d in &b.docs {
            tx.execute(
                "INSERT INTO docs (id,parent_id,kind,title,position,collapsed,created,modified,extra) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                params![d.id, d.parent_id, d.kind, d.title, d.position, d.collapsed as i64, d.created, d.modified, d.extra],
            )
            .map_err(err)?;
        }
        for n in &b.nodes {
            Self::upsert_node_with(&tx, n)?;
        }
        for im in &b.images {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(&im.data)
                .map_err(err)?;
            tx.execute(
                "INSERT OR REPLACE INTO images (id,mime,name,data,created) VALUES (?1,?2,?3,?4,?5)",
                params![im.id, im.mime, im.name, bytes, now_ms()],
            )
            .map_err(err)?;
        }
        for a in &b.annotations {
            tx.execute(
                "INSERT OR REPLACE INTO pdf_annotations (id, file_id, page, kind, rects, text, color, node_id, doc_id, created)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                params![a.id, a.file_id, a.page, a.kind, a.rects, a.text, a.color, a.node_id, a.doc_id, a.created],
            )
            .map_err(err)?;
        }
        for (doc, text) in &b.scratch {
            tx.execute("INSERT OR REPLACE INTO doc_scratch (doc_id, text, modified) VALUES (?1,?2,?3)", params![doc, text, now_ms()])
                .map_err(err)?;
        }
        for (k, v) in &b.settings {
            tx.execute(
                "INSERT INTO settings (key,value) VALUES (?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2",
                params![k, v],
            )
            .map_err(err)?;
        }
        tx.commit().map_err(err)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn purges_only_unused_images() {
        let dir = std::env::temp_dir().join(format!("td-gc-{}", now_ms()));
        let path = dir.join("t.db");
        let db = Db::open(&path).unwrap();
        db.save_image("keepimg123", "image/png", &[1, 2, 3]).unwrap();
        db.save_image("dropimg456", "image/png", &[4, 5, 6]).unwrap();
        db.conn
            .execute(
                "INSERT INTO nodes (id,doc_id,parent_id,content,note) VALUES ('n1','welcome','welcome','foto ![x](tdimg:keepimg123)','')",
                [],
            )
            .unwrap();
        assert_eq!(db.purge_unused_images().unwrap(), 1);
        assert!(db.get_image("keepimg123").unwrap().is_some());
        assert!(db.get_image("dropimg456").unwrap().is_none());
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn keeps_previous_versions() {
        let dir = std::env::temp_dir().join(format!("td-hist-{}", now_ms()));
        let mut db = Db::open(&dir.join("t.db")).unwrap();
        let n: Node = serde_json::from_value(serde_json::json!({
            "id": "h1", "doc_id": "welcome", "parent_id": "welcome", "position": 1.0, "content": "tres"
        }))
        .unwrap();
        db.save_nodes("welcome", &[n], &[]).unwrap();
        assert!(!db.add_version("h1", "welcome", "", "", false).unwrap(), "no guarda versiones vacías");
        assert!(db.add_version("h1", "welcome", "uno", "", false).unwrap());
        assert!(!db.add_version("h1", "welcome", "uno", "", false).unwrap(), "no repite la última");
        assert!(db.add_version("h1", "welcome", "dos", "nota", false).unwrap());
        let h = db.node_history("h1").unwrap();
        assert_eq!(h.iter().map(|v| v.1.as_str()).collect::<Vec<_>>(), ["dos", "uno"]);
        assert!(db.add_version("h1", "welcome", "dos", "nota", true).unwrap(), "Ctrl+S marca la última como manual");
        let h = db.node_history("h1").unwrap();
        assert_eq!(h.len(), 2);
        assert!(h[0].3 && !h[1].3);
        for i in 0..60 {
            db.add_version("h1", "welcome", &format!("v{i}"), "", false).unwrap();
        }
        assert_eq!(db.node_history("h1").unwrap().len(), 50);
        db.save_nodes("welcome", &[], &["h1".to_string()]).unwrap();
        assert!(db.node_history("h1").unwrap().is_empty());
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn extra_roundtrip_and_sealed_history() {
        let dir = std::env::temp_dir().join(format!("td-extra-{}", now_ms()));
        let mut db = Db::open(&dir.join("t.db")).unwrap();
        db.upsert_doc(&Doc { id: "x1".into(), parent_id: None, kind: "doc".into(), title: "X".into(), position: 1.0, collapsed: false, created: 0, modified: 0, extra: "{\"lock\":1}".into() }).unwrap();
        assert_eq!(db.list_docs().unwrap().iter().find(|d| d.id == "x1").unwrap().extra, "{\"lock\":1}");
        let mut n: Node = serde_json::from_value(serde_json::json!({
            "id": "e1", "doc_id": "x1", "parent_id": "x1", "position": 1.0, "content": "secreto", "extra": "{\"g\":\"a\",\"gn\":\"Casa\"}"
        }))
        .unwrap();
        db.save_nodes("x1", &[n.clone()], &[]).unwrap();
        assert!(db.add_version("e1", "x1", "texto viejo", "", false).unwrap());
        let hit = db.search_with("secreto", 10, false).unwrap();
        assert_eq!(hit[0].extra, n.extra, "la búsqueda trae extra (grupos, bloqueo)");
        // al protegerlo con contraseña se borran las versiones en claro
        n.content = String::new();
        n.extra = "{\"sec\":{\"v\":1}}".into();
        db.save_nodes("x1", &[n], &[]).unwrap();
        assert!(db.node_history("e1").unwrap().is_empty());
        assert_eq!(db.load_doc("x1").unwrap()[0].extra, "{\"sec\":{\"v\":1}}");
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn search_ignores_case_with_accents() {
        let dir = std::env::temp_dir().join(format!("td-busca-{}", now_ms()));
        let mut db = Db::open(&dir.join("t.db")).unwrap();
        db.upsert_doc(&Doc { id: "b1".into(), parent_id: None, kind: "doc".into(), title: "B".into(), position: 1.0, collapsed: false, created: 0, modified: 0, extra: String::new() }).unwrap();
        let n: Node = serde_json::from_value(serde_json::json!({
            "id": "s1", "doc_id": "b1", "parent_id": "b1", "position": 1.0, "content": "habló @Ángel con ÚRSULA"
        }))
        .unwrap();
        db.save_nodes("b1", &[n], &[]).unwrap();
        assert_eq!(db.search_with("@ángel", 10, false).unwrap().len(), 1);
        assert_eq!(db.search_with("úrsula @ÁNGEL", 10, false).unwrap().len(), 1);
        assert_eq!(db.search_with("ángela", 10, false).unwrap().len(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reset_all_keeps_a_copy() {
        let dir = std::env::temp_dir().join(format!("td-reset-{}", now_ms()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut db = Db::open(&dir.join("t.db")).unwrap();
        let docs_before = db.list_docs().unwrap().len();
        db.upsert_doc(&Doc { id: "r1".into(), parent_id: None, kind: "doc".into(), title: "Borrar".into(), position: 1.0, collapsed: false, created: 0, modified: 0, extra: String::new() }).unwrap();
        db.set_setting("x", "1").unwrap();
        let copy = db.reset_all(&dir.join("copias")).unwrap();
        assert!(copy.exists());
        assert!(db.list_docs().unwrap().is_empty());
        assert!(db.settings().unwrap().is_empty());
        let old = Db::open(&copy).unwrap();
        assert_eq!(old.list_docs().unwrap().len(), docs_before + 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn optional_encryption() {
        let dir = std::env::temp_dir().join(format!("td-cifra-{}", now_ms()));
        let p = dir.join("t.db");
        let mut db = Db::open(&p).unwrap();
        db.save_scratch("d1", "secreto").unwrap();
        assert!(!db.is_encrypted());
        db.set_password(Some("cla've")).unwrap();
        assert!(db.is_encrypted());
        assert_eq!(db.scratch("d1").unwrap(), "secreto");
        drop(db);
        assert!(Db::needs_password(&p));
        assert_eq!(Db::open(&p).err().unwrap(), LOCKED);
        assert_eq!(Db::open_with_key(&p, Some("otra")).err().unwrap(), LOCKED);
        let mut db = Db::open_with_key(&p, Some("cla've")).unwrap();
        assert_eq!(db.scratch("d1").unwrap(), "secreto");
        // las copias quedan cifradas también
        let copy = dir.join("copia.db");
        db.copy_to(&copy).unwrap();
        assert!(Db::needs_password(&copy));
        db.set_password(None).unwrap();
        drop(db);
        assert!(!Db::needs_password(&p));
        assert_eq!(Db::open(&p).unwrap().scratch("d1").unwrap(), "secreto");
    }

    #[test]
    fn scratch_travels_with_doc_and_backup() {
        let dir = std::env::temp_dir().join(format!("td-scratch-{}", now_ms()));
        let mut db = Db::open(&dir.join("t.db")).unwrap();
        db.upsert_doc(&Doc { id: "d1".into(), parent_id: None, kind: "doc".into(), title: "A".into(), position: 1.0, collapsed: false, created: 0, modified: 0, extra: String::new() }).unwrap();
        assert_eq!(db.scratch("d1").unwrap(), "");
        db.save_scratch("d1", "idea suelta").unwrap();
        assert_eq!(db.scratch("d1").unwrap(), "idea suelta");
        let b = db.backup().unwrap();
        assert_eq!(b.scratch, vec![("d1".to_string(), "idea suelta".to_string())]);
        db.save_scratch("d1", "  ").unwrap();
        assert_eq!(db.scratch("d1").unwrap(), "");
        db.restore(&b).unwrap();
        assert_eq!(db.scratch("d1").unwrap(), "idea suelta");
        db.delete_doc("d1").unwrap();
        assert_eq!(db.scratch("d1").unwrap(), "");
    }

    #[test]
    fn mirrors_share_text_across_documents() {
        let dir = std::env::temp_dir().join(format!("td-mirror-{}", now_ms()));
        let path = dir.join("t.db");
        let mut db = Db::open(&path).unwrap();
        let node = |id: &str, doc: &str, content: &str, mirror: &str| -> Node {
            serde_json::from_value(serde_json::json!({
                "id": id, "doc_id": doc, "parent_id": doc, "position": 1.0, "content": content, "mirror": mirror
            }))
            .unwrap()
        };
        db.save_nodes("a", &[node("x", "a", "cita", "g1"), node("solo", "a", "suelto", "g2")], &[]).unwrap();
        db.save_nodes("b", &[node("y", "b", "cita", "g1")], &[]).unwrap();
        // editar en un documento cambia el otro (aunque no esté abierto)
        let mut x = node("x", "a", "cita corregida", "g1");
        x.checked = true;
        db.save_nodes("a", &[x], &[]).unwrap();
        let y = db.load_doc("b").unwrap().into_iter().find(|n| n.id == "y").unwrap();
        assert_eq!(y.content, "cita corregida");
        assert!(y.checked);
        assert_eq!(db.mirror_places("g1").unwrap().len(), 2);
        // al abrir, un espejo que quedó solo vuelve a ser un ítem común
        db.save_nodes("b", &[], &["y".into()]).unwrap();
        drop(db);
        let db = Db::open(&path).unwrap();
        let all = db.all_nodes().unwrap();
        assert!(all.iter().all(|n| n.mirror.is_empty()));
    }

    #[test]
    fn pdf_annotations_follow_their_item() {
        let dir = std::env::temp_dir().join(format!("td-pdf-{}", now_ms()));
        let mut db = Db::open(&dir.join("t.db")).unwrap();
        let n: Node = serde_json::from_value(serde_json::json!({
            "id": "nota1", "doc_id": "d", "parent_id": "d", "position": 1.0, "content": "cita"
        }))
        .unwrap();
        db.save_nodes("d", &[n], &[]).unwrap();
        db.save_image("pdf123", "application/pdf", b"%PDF-1.4").unwrap();
        let a = PdfAnnotation {
            id: "a1".into(), file_id: "pdf123".into(), page: 2, kind: "text".into(), rects: "[[0.1,0.2,0.3,0.02]]".into(),
            text: "cita".into(), color: "yellow".into(), node_id: "nota1".into(), doc_id: "d".into(), created: 0,
        };
        db.save_pdf_annotation(&a).unwrap();
        let mut orphan = a.clone();
        orphan.id = "a2".into();
        orphan.node_id = "borrado".into();
        db.save_pdf_annotation(&orphan).unwrap();
        assert_eq!(db.pdf_annotations("pdf123").unwrap().len(), 2);
        // el PDF no se purga aunque ningún ítem lo nombre: lo usa una anotación
        assert_eq!(db.purge_unused_images().unwrap(), 0);
        assert_eq!(db.purge_orphan_annotations().unwrap(), 1);
        let left = db.pdf_annotations("pdf123").unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].page, 2);
        db.delete_pdf_annotation("a1").unwrap();
        assert_eq!(db.purge_unused_images().unwrap(), 1);
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn auto_backup_keeps_only_last_copies() {
        let dir = std::env::temp_dir().join(format!("td-bk-{}", now_ms()));
        let db = Db::open(&dir.join("t.db")).unwrap();
        let out = dir.join("copias");
        std::fs::create_dir_all(&out).unwrap();
        for i in 0..4 {
            std::fs::write(out.join(format!("treedots-2020-01-0{}_000000.db", i + 1)), b"x").unwrap();
        }
        let p = db.auto_backup(&out, 3).unwrap();
        assert!(p.exists());
        let n = std::fs::read_dir(&out).unwrap().count();
        assert_eq!(n, 3);
        assert!(!out.join("treedots-2020-01-01_000000.db").exists());
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn reads_file_ranges() {
        let dir = std::env::temp_dir().join(format!("td-rng-{}", now_ms()));
        let db = Db::open(&dir.join("t.db")).unwrap();
        let data: Vec<u8> = (0..=255u8).cycle().take(10_000).collect();
        db.save_file("vid1", "video/mp4", "clip.mp4", &data).unwrap();
        let (rowid, mime, name, len) = db.file_info("vid1").unwrap().unwrap();
        assert_eq!((mime.as_str(), name.as_str(), len), ("video/mp4", "clip.mp4", 10_000));
        assert_eq!(db.read_file_range(rowid, 300, 10).unwrap(), data[300..310].to_vec());
        assert_eq!(db.read_file_range(rowid, 9_995, 100).unwrap(), data[9_995..].to_vec());
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn schema_version_and_old_databases() {
        let dir = std::env::temp_dir().join(format!("td-schema-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // base nueva: queda en la versión actual
        let p = dir.join("nueva.db");
        assert_eq!(Db::open(&p).unwrap().schema_version().unwrap(), SCHEMA_VERSION);
        // base de antes de 1.0: sin versión y sin la columna name
        let old = dir.join("vieja.db");
        {
            let c = Connection::open(&old).unwrap();
            c.execute_batch("CREATE TABLE images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL);").unwrap();
            c.execute("INSERT INTO images (id, mime, data) VALUES ('a', 'image/png', x'00')", []).unwrap();
        }
        let db = Db::open(&old).unwrap();
        assert_eq!(db.schema_version().unwrap(), SCHEMA_VERSION);
        let has_name: bool = db.conn.prepare("SELECT 1 FROM pragma_table_info('images') WHERE name = 'name'").unwrap().exists([]).unwrap();
        assert!(has_name, "no se agregó la columna name");
        drop(db);
        // base v1: sin la columna manual; se migra y se deja una copia
        Connection::open(&p).unwrap().execute_batch("ALTER TABLE node_history DROP COLUMN manual; PRAGMA user_version = 1;").unwrap();
        let db = Db::open(&p).unwrap();
        assert_eq!(db.schema_version().unwrap(), SCHEMA_VERSION);
        assert!(db.conn.prepare("SELECT 1 FROM pragma_table_info('node_history') WHERE name = 'manual'").unwrap().exists([]).unwrap());
        assert!(p.with_extension(format!("db.antes-de-v{SCHEMA_VERSION}")).exists(), "falta la copia previa a migrar");
        drop(db);
        // base de una versión futura: no se abre
        let future = dir.join("futura.db");
        Connection::open(&future).unwrap().execute_batch(&format!("PRAGMA user_version = {}", SCHEMA_VERSION + 1)).unwrap();
        let e = Db::open(&future).err().unwrap();
        assert!(e.contains("más nueva"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}