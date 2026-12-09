# Registro de cambios

Todos los cambios importantes de treedots se anotan acá. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones siguen
[Versionado Semántico](https://semver.org/lang/es/).

## [1.0.0] - 2026-12-08

Primera versión pública.

### Escritura
- Ítems anidados sin límite, notas por ítem (`Shift+Enter`), checkboxes, listas numeradas, colores y títulos H1 a H3.
- Markdown: negrita, itálica, tachado, resaltado, código, enlaces y bloques de código con resaltado de sintaxis.
- Editor de código propio para bloques ` ```lenguaje ` y diagramas Mermaid.
- Fechas con selector, etiquetas `#tag` y `@persona`, enlaces entre ítems con `[[`.
- Plantillas: se guardan desde el menú del punto, se usan con `/` en un ítem vacío, desde la paleta o desde su panel lateral.
- Historial por ítem (hasta 50 versiones): se guarda una versión al terminar de editar un ítem, y `Ctrl+S` guarda la actual a mano.

### Apariencia
- Tema claro y oscuro, cuatro tamaños de letra y zoom de la interfaz.
- 14 fuentes para elegir: sin patitas (Source Sans 3, Inter, Open Sans, Roboto, Lato…) y con patitas (Tinos, parecida a Times New Roman, Source Serif 4, Merriweather, Lora, Libre Baskerville, Georgia). Vienen incluidas, así que se ven igual en Windows y Linux.

### Navegación
- Zoom infinito, panel de archivos con carpetas, marcadores, tags e índice de títulos.
- Vista rápida lateral con `Ctrl+clic`, paleta de comandos (`Ctrl+Shift+P`) y búsqueda en uno o todos los documentos.
- Hilo de bullets desde la raíz hasta el ítem activo.

### Productividad
- Diario (`Ctrl+Shift+J`), captura rápida global (`Ctrl+Alt+Espacio`) y modo foco (`F11`).
- Pasar un ítem a un documento nuevo dejando un enlace.
- Guía de bienvenida al primer inicio.

### Archivos y datos
- Imágenes, audio, video, PDF y cualquier archivo adjunto guardados dentro de la base SQLite.
- Copias de seguridad automáticas diarias.
- Exportación a Markdown, texto, OPML, JSON, PDF y HTML interactivo de solo lectura; importación de OPML, Markdown y texto.
- Aviso dentro de la app cuando hay una versión nueva en GitHub.
- La base de datos guarda la versión de su estructura y se actualiza sola, dejando antes una copia de seguridad al lado.
- Registro de errores local en `logs/treedots.log` (no se envía nada a ningún lado).

### Rendimiento
- Documentos de 10.000 ítems: crear, indentar y mover ítems responde en menos de 0,1 s (solo se redibuja lo que cambia).

[1.0.0]: https://github.com/benabhi/treedots/releases/tag/v1.0.0
