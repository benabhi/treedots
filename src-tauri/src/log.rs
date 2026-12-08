//! Registro de errores local: un archivo de texto en la carpeta de datos (logs/treedots.log).
//! No se envía nada a ningún lado. Cuando pasa de 1 MB se renombra a treedots.old.log.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

static DIR: OnceLock<PathBuf> = OnceLock::new();
const MAX: u64 = 1024 * 1024;

/// Carpeta de los registros.
pub fn dir() -> Option<&'static PathBuf> {
    DIR.get()
}

/// Prepara el registro y captura los cierres inesperados (panic).
pub fn init(data_dir: &Path) {
    let d = data_dir.join("logs");
    let _ = fs::create_dir_all(&d);
    let _ = DIR.set(d);
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        write("PANIC", &info.to_string());
        prev(info);
    }));
}

/// Agrega una línea con fecha, nivel y mensaje.
pub fn write(level: &str, msg: &str) {
    eprintln!("treedots [{level}] {msg}");
    let Some(d) = DIR.get() else { return };
    let file = d.join("treedots.log");
    if fs::metadata(&file).map(|m| m.len() > MAX).unwrap_or(false) {
        let _ = fs::rename(&file, d.join("treedots.old.log"));
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&file) {
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M:%S");
        // una entrada por línea, aunque el mensaje tenga saltos
        let _ = writeln!(f, "{now} [{level}] {}", msg.replace('\n', " | "));
    }
}

pub fn info(msg: &str) {
    write("INFO", msg);
}

pub fn error(msg: &str) {
    write("ERROR", msg);
}

#[cfg(test)]
mod tests {
    #[test]
    fn writes_and_rotates() {
        let dir = std::env::temp_dir().join(format!("td-log-{}", std::process::id()));
        super::init(&dir);
        let file = dir.join("logs").join("treedots.log");
        super::error("primera\nlínea");
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("[ERROR] primera | línea"));
        std::fs::write(&file, vec![b'x'; (super::MAX + 10) as usize]).unwrap();
        super::info("después de rotar");
        assert!(dir.join("logs").join("treedots.old.log").exists());
        assert!(std::fs::read_to_string(&file).unwrap().contains("después de rotar"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
