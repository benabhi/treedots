# Registro de cambios

Todos los cambios importantes de treedots se anotan acá. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones siguen
[Versionado Semántico](https://semver.org/lang/es/).

## [1.2.0-mapa.5] - 2026-12-09

Versión de prueba (se instala como "treedots dev", con sus datos aparte).

### Agregado
- El anotador se puede despegar como ventanita flotante dentro de treedots: se mueve arrastrando su cabecera, se achica desde la esquina y recuerda dónde estaba. Otro botón lo vuelve a acoplar abajo.
- Búsqueda con filtros: `pendiente`, `hecho`, `checkbox`, `color:azul`, `fecha:hoy|semana|mes|vencidas|futuras|2026-03`, `editado:semana`, `doc:nombre`, `-palabra` y `"frase exacta"` (también en inglés: `pending`, `done`, `date:`, `edited:`). El botón "Filtros" muestra la ayuda.
- Búsquedas guardadas: "Guardar búsqueda" en el buscador las agrega al panel de marcadores; clic las vuelve a correr y clic derecho las quita.
- Cifrado opcional de la base (SQLCipher), apagado por defecto: Configuración → Seguridad → Cifrar. Pide la contraseña al abrir, se puede bloquear al momento, cambiar la contraseña o quitar el cifrado. Las copias de seguridad nuevas también quedan cifradas. Si se olvida la contraseña los datos no se pueden recuperar (se avisa y hay que confirmarlo).
- Idiomas: inglés, español, portugués, alemán, francés e italiano. Por defecto toma el idioma del sistema (si no es uno de estos, inglés); se cambia en Configuración → Apariencia → Idioma. Fechas, días y meses también se traducen, y las fechas escritas a mano se entienden en cualquiera de los seis idiomas.

### Cambiado
- Barra del visor de imágenes en una sola fila: herramientas, un botón de pincel (color y grosor), lupa (también Ctrl+F), Capas y un menú "Ver" con nombres, dibujos, lista y filtro por color. PNG pasó a la cabecera y el contador al pie. Si el panel es angosto, la barra baja ordenada a una segunda línea.
- Compilar en Windows ahora necesita Perl (por ejemplo Strawberry Perl) para armar OpenSSL, que usa el cifrado. Las compilaciones de GitHub ya lo tienen.

## [1.2.0-mapa.4] - 2026-12-09

Versión de prueba (se instala como "treedots dev", con sus datos aparte).

### Agregado
- Dibujos y textos sobre imágenes: barra de herramientas en el visor con Mover, Marcador, Texto, Lápiz, Flecha, Línea, Rectángulo y Elipse; 7 colores y 3 grosores. Shift recta a 45° o hace cuadrados.
- Flechas y líneas curvas: al elegirlas aparece un puntito en el medio; arrastralo para curvarlas, y llevalo a la recta para enderezarlas.
- Puntitos en los extremos de flechas y líneas para estirarlas, y en las esquinas de rectángulos y elipses para cambiar el tamaño (Shift: cuadrado o círculo).
- El texto se escribe directo sobre la imagen (Enter termina, Shift+Enter otra línea, Esc cancela); doble clic lo edita en el lugar.
- Clic derecho en un dibujo: elegir su capa, usarlo como escala o borrarlo. Las capas agrupan pines y dibujos; ocultar una capa oculta los dos.
- Escala: decí cuánto mide una línea ("10 km") y todas las líneas muestran su largo (también las curvas).
- "PNG" pregunta si incluir los marcadores que se ven, con sus nombres.
- Anotador de cada documento (Ctrl+Shift+N o el botón "Anotador" de la barra de estado): una hoja de texto libre que sube desde abajo, encima de los ítems; se guarda sola, se ajusta la altura arrastrando el borde y Esc la cierra. Viaja con el documento en la base y en la copia completa JSON.
- Barra de estado: ruta del zoom con clic para volver, palabras e ítems de la selección, tareas completadas, última copia de seguridad (clic para hacer una) e indicador del anotador. Clic derecho para elegir qué partes se ven.
- La copia completa JSON ahora también guarda las anotaciones de PDF e imágenes.
- Elegir un dibujo con ✋, arrastrarlo, Supr para borrarlo, doble clic para editar un texto y Ctrl+Z para deshacer. Atajos V M T P A L R E.
- Botón "Dibujos" para mostrarlos u ocultarlos y el botón "PNG" (disquete), que agrega debajo del ítem una copia de la imagen con los dibujos.
- Los dibujos no crean ítems: quedan guardados con la imagen. Los marcadores siguen siendo ítems.

### Cambiado
- Las capas van en el enlace de cada marcador (`&capa=Nombre`), como el nombre: ya no dependen de que el ítem esté dentro de otro. Clic derecho en un marcador → Capa para cambiarla; en el menú Capas, ✎ renombra o quita una capa. Los marcadores que estaban dentro de un ítem-capa pasan solos a tener esa capa en el enlace.
- El menú se llama "Anotar imagen" (y "Anotar" en el menú del archivo): sirve para mapas y para cualquier imagen.

## [1.2.0-mapa.3] - 2026-12-09

Versión de prueba (se instala como "treedots dev", con sus datos aparte).

### Cambiado
- El nombre del marcador va dentro de su enlace (`[📍 Nombre](…)`), así el texto que escribas al lado en el ítem no lo cambia. Clic derecho en el marcador → Renombrar.
- La estrella de los ítems en marcadores queda encima de la línea del hilo.

### Corregido
- Al hacer zoom en un ítem sin hijos ya no queda colgado el botón "+" (creaba un ítem extra al principio).

## [1.2.0-mapa.2] - 2026-12-09

Versión de prueba (se instala como "treedots dev", con sus datos aparte).

### Agregado
- Barra de opciones del mapa: buscar marcadores (también en sus notas), mostrar u ocultar por color, capas, nombres y lista de marcadores, con contador.
- Capas: cada ítem dentro de la imagen que agrupa pines es una capa. Se muestran u ocultan, se elige la capa activa (donde van los pines nuevos) y se crean desde el mapa.
- La configuración de la barra queda guardada para cada mapa.

## [1.2.0-mapa.1] - 2026-12-09

Versión de prueba (se instala como "treedots dev", con sus datos aparte).

### Agregado
- Imagen como mapa: en el menú de un ítem con imagen, "Anotar imagen como mapa" la abre a la derecha con zoom (rueda) y arrastre.
- Doble clic pone un marcador, que es un ítem hijo del ítem de la imagen (sus hijos son las notas del lugar). El marcador muestra el texto del ítem.
- Clic en un marcador va a su ítem; el enlace 📍 del ítem centra el mapa en el marcador. Los marcadores se arrastran para moverlos.
- El color del marcador es el color del ítem (los mismos de los resaltados de PDF); clic derecho en el marcador para elegirlo.

## [1.1.0] - 2026-12-09

### Agregado
- Anotación de PDFs: en el menú de un PDF, "Anotar" lo abre en un panel a la derecha, y las notas se agregan como hijos del ítem que tiene el PDF.
- Seleccionar texto y elegir un color lo resalta y crea un ítem con la cita y un enlace a la página. Clic en el enlace abre el PDF en ese lugar y hace titilar el resaltado. Clic en el resaltado va a su ítem.
- Alt + arrastrar (o el botón "Recortar") guarda un área del PDF como imagen en alta resolución, en un ítem nuevo con su enlace.
- Los ítems que están en marcadores muestran una estrella dorada en lugar del punto. El menú del ítem y la paleta tienen "Quitar de marcadores".
- Barra de formato: al seleccionar texto aparece una barrita con negrita, itálica, tachado, resaltado, código y enlace. Se puede apagar en Configuración.
- Los ítems de notas son ítems comunes: se enlazan con `[[` desde cualquier documento. Borrar el ítem borra su resaltado (Ctrl+Z lo recupera).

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
- 14 fuentes para elegir: sans serif (Source Sans 3, Inter, Open Sans, Roboto, Lato…) y serif (Tinos, Source Serif 4, Merriweather, Lora, Libre Baskerville, Georgia). Vienen incluidas, así que se ven igual en Windows y Linux.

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

[1.1.0]: https://github.com/benabhi/treedots/releases/tag/v1.1.0
[1.0.0]: https://github.com/benabhi/treedots/releases/tag/v1.0.0
