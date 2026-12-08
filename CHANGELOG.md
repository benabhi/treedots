# Registro de cambios

Todos los cambios importantes de treedots se anotan acá. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones siguen
[Versionado Semántico](https://semver.org/lang/es/).

## [1.0.3] - 2026-12-08

### Agregado
- Ctrl+S guarda en el historial la versión actual del ítem que estás editando (o del seleccionado). En el historial aparece con la marca "Guardado a mano". También está en la paleta de comandos.

### Cambiado
- La estructura de la base de datos pasa a la v2 (agrega la marca de versiones guardadas a mano). Al abrirla por primera vez se guarda una copia `*.db.antes-de-v2` al lado.

## [1.0.2] - 2026-12-08

### Cambiado
- Historial de ítems más simple: cada vez que terminás de editar un ítem (al salir de él o pasar a otro) se guarda cómo estaba antes. Ya no hay que esperar 10 minutos entre versiones.
- El historial muestra arriba la versión actual, y al restaurar una versión anterior la actual también queda guardada.

## [1.0.1] - 2026-12-08

### Agregado
- Registro de errores local en `logs/treedots.log`, junto a la base de datos. Guarda los errores de la app y de la interfaz y los cierres inesperados. No se envía nada a ningún lado. Se abre desde Configuración → Registro de errores.
- La base de datos guarda la versión de su estructura. Las versiones futuras la actualizan paso a paso y antes guardan una copia de seguridad al lado.

### Cambiado
- Si la base de datos es de una versión más nueva de treedots, la app avisa en lugar de abrirla y arriesgar los datos.

## [1.0.0] - 2026-12-08

Primera versión pública.

### Escritura
- Ítems anidados sin límite, notas por ítem (`Shift+Enter`), checkboxes, listas numeradas, colores y títulos H1 a H3.
- Markdown: negrita, itálica, tachado, resaltado, código, enlaces y bloques de código con resaltado de sintaxis.
- Editor de código propio para bloques ` ```lenguaje ` y diagramas Mermaid.
- Fechas con selector, etiquetas `#tag` y `@persona`, enlaces entre ítems con `[[`.
- Plantillas: se guardan desde el menú del punto, se usan con `/` en un ítem vacío, desde la paleta o desde su panel lateral.
- Historial por ítem (hasta 50 versiones).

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

### Rendimiento
- Documentos de 10.000 ítems: crear, indentar y mover ítems responde en menos de 0,1 s (solo se redibuja lo que cambia).

[1.0.2]: https://github.com/benabhi/treedots/releases/tag/v1.0.2
[1.0.1]: https://github.com/benabhi/treedots/releases/tag/v1.0.1
[1.0.0]: https://github.com/benabhi/treedots/releases/tag/v1.0.0
