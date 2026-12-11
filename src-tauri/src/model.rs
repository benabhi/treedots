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
    /// Datos extra en JSON (bloqueo, contraseña…); '' = nada.
    #[serde(default)]
    pub extra: String,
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
    /// Grupo de espejos: los ítems con el mismo valor comparten texto, nota, tilde, color y título.
    #[serde(default)]
    pub mirror: String,
    /// Datos extra en JSON (grupo, bloqueo, spoiler, contenido cifrado); '' = nada.
    #[serde(default)]
    pub extra: String,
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
    #[serde(default)]
    pub checkbox: bool,
    #[serde(default)]
    pub checked: bool,
    #[serde(default)]
    pub color: i64,
    #[serde(default)]
    pub modified: i64,
    /// grupo de espejo ('' si no es espejo)
    #[serde(default)]
    pub mirror: String,
    /// datos extra del ítem (grupo, bloqueo…), JSON o ''
    #[serde(default)]
    pub extra: String,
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
    /// Anotaciones de PDF e imágenes (resaltados, marcadores, dibujos).
    #[serde(default)]
    pub annotations: Vec<PdfAnnotation>,
    /// Anotador de cada documento: (doc_id, texto).
    #[serde(default)]
    pub scratch: Vec<(String, String)>,
}

/// Resaltado o recorte de un PDF, unido al ítem que lo anota.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfAnnotation {
    pub id: String,
    /// Archivo PDF (id en la tabla images).
    pub file_id: String,
    /// Página, desde 1.
    pub page: i64,
    /// "text" (resaltado) o "area" (recorte).
    pub kind: String,
    /// Rectángulos en JSON, relativos al tamaño de la página (0 a 1): [[x, y, ancho, alto], …].
    pub rects: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub color: String,
    /// Ítem con la anotación y su documento.
    pub node_id: String,
    pub doc_id: String,
    #[serde(default)]
    pub created: i64,
}
