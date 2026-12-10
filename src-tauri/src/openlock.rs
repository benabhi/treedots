//! Aviso de "base abierta en otra PC": al abrir la base se deja al lado un archivo
//! `<base>.abierta` con el nombre de la PC y la hora, que se renueva cada minuto y se borra
//! al cerrar. Si la base está en una carpeta sincronizada (Dropbox, Drive…) y otra PC la tiene
//! abierta, al abrirla acá se ve su marca reciente y la app avisa antes de que se pisen los cambios.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Una marca más vieja que esto es de una app que se cerró mal: no cuenta.
pub const STALE_MS: i64 = 3 * 60 * 1000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Mark {
    pub host: String,
    pub pid: u32,
    pub ts: i64,
}

static CURRENT: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn mark_path(db: &Path) -> PathBuf {
    let mut name = db.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".abierta");
    db.with_file_name(name)
}

pub fn host_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| std::fs::read_to_string("/etc/hostname").ok().map(|s| s.trim().to_string()))
        .unwrap_or_else(|| "esta PC".into())
}

fn now() -> i64 {
    crate::db::now_ms()
}

/// Marca de otra PC que tiene la base abierta ahora (o None).
pub fn other_open(db: &Path, me: &str, now_ms: i64) -> Option<Mark> {
    let txt = std::fs::read_to_string(mark_path(db)).ok()?;
    let m: Mark = serde_json::from_str(&txt).ok()?;
    (m.host != me && now_ms - m.ts < STALE_MS).then_some(m)
}

pub fn claim_as(db: &Path, host: &str, ts: i64) {
    let m = Mark { host: host.into(), pid: std::process::id(), ts };
    let _ = std::fs::write(mark_path(db), serde_json::to_string(&m).unwrap_or_default());
}

/// Borra la marca si es nuestra.
pub fn release_as(db: &Path, host: &str) {
    let p = mark_path(db);
    if let Some(m) = std::fs::read_to_string(&p).ok().and_then(|t| serde_json::from_str::<Mark>(&t).ok()) {
        if m.host == host && m.pid == std::process::id() {
            let _ = std::fs::remove_file(p);
        }
    }
}

/// Al abrir una base: mira si otra PC la tiene abierta y deja la marca propia.
pub fn open(db: &Path) -> Option<Mark> {
    let me = host_name();
    if let Some(old) = CURRENT.lock().ok().and_then(|mut c| c.take()) {
        release_as(&old, &me);
    }
    let other = other_open(db, &me, now());
    // si la tiene otra PC no se pisa su marca: así ella también se entera si alguien la abre después
    if other.is_none() {
        claim_as(db, &me, now());
    }
    if let Ok(mut c) = CURRENT.lock() {
        *c = Some(db.to_path_buf());
    }
    other
}

/// Renueva la marca cada minuto (en un hilo aparte).
pub fn start_heartbeat() {
    std::thread::spawn(|| loop {
        std::thread::sleep(std::time::Duration::from_secs(60));
        let me = host_name();
        let cur = CURRENT.lock().ok().and_then(|c| c.clone());
        if let Some(p) = cur {
            if other_open(&p, &me, now()).is_none() {
                claim_as(&p, &me, now());
            }
        }
    });
}

/// Al cerrar la app.
pub fn release_current() {
    if let Some(p) = CURRENT.lock().ok().and_then(|c| c.clone()) {
        release_as(&p, &host_name());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_other_pc_and_ignores_stale_or_own() {
        let dir = std::env::temp_dir().join(format!("td-lock-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("treedots.db");
        assert_eq!(mark_path(&db), dir.join("treedots.db.abierta"));
        assert!(other_open(&db, "PC-A", 1_000_000).is_none());
        claim_as(&db, "PC-B", 1_000_000);
        // otra PC, reciente: avisa
        let m = other_open(&db, "PC-A", 1_000_000 + 60_000).unwrap();
        assert_eq!(m.host, "PC-B");
        // la propia: no
        assert!(other_open(&db, "PC-B", 1_000_000 + 60_000).is_none());
        // vieja (se cerró mal): no
        assert!(other_open(&db, "PC-A", 1_000_000 + STALE_MS + 1).is_none());
        // solo se borra la marca propia
        release_as(&db, "PC-A");
        assert!(mark_path(&db).exists());
        release_as(&db, "PC-B");
        assert!(!mark_path(&db).exists());
        let _ = std::fs::remove_dir_all(dir);
    }
}
