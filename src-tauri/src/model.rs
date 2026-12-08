use serde::{Deserialize, Serialize};

/// Un documento o carpeta del panel de archivos.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Doc {
    pub id: String,
    /// Carpeta contenedora (None = raíz).
    pub parent_id: Option<String>,
    /// "doc" o "folder".
    pub kind: String,
    pub title: String,
    pub position: f64,
    #[serde(default)]
    pub collapsed: bool,
    #[serde(default)]
    pub created: i64,
    #[serde(default)]
    pub modified: i64,
}

/// Un ítem (punto) del outline.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Node {
    pub id: String,
    pub doc_id: String,
    /// Padre; los ítems de primer nivel tienen como padre el id del documento.
    pub parent_id: String,
    pub position: f64,
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub checked: bool,
    #[serde(default)]
    pub checkbox: bool,
    #[serde(default)]
    pub color: i64,
    #[serde(default)]
    pub heading: i64,
    #[serde(default)]
    pub collapsed: bool,
    #[serde(default)]
    pub numbered: bool,
    #[serde(default)]
    pub created: i64,
    #[serde(default)]
    pub modified: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub doc_id: String,
    pub doc_title: String,
    pub node_id: String,
    pub content: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImageData {
    pub id: String,
    pub mime: String,
    /// Nombre original del archivo (las imágenes viejas no lo tienen).
    #[serde(default)]
    pub name: String,
    /// Contenido en base64.
    pub data: String,
}

/// Copia de seguridad completa (formato de exportación portable).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Backup {
    pub app: String,
    pub version: u32,
    pub exported_at: i64,
    pub docs: Vec<Doc>,
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub images: Vec<ImageData>,
    #[serde(default)]
    pub settings: Vec<(String, String)>,
}
