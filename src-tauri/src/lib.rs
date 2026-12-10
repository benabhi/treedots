//! treedots: outliner local inspirado en Dynalist.
//! El backend en Rust guarda todo en un único archivo SQLite y expone comandos a la interfaz.

mod db;
mod export;
mod log;
mod model;
mod openlock;

use db::{now_ms, Db};
use model::*;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

pub struct AppState {
    db: Mutex<Db>,
    data_dir: PathBuf,
    /// Otra PC que tenía la base abierta cuando la abrimos (para avisar).
    elsewhere: Mutex<Option<openlock::Mark>>,
}

type CmdResult<T> = Result<T, String>;

#[derive(Serialize, Deserialize, Default)]
struct Config {
    /// Ruta personalizada de la base de datos (si el usuario eligió otra).
    db_path: Option<PathBuf>,
    /// Bases usadas hace poco (para la lista de "Bases de datos").
    #[serde(default)]
    recent: Vec<PathBuf>,
}

/// Carpeta de datos. Una versión de prueba puede usar otra ("treedots-dev") para no mezclar datos.
const DATA_FOLDER: &str = "treedots";

fn data_dir() -> PathBuf {
    // Modo portable: si existe "treedots-data" junto al ejecutable, se usa esa carpeta.
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let portable = dir.join("treedots-data");
            if portable.is_dir() {
                return portable;
            }
        }
    }
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(DATA_FOLDER)
}

fn config_path(dir: &PathBuf) -> PathBuf {
    dir.join("config.json")
}

fn load_config(dir: &PathBuf) -> Config {
    std::fs::read_to_string(config_path(dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_config(dir: &PathBuf, c: &Config) -> CmdResult<()> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    std::fs::write(config_path(dir), serde_json::to_string_pretty(c).unwrap()).map_err(|e| e.to_string())
}

fn lock<'a>(state: &'a State<'_, AppState>) -> std::sync::MutexGuard<'a, Db> {
    state.db.lock().unwrap_or_else(|p| p.into_inner())
}

// ---------------- Comandos ----------------

#[derive(Serialize)]
struct Info {
    db_path: String,
    data_dir: String,
    version: String,
}

#[tauri::command]
fn get_info(state: State<'_, AppState>, app: AppHandle) -> Info {
    Info {
        db_path: lock(&state).path.to_string_lossy().into(),
        data_dir: state.data_dir.to_string_lossy().into(),
        version: app.package_info().version.to_string(),
    }
}

#[tauri::command]
fn list_docs(state: State<'_, AppState>) -> CmdResult<Vec<Doc>> {
    lock(&state).list_docs()
}

#[tauri::command]
fn save_doc(state: State<'_, AppState>, doc: Doc) -> CmdResult<()> {
    let mut d = doc;
    d.modified = now_ms();
    if d.created == 0 {
        d.created = d.modified;
    }
    lock(&state).upsert_doc(&d)
}

#[tauri::command]
fn delete_doc(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    lock(&state).delete_doc(&id)
}

#[tauri::command]
fn load_doc(state: State<'_, AppState>, doc_id: String) -> CmdResult<Vec<Node>> {
    lock(&state).load_doc(&doc_id)
}

#[tauri::command]
fn save_nodes(state: State<'_, AppState>, doc_id: String, upserts: Vec<Node>, deletes: Vec<String>) -> CmdResult<()> {
    lock(&state).save_nodes(&doc_id, &upserts, &deletes)
}

#[tauri::command]
fn mirror_places(state: State<'_, AppState>, group: String) -> CmdResult<Vec<(String, String)>> {
    lock(&state).mirror_places(&group)
}

#[tauri::command]
fn search(state: State<'_, AppState>, query: String, all: Option<bool>) -> CmdResult<Vec<SearchHit>> {
    let all = all.unwrap_or(false);
    lock(&state).search_with(&query, if all { 20000 } else { 500 }, all)
}

/// Como `search` pero sin el tope de 500: para índices (tags, enlaces) en bases grandes.
#[tauri::command]
fn search_many(state: State<'_, AppState>, query: String) -> CmdResult<Vec<SearchHit>> {
    lock(&state).search_with(&query, 50000, false)
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> CmdResult<Vec<(String, String)>> {
    lock(&state).settings()
}

#[tauri::command]
fn set_setting(state: State<'_, AppState>, key: String, value: String) -> CmdResult<()> {
    lock(&state).set_setting(&key, &value)
}

#[tauri::command]
fn save_image(state: State<'_, AppState>, id: String, mime: String, data: String) -> CmdResult<()> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| e.to_string())?;
    lock(&state).save_image(&id, &mime, &bytes)
}

/// Guarda un archivo enviado desde la interfaz como bytes crudos (sin base64).
/// Encabezados: x-id, x-mime y x-name (nombre codificado con encodeURIComponent).
#[tauri::command]
fn save_blob(state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> CmdResult<()> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("se esperaban bytes".into());
    };
    let header = |k: &str| {
        request
            .headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .map(percent_decode)
            .unwrap_or_default()
    };
    let id = header("x-id");
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("id inválido".into());
    }
    let name = header("x-name");
    let mut mime = header("x-mime");
    if mime.is_empty() {
        mime = mime_for(&name).to_string();
    }
    lock(&state).save_file(&id, &mime, &name, data)
}

#[derive(Serialize)]
struct PickedFile {
    id: String,
    name: String,
    mime: String,
    size: u64,
}

/// Elige archivos del disco y los guarda en la base (se leen directo del disco, sin pasar por la interfaz).
#[tauri::command]
async fn pick_files(app: AppHandle, state: State<'_, AppState>, images_only: bool) -> CmdResult<Vec<PickedFile>> {
    let mut dlg = app.dialog().file();
    if images_only {
        dlg = dlg.add_filter("Imágenes", &["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"]);
    }
    let Some(paths) = dlg.blocking_pick_files() else { return Ok(vec![]) };
    let mut out = Vec::new();
    for p in paths {
        let path = p.into_path().map_err(|e| e.to_string())?;
        let data = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let mime = mime_for(&name).to_string();
        let id = new_id();
        lock(&state).save_file(&id, &mime, &name, &data)?;
        out.push(PickedFile { id, name, mime, size: data.len() as u64 });
    }
    Ok(out)
}

/// Guarda una copia de un archivo de la base donde elija el usuario.
#[tauri::command]
async fn save_file_as(app: AppHandle, state: State<'_, AppState>, id: String, name: String) -> CmdResult<Option<String>> {
    let Some((_, data)) = lock(&state).get_image(&id)? else { return Err("El archivo ya no existe".into()) };
    let picked = app.dialog().file().set_file_name(&name).blocking_save_file();
    let Some(p) = picked else { return Ok(None) };
    let path = p.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// Abre un archivo de la base con el programa predeterminado del sistema (copia temporal).
#[tauri::command]
fn open_file(app: AppHandle, state: State<'_, AppState>, id: String, name: String) -> CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let Some((_, data)) = lock(&state).get_image(&id)? else { return Err("El archivo ya no existe".into()) };
    let safe: String = name
        .chars()
        .map(|c| if "\\/:*?\"<>|".contains(c) || c.is_control() { '_' } else { c })
        .collect();
    let safe = if safe.trim().is_empty() { format!("archivo-{id}") } else { safe };
    let dir = std::env::temp_dir().join("treedots").join(&id);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(safe);
    std::fs::write(&path, data).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(path.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

fn new_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static N: AtomicU64 = AtomicU64::new(0);
    let mut x = (now_ms() as u64) ^ (N.fetch_add(1, Ordering::Relaxed).wrapping_mul(0x9E37_79B9_7F4A_7C15));
    let abc = b"abcdefghijklmnopqrstuvwxyz0123456789";
    let mut s = String::new();
    for _ in 0..14 {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        s.push(abc[(x % 36) as usize] as char);
    }
    s
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// Tipo MIME a partir de la extensión del nombre.
fn mime_for(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "flac" => "audio/flac",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "ogv" => "video/ogg",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "pdf" => "application/pdf",
        "txt" | "md" | "log" => "text/plain; charset=utf-8",
        "zip" => "application/zip",
        "rar" => "application/vnd.rar",
        "7z" => "application/x-7z-compressed",
        _ => "application/octet-stream",
    }
}

/// Exporta un documento (o un ítem con su subárbol) como texto.
#[tauri::command]
fn export_doc(state: State<'_, AppState>, doc_id: String, root_id: String, title: String, format: String) -> CmdResult<String> {
    let nodes = lock(&state).load_doc(&doc_id)?;
    Ok(match format.as_str() {
        "opml" => export::to_opml(&title, &root_id, &nodes),
        "markdown" => export::to_markdown(&title, &root_id, &nodes, true),
        _ => export::to_text(&root_id, &nodes),
    })
}

/// Guarda texto en un archivo elegido por el usuario. Devuelve la ruta o None si canceló.
#[tauri::command]
async fn save_text_file(app: AppHandle, default_name: String, content: String, ext: String) -> CmdResult<Option<String>> {
    let picked = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter(ext.to_uppercase(), &[ext.as_str()])
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into()))
}

#[derive(Serialize)]
struct Elsewhere {
    host: String,
    minutes: i64,
}

/// Si al abrir la base otra PC la tenía abierta: su nombre y hace cuántos minutos dio señales.
#[tauri::command]
fn open_elsewhere(state: State<'_, AppState>) -> Option<Elsewhere> {
    let m = state.elsewhere.lock().ok()?.clone()?;
    Some(Elsewhere { host: m.host, minutes: ((db::now_ms() - m.ts) / 60000).max(0) })
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// Baja el instalador de una versión nueva (solo de las Releases de treedots en GitHub),
/// lo abre y cierra la app para que pueda reemplazarla. Solo en Windows (curl.exe viene con el sistema).
#[tauri::command]
async fn install_update(app: AppHandle, url: String, name: String) -> CmdResult<()> {
    const PREFIX: &str = "https://github.com/benabhi/treedots/releases/download/";
    if !url.starts_with(PREFIX) || !name.to_lowercase().ends_with(".exe") || name.contains(['/', '\\', ':']) {
        return Err("Enlace de actualización no válido".into());
    }
    if !cfg!(target_os = "windows") {
        return Err("La actualización automática es solo para Windows".into());
    }
    let dest = std::env::temp_dir().join(&name);
    let mut cmd = std::process::Command::new("curl.exe");
    cmd.args(["-L", "--fail", "--silent", "--show-error", "-o"]).arg(&dest).arg(&url);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // sin ventana de consola
    }
    let out = cmd.output().map_err(|e| format!("No se pudo descargar: {e}"))?;
    if !out.status.success() {
        return Err(format!("No se pudo descargar: {}", String::from_utf8_lossy(&out.stderr).trim()));
    }
    std::process::Command::new(&dest).spawn().map_err(|e| format!("No se pudo abrir el instalador: {e}"))?;
    app.exit(0);
    Ok(())
}

/// Copia de seguridad completa en JSON (documentos, ítems, imágenes y ajustes).
#[tauri::command]
async fn export_backup(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<String>> {
    let name = format!("treedots-backup-{}.json", chrono::Local::now().format("%Y-%m-%d"));
    let picked = app
        .dialog()
        .file()
        .set_file_name(&name)
        .add_filter("JSON", &["json"])
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    let backup = lock(&state).backup()?;
    let json = serde_json::to_string(&backup).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into()))
}

/// Restaura una copia de seguridad JSON reemplazando todo el contenido actual.
#[tauri::command]
async fn import_backup(app: AppHandle, state: State<'_, AppState>) -> CmdResult<bool> {
    let picked = app.dialog().file().add_filter("JSON", &["json"]).blocking_pick_file();
    let Some(fp) = picked else { return Ok(false) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let backup: Backup = serde_json::from_str(&text).map_err(|e| format!("Archivo inválido: {e}"))?;
    if backup.app != "treedots" {
        return Err("El archivo no es una copia de seguridad de treedots".into());
    }
    lock(&state).restore(&backup)?;
    Ok(true)
}

#[derive(Serialize)]
struct ImportedFile {
    name: String,
    items: Vec<export::ImportItem>,
}

/// Lee un archivo OPML, Markdown o de texto y devuelve su árbol de ítems.
#[tauri::command]
async fn import_file(app: AppHandle) -> CmdResult<Option<ImportedFile>> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Outline", &["opml", "xml", "md", "txt"])
        .blocking_pick_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let name = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Importado".into());
    let lower = path.to_string_lossy().to_lowercase();
    let items = if lower.ends_with(".opml") || lower.ends_with(".xml") || text.trim_start().starts_with("<?xml") {
        export::parse_opml(&text)
    } else {
        export::parse_indented(&text)
    };
    Ok(Some(ImportedFile { name, items }))
}

/// Guarda una copia del archivo de base de datos (para llevarla a otra PC).
#[tauri::command]
async fn copy_database(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<String>> {
    let picked = app
        .dialog()
        .file()
        .set_file_name("treedots.db")
        .add_filter("Base de datos treedots", &["db"])
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    lock(&state).copy_to(&path)?;
    Ok(Some(path.to_string_lossy().into()))
}

/// Abre (o crea) otra base de datos y la recuerda para los próximos inicios.
#[tauri::command]
async fn open_database(app: AppHandle, state: State<'_, AppState>, create: bool) -> CmdResult<Option<String>> {
    let dialog = app.dialog().file().add_filter("Base de datos treedots", &["db"]);
    let picked = if create {
        dialog.set_file_name("treedots.db").blocking_save_file()
    } else {
        dialog.blocking_pick_file()
    };
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    use_database(&state, &path)?;
    Ok(Some(path.to_string_lossy().into()))
}

/// Cambia a otra base y la recuerda como la última usada.
fn use_database(state: &State<'_, AppState>, path: &PathBuf) -> CmdResult<()> {
    let new_db = match Db::open(path) {
        Err(e) if e == db::LOCKED => Db::locked_placeholder(path),
        other => other?,
    };
    *lock(state) = new_db;
    if let Ok(mut e) = state.elsewhere.lock() {
        *e = openlock::open(path);
    }
    remember_database(&state.data_dir, path)
}

fn remember_database(dir: &PathBuf, path: &PathBuf) -> CmdResult<()> {
    let mut c = load_config(dir);
    c.db_path = Some(path.clone());
    c.recent.retain(|p| p != path);
    c.recent.insert(0, path.clone());
    c.recent.truncate(30);
    save_config(dir, &c)
}

// ---------------- Bases de datos (varias) ----------------

#[derive(Serialize)]
struct DbInfo {
    path: String,
    name: String,
    desc: String,
    items: i64,
    bytes: u64,
    encrypted: bool,
    current: bool,
    exists: bool,
}

fn setting_text(v: Option<String>) -> String {
    v.map(|s| serde_json::from_str::<String>(&s).unwrap_or(s)).unwrap_or_default()
}

/// Nombre, descripción y cantidad de ítems de una base, sin abrirla para escribir.
fn peek_database(path: &PathBuf) -> (String, String, i64, bool) {
    use rusqlite::{Connection, OpenFlags};
    let Ok(c) = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX) else {
        return (String::new(), String::new(), 0, false);
    };
    if c.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get::<_, i64>(0)).is_err() {
        return (String::new(), String::new(), 0, true);
    }
    let get = |k: &str| c.query_row("SELECT value FROM settings WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok();
    let items = c.query_row("SELECT count(*) FROM nodes", [], |r| r.get::<_, i64>(0)).unwrap_or(0);
    (setting_text(get("dbName")), setting_text(get("dbDesc")), items, false)
}

#[tauri::command]
fn list_databases(state: State<'_, AppState>) -> CmdResult<Vec<DbInfo>> {
    let cur = lock(&state).path.clone();
    let mut paths = load_config(&state.data_dir).recent;
    if !paths.contains(&cur) { paths.insert(0, cur.clone()); }
    let mut out = vec![];
    for p in paths {
        let exists = p.exists();
        let current = p == cur;
        let (mut name, mut desc, mut items, mut encrypted) = if exists { peek_database(&p) } else { (String::new(), String::new(), 0, false) };
        if current {
            let db = lock(&state);
            encrypted = db.is_encrypted() || encrypted;
            if let Ok((n, d, i)) = db.meta() { name = n; desc = d; items = i; }
        }
        let bytes = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0)
            + std::fs::metadata(p.with_extension("db-wal")).map(|m| m.len()).unwrap_or(0);
        out.push(DbInfo { path: p.to_string_lossy().into(), name, desc, items, bytes, encrypted, current, exists });
    }
    Ok(out)
}

#[tauri::command]
fn switch_database(state: State<'_, AppState>, path: String) -> CmdResult<String> {
    let p = PathBuf::from(&path);
    if !p.exists() { return Err("no se encontró el archivo".into()); }
    use_database(&state, &p)?;
    Ok(path)
}

/// Base nueva en la carpeta de datos (bases/<nombre>.db).
#[tauri::command]
fn create_database(state: State<'_, AppState>, name: String) -> CmdResult<String> {
    let slug: String = name.trim().chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect::<String>().trim_matches('-').to_lowercase();
    let slug = if slug.is_empty() { "base".to_string() } else { slug };
    let dir = state.data_dir.join("bases");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut p = dir.join(format!("{slug}.db"));
    let mut i = 2;
    while p.exists() { p = dir.join(format!("{slug}-{i}.db")); i += 1; }
    use_database(&state, &p)?;
    Ok(p.to_string_lossy().into())
}

#[tauri::command]
fn forget_database(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    let mut c = load_config(&state.data_dir);
    c.recent.retain(|p| p != &PathBuf::from(&path));
    save_config(&state.data_dir, &c)
}

/// Deshacer "Quitar de la lista": la vuelve a poner (sin abrirla).
#[tauri::command]
fn unforget_database(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    let mut c = load_config(&state.data_dir);
    let p = PathBuf::from(&path);
    if !c.recent.contains(&p) { c.recent.push(p); }
    save_config(&state.data_dir, &c)
}

/// "Borrar" una base que no está abierta: se mueve a la carpeta de copias (se puede recuperar).
#[tauri::command]
fn delete_database(state: State<'_, AppState>, path: String) -> CmdResult<String> {
    let p = PathBuf::from(&path);
    if p == lock(&state).path { return Err("no se puede borrar la base abierta".into()); }
    let dir = state.data_dir.join("copias");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stem = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "base".into());
    let dest = dir.join(format!("borrada-{stem}-{}.db", now_ms()));
    if std::fs::rename(&p, &dest).is_err() {
        std::fs::copy(&p, &dest).map_err(|e| e.to_string())?;
        std::fs::remove_file(&p).map_err(|e| e.to_string())?;
    }
    for ext in ["db-wal", "db-shm"] { let _ = std::fs::remove_file(p.with_extension(ext)); }
    forget_database(state, path)?;
    Ok(dest.to_string_lossy().into())
}

#[tauri::command]
fn reveal_database(app: AppHandle, path: String) -> CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    app.opener().reveal_item_in_dir(PathBuf::from(path)).map_err(|e| e.to_string())
}

// ---------------- Historial, copias automáticas y carpetas ----------------

#[derive(Serialize)]
struct Version {
    ts: i64,
    content: String,
    note: String,
    manual: bool,
}

#[tauri::command]
fn node_history(state: State<'_, AppState>, node_id: String) -> CmdResult<Vec<Version>> {
    Ok(lock(&state)
        .node_history(&node_id)?
        .into_iter()
        .map(|(ts, content, note, manual)| Version { ts, content, note, manual })
        .collect())
}

#[tauri::command]
fn pdf_annotations(state: State<'_, AppState>, file_id: String) -> CmdResult<Vec<PdfAnnotation>> {
    lock(&state).pdf_annotations(&file_id)
}

#[tauri::command]
fn save_pdf_annotation(state: State<'_, AppState>, annotation: PdfAnnotation) -> CmdResult<()> {
    lock(&state).save_pdf_annotation(&annotation)
}

// ---------------- Cifrado opcional ----------------

#[derive(Serialize)]
struct DbStatus {
    locked: bool,
    encrypted: bool,
    path: String,
}

#[tauri::command]
fn db_status(state: State<'_, AppState>) -> CmdResult<DbStatus> {
    let db = lock(&state);
    Ok(DbStatus { locked: db.locked, encrypted: db.locked || db.is_encrypted(), path: db.path.to_string_lossy().into() })
}

/// Abre la base cifrada con su contraseña.
#[tauri::command]
fn unlock_db(state: State<'_, AppState>, password: String) -> CmdResult<bool> {
    let mut db = lock(&state);
    if !db.locked { return Ok(true); }
    match Db::open_with_key(&db.path.clone(), Some(&password)) {
        Ok(open) => { *db = open; Ok(true) }
        Err(e) if e == db::LOCKED => Ok(false),
        Err(e) => Err(e),
    }
}

/// Cifra, cambia la contraseña o quita el cifrado (new_password vacío). Si ya está cifrada,
/// pide la contraseña actual.
#[tauri::command]
fn set_db_password(state: State<'_, AppState>, current: String, new_password: String) -> CmdResult<()> {
    let mut db = lock(&state);
    if db.locked { return Err("la base está bloqueada".into()); }
    if db.is_encrypted() && !db.password_matches(&current) { return Err("La contraseña actual no es correcta".into()); }
    db.set_password(Some(&new_password))?;
    log::info(if new_password.is_empty() { "cifrado quitado" } else { "base cifrada o contraseña cambiada" });
    Ok(())
}

/// Bloquear ahora: se cierra la base y hay que volver a poner la contraseña.
#[tauri::command]
fn lock_db(state: State<'_, AppState>) -> CmdResult<()> {
    let mut db = lock(&state);
    if !db.is_encrypted() { return Err("la base no está cifrada".into()); }
    let path = db.path.clone();
    *db = Db::locked_placeholder(&path);
    Ok(())
}

#[tauri::command]
fn get_scratch(state: State<'_, AppState>, doc_id: String) -> CmdResult<String> {
    lock(&state).scratch(&doc_id)
}

#[tauri::command]
fn save_scratch(state: State<'_, AppState>, doc_id: String, text: String) -> CmdResult<()> {
    lock(&state).save_scratch(&doc_id, &text)
}

#[tauri::command]
fn delete_pdf_annotation(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    lock(&state).delete_pdf_annotation(&id)
}

#[tauri::command]
fn add_version(state: State<'_, AppState>, node_id: String, doc_id: String, content: String, note: String, manual: Option<bool>) -> CmdResult<bool> {
    lock(&state).add_version(&node_id, &doc_id, &content, &note, manual.unwrap_or(false))
}

/// Subcarpeta de copias para una base: la principal usa `dir`; las demás, `dir/<nombre del archivo>`.
fn backup_subdir(dir: &Path, db_path: &Path, main: &Path) -> PathBuf {
    if db_path == main {
        return dir.to_path_buf();
    }
    match db_path.file_stem() {
        Some(stem) => dir.join(stem),
        None => dir.to_path_buf(),
    }
}

/// Hace una copia de seguridad automática. Sin carpeta elegida usa <datos>/copias.
#[tauri::command]
fn auto_backup(state: State<'_, AppState>, dir: Option<String>, keep: usize) -> CmdResult<String> {
    let dir = match dir.filter(|d| !d.trim().is_empty()) {
        Some(d) => PathBuf::from(d),
        None => state.data_dir.join("copias"),
    };
    let db = lock(&state);
    // Cada base que no es la principal rota sus copias en su propia subcarpeta, así la rotación
    // de una no borra las copias de otra.
    let dir = backup_subdir(&dir, &db.path, &state.data_dir.join("treedots.db"));
    let path = db.auto_backup(&dir, keep)?;
    Ok(path.to_string_lossy().into())
}

/// Borra todos los datos (antes deja una copia completa en la carpeta de copias).
#[tauri::command]
fn reset_all(state: State<'_, AppState>, dir: Option<String>) -> CmdResult<String> {
    let dir = match dir.filter(|d| !d.trim().is_empty()) {
        Some(d) => PathBuf::from(d),
        None => state.data_dir.join("copias"),
    };
    let path = lock(&state).reset_all(&dir)?;
    log::info("base borrada por completo (copia previa guardada)");
    Ok(path.to_string_lossy().into())
}

#[tauri::command]
async fn pick_folder(app: AppHandle) -> CmdResult<Option<String>> {
    let picked = app.dialog().file().blocking_pick_folder();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into()))
}

#[tauri::command]
fn open_folder(app: AppHandle, path: String) -> CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

/// Atajo global (Ctrl+Alt+Espacio): trae la ventana al frente y abre la captura rápida.
fn register_quick_capture(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::Emitter;
    use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
    let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
    app.handle().plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(move |app, sc, event| {
                if sc == &shortcut && event.state() == ShortcutState::Pressed {
                    if let Some(w) = app.get_webview_window("main") {
                        let _ = w.unminimize();
                        let _ = w.show();
                        let _ = w.set_focus();
                    }
                    let _ = app.emit("quick-capture", ());
                }
            })
            .build(),
    )?;
    app.global_shortcut().register(shortcut)?;
    Ok(())
}

// ---------------- Registro de errores ----------------

/// Errores de la interfaz (JavaScript) que llegan al registro local.
#[tauri::command]
fn log_error(message: String) {
    log::write("UI", &message.chars().take(4000).collect::<String>());
}

#[tauri::command]
fn open_logs(app: AppHandle) -> CmdResult<String> {
    use tauri_plugin_opener::OpenerExt;
    let d = log::dir().ok_or("sin carpeta de registros")?;
    app.opener().open_path(d.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())?;
    Ok(d.to_string_lossy().into())
}

// ---------------- Arranque ----------------

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = data_dir();
            log::init(&dir);
            log::info(&format!("treedots {} iniciado ({})", env!("CARGO_PKG_VERSION"), std::env::consts::OS));
            let cfg = load_config(&dir);
            let path = cfg
                .db_path
                .filter(|p| p.parent().map(|d| d.exists()).unwrap_or(false))
                .unwrap_or_else(|| dir.join("treedots.db"));
            let db = match Db::open(&path) {
                Ok(db) => db,
                // cifrada: la interfaz pide la contraseña
                Err(e) if e == db::LOCKED => Db::locked_placeholder(&path),
                Err(e) => {
                    let msg = format!("No se pudo abrir la base de datos {}: {e}", path.display());
                    log::error(&msg);
                    app.dialog()
                        .message(format!("{msg}\n\nEl detalle queda en {}", dir.join("logs").join("treedots.log").display()))
                        .title("treedots")
                        .kind(tauri_plugin_dialog::MessageDialogKind::Error)
                        .blocking_show();
                    return Err(msg.into());
                }
            };
            let elsewhere = openlock::open(&path);
            if let Some(m) = &elsewhere {
                log::info(&format!("la base parece abierta en {}", m.host));
            }
            openlock::start_heartbeat();
            app.manage(AppState { db: Mutex::new(db), data_dir: dir, elsewhere: Mutex::new(elsewhere) });
            // si otro programa ya usa el atajo, la app sigue funcionando sin él
            if let Err(e) = register_quick_capture(app) {
                log::error(&format!("no se pudo registrar el atajo global: {e}"));
            }
            Ok(())
        })
        // Archivos guardados en la base: tdimg://localhost/<id> (con soporte de Range para audio y video)
        .register_uri_scheme_protocol("tdimg", |ctx, request| {
            use tauri::http::Response;
            const CHUNK: u64 = 4 * 1024 * 1024;
            let id = request.uri().path().trim_start_matches('/').to_string();
            let state = ctx.app_handle().state::<AppState>();
            let Ok(db) = state.db.lock() else {
                return Response::builder().status(500).body(Vec::new()).unwrap();
            };
            let Some((rowid, mime, _name, total)) = db.file_info(&id).ok().flatten() else {
                return Response::builder().status(404).body(Vec::new()).unwrap();
            };
            let range = request
                .headers()
                .get("range")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.strip_prefix("bytes="))
                .and_then(|v| {
                    let (a, b) = v.split_once('-')?;
                    let start: u64 = a.trim().parse().ok()?;
                    let end: Option<u64> = b.trim().parse().ok();
                    Some((start, end))
                });
            let base = |status: u16| {
                Response::builder()
                    .status(status)
                    .header("Content-Type", mime.clone())
                    .header("Accept-Ranges", "bytes")
                    .header("Cache-Control", "max-age=31536000, immutable")
                    .header("Access-Control-Allow-Origin", "*")
            };
            match range {
                Some((start, end)) if total > 0 => {
                    if start >= total {
                        return Response::builder()
                            .status(416)
                            .header("Content-Range", format!("bytes */{total}"))
                            .body(Vec::new())
                            .unwrap();
                    }
                    let end = end.unwrap_or(total - 1).min(total - 1).min(start + CHUNK - 1);
                    let data = db.read_file_range(rowid, start, (end - start + 1) as usize).unwrap_or_default();
                    base(206)
                        .header("Content-Range", format!("bytes {start}-{end}/{total}"))
                        .header("Content-Length", data.len().to_string())
                        .body(data)
                        .unwrap()
                }
                _ => {
                    let data = db.read_file_range(rowid, 0, total as usize).unwrap_or_default();
                    base(200).header("Content-Length", data.len().to_string()).body(data).unwrap()
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            install_update,
            open_elsewhere,
            quit_app,
            log_error,
            open_logs,
            add_version,
            pdf_annotations,
            save_pdf_annotation,
            get_scratch,
            db_status,
            unlock_db,
            set_db_password,
            lock_db,
            save_scratch,
            delete_pdf_annotation,
            get_info,
            list_docs,
            save_doc,
            delete_doc,
            load_doc,
            save_nodes,
            mirror_places,
            search,
            search_many,
            list_databases,
            switch_database,
            create_database,
            forget_database,
            unforget_database,
            delete_database,
            reveal_database,
            get_settings,
            set_setting,
            save_image,
            save_blob,
            pick_files,
            save_file_as,
            open_file,
            export_doc,
            save_text_file,
            export_backup,
            import_backup,
            import_file,
            copy_database,
            open_database,
            node_history,
            auto_backup,
            reset_all,
            pick_folder,
            open_folder
        ])
        .build(tauri::generate_context!())
        .expect("error al iniciar treedots")
        .run(|_app, ev| {
            if let tauri::RunEvent::Exit = ev {
                openlock::release_current();
            }
        });
}
