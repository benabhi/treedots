# Registro de cambios

Todos los cambios importantes de treedots se anotan acá. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones siguen
[Versionado Semántico](https://semver.org/lang/es/).

## [1.0.0] - 2026-12-09

Primera versión pública.

### Escritura
- Ítems anidados sin límite, notas por ítem (`Shift+Enter`), checkboxes, listas numeradas, colores y títulos H1 a H3.
- Markdown: negrita, itálica, tachado, resaltado, código, enlaces y bloques de código con resaltado de sintaxis.
- Barra de formato al seleccionar texto (negrita, itálica, tachado, resaltado, código y enlace); se puede apagar.
- Editor de código propio para bloques ` ```lenguaje ` y diagramas Mermaid.
- Fechas con selector, etiquetas `#tag` y `@persona`, enlaces entre ítems con `[[`.
- Plantillas: se guardan desde el menú del punto, se usan con `/` en un ítem vacío, desde la paleta o desde su panel lateral.
- Historial por ítem (hasta 50 versiones): se guarda una versión al terminar de editar un ítem, y `Ctrl+S` guarda la actual a mano.
- Anotador de cada documento (`Ctrl+Shift+N`): una hoja de texto libre que sube desde abajo o flota como ventanita, para borradores e ideas. Viaja con el documento.

### PDFs
- "Anotar" en el menú de un PDF lo abre a la derecha; las notas se agregan como hijos del ítem que tiene el PDF.
- Seleccionar texto y elegir un color lo resalta y crea un ítem con la cita y un enlace a la página. Alt + arrastrar guarda un área como imagen.

### Imágenes anotadas y mapas
- "Anotar imagen" abre la imagen con zoom y arrastre. Doble clic pone un marcador 📍, que es un ítem con su nombre y su capa dentro del enlace; su color es el color del ítem.
- Dibujos y textos encima de la imagen: lápiz, flecha, línea (rectas o curvas), rectángulo, elipse y texto, con 7 colores y 3 grosores. Se eligen, se mueven, se estiran desde sus puntas y se deshacen con `Ctrl+Z`. Atajos `V M T P A L R E`.
- Capas para pines y dibujos, búsqueda de marcadores (`Ctrl+F`), filtro por color, nombres y lista, todo en una sola barra.
- Escala: decí cuánto mide una línea ("10 km") y todas las líneas muestran su largo.
- "PNG" agrega debajo del ítem una copia de la imagen con los dibujos (y, si querés, los marcadores).

### Navegación y búsqueda
- Zoom infinito, panel de archivos con carpetas, marcadores (con estrella en el punto), tags e índice de títulos.
- Vista rápida lateral con `Ctrl+clic`, paleta de comandos (`Ctrl+Shift+P`) y búsqueda en uno o todos los documentos.
- Filtros de búsqueda: `pendiente`, `hecho`, `color:azul`, `fecha:semana`/`vencidas`, `editado:mes`, `doc:nombre`, `-palabra`, `"frase"` (también en inglés). Búsquedas guardadas en el panel de marcadores.
- Hilo de bullets desde la raíz hasta el ítem activo.
- Barra de estado: ruta del zoom, palabras de la selección, tareas completadas, última copia y anotador.

### Productividad
- Diario (`Ctrl+Shift+J`), captura rápida global (`Ctrl+Alt+Espacio`) y modo foco (`F11`).
- Pasar un ítem a un documento nuevo dejando un enlace.
- Guía de bienvenida al primer inicio.

### Apariencia e idiomas
- Tema claro y oscuro, cuatro tamaños de letra y zoom de la interfaz.
- 14 fuentes incluidas: sans serif (Source Sans 3, Inter, Open Sans, Roboto, Lato…) y serif (Tinos, Source Serif 4, Merriweather, Lora, Libre Baskerville, Georgia).
- Interfaz en inglés, español, portugués, alemán, francés e italiano. Toma el idioma del sistema (si no es uno de estos, inglés) y se cambia en Configuración.

### Archivos y datos
- Imágenes, audio, video, PDF y cualquier archivo adjunto guardados dentro de la base SQLite.
- Copias de seguridad automáticas diarias y copia completa en JSON (incluye anotaciones y anotadores).
- Cifrado opcional de toda la base con contraseña (SQLCipher), apagado por defecto. Si se olvida la contraseña, los datos no se pueden recuperar.
- "Borrar todos los datos" deja treedots como recién instalado, con confirmación y una copia previa.
- Exportación a Markdown, texto, OPML, JSON, PDF y HTML interactivo de solo lectura; importación de OPML, Markdown y texto.
- Aviso dentro de la app cuando hay una versión nueva en GitHub.
- La base de datos guarda la versión de su estructura y se actualiza sola, dejando antes una copia de seguridad al lado.
- Registro de errores local en `logs/treedots.log` (no se envía nada a ningún lado).

### Rendimiento
- Documentos de 10.000 ítems: crear, indentar y mover ítems responde en menos de 0,1 s (solo se redibuja lo que cambia).

### Compilar
- En Windows hace falta Perl (por ejemplo Strawberry Perl) para armar OpenSSL, que usa el cifrado. Las compilaciones de GitHub ya lo tienen.

[1.0.0]: https://github.com/benabhi/treedots/releases/tag/v1.0.0
