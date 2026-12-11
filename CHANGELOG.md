# Registro de cambios

Todos los cambios importantes de treedots se anotan acá. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones siguen
[Versionado Semántico](https://semver.org/lang/es/).

## [1.7.1] - 2026-12-11

### Cambiado
- Los spoilers se tapan con el clásico recuadro (oscuro en tema claro, claro en tema oscuro) en lugar de verse borrosos, también en el HTML exportado.

### Corregido
- El corchete de los grupos queda siempre visible dentro del documento, aunque el área sea angosta (antes quedaba afuera y aparecía un scroll lateral).
- El corchete de los grupos se dibuja prolijo: la curva de arriba queda igual que la de abajo.

## [1.7.0] - 2026-12-11

### Agregado
- Grupos de ítems (`Ctrl+G`, desagrupar con `Ctrl+Shift+G`): varios ítems hermanos se tratan como uno sin crear un padre. Se ven con un corchete redondeado al borde derecho del documento y su nombre arriba ("GRUPO" por defecto). Clic en el corchete: selecciona el grupo. Clic en el nombre: color (por grupo), cambiar nombre, colapsar, bloquear, copiar enlace al grupo, agregar a marcadores y desagrupar. Mover, indentar, arrastrar y eliminar actúan sobre el grupo entero; duplicar o copiar crea un grupo nuevo. `[[` ofrece los grupos por nombre y la búsqueda tiene `grupos` y `grupo:nombre`.
- Bloquear un ítem (no se edita, mueve ni borra) y bloquear un documento entero (solo lectura, con aviso arriba y candado en el panel de archivos). Filtro `bloqueados`.
- Spoilers: un ítem entero borroso hasta hacer clic, o una parte del texto con `||texto||`. "Mostrar todos los spoilers" en el menú y en la paleta. Filtro `spoilers`.
- Contraseña en un ítem o en un documento: texto, nota e hijos (o el documento entero) se guardan cifrados con AES-256 y no aparecen en búsquedas, tags, tareas ni exportaciones. Al cambiar de documento se vuelven a cerrar solos. Al proteger un ítem se borran sus versiones anteriores del historial.
- Exportar a HTML con contraseña: el archivo queda cifrado con una contraseña nueva y se abre en cualquier navegador.
- El HTML exportado muestra los grupos, los spoilers (borrosos hasta hacer clic) y los candados; lo que tiene contraseña sale como "Protegido con contraseña".
- Mapas: un marcador que tiene el enlace de otro marcador muestra una flechita ↗, su ficha trae el botón "Ir a 📍 …" y el doble clic sobre él lleva directo a la otra imagen, centrada en ese marcador.

### Cambiado
- Menú del bullet ordenado: arriba los colores, los títulos y lo más usado (zoom, nota, colapsar, enlace, marcadores, eliminar); el resto en seis submenús: Ver y plegar, Insertar, Mover y ordenar, Espejo, Proteger y agrupar, Más. No se quitó ninguna opción y los atajos son los mismos.
- Imágenes anotadas: el botón PNG ofrece "Guardar en la PC…" (elegís carpeta y nombre) o "Agregar al documento" (como antes).
- Imágenes anotadas: la búsqueda de marcadores (lupa o `Ctrl+F`) aparece flotando debajo de la lupa y ya no ensancha ni parte la barra en dos. Con el panel angosto la barra queda en un solo renglón: "Capas" y "Ver" muestran solo el ícono.

## [1.6.0] - 2026-12-10

### Agregado
- Filtros de búsqueda nuevos: `TODO` / `IDEA` / `PENDIENTE` en mayúsculas y `parahacer` ("Para hacer"), `relaciones` y `rel:hijo` (también por el nombre al revés), `crono` y `crono:primera` (fechas de la cronología) y `citas` (enlaces a PDF o EPUB).
- Página del tag: filtro "Para hacer" con los TODO, IDEA, PENDIENTE y tareas sin tildar que nombran ese tag.

### Cambiado
- Panel de Tareas: el filtro usa el mismo motor que el buscador. Entiende alias (`@melkor` encuentra `@Morgoth`) y filtros (`fecha:vencidas`, `color:rojo`, `doc:…`).
- `[] ` al principio también pone checkbox en la captura rápida, en "+ Nueva tarea" y al insertar plantillas.
- Panel de Tareas: un ítem con espejos aparece una sola vez.
- Las palabras TODO, IDEA y PENDIENTE se ven con su color en la cronología, en la página del tag y en el HTML exportado o impreso.
- Al tildar desde el panel de Tareas aparece "Deshacer" (sirve también para documentos cerrados).
- El contador del ícono de Tareas se pone rojo si hay tareas vencidas.

## [1.5.0] - 2026-12-10

### Agregado
- Panel **Tareas** (ícono ☑ o `Ctrl+Shift+K`) con todas las tareas y pendientes de todos los documentos. "Para hacer": ítems que empiezan con `TODO`, `IDEA` o `PENDIENTE` (la palabra se pinta; clic → "Listo" o "Convertir en tarea"; palabras y colores propios en Configuración → Tags). "Tareas": ítems con checkbox, con pestañas Pendientes / Con fecha / Hechas y las vencidas arriba. La nota del ítem se ve como descripción. Filtro por tag o palabras, "+ Nueva tarea" a la Bandeja de entrada y contador en el ícono.
- `[] ` al principio de un ítem le pone checkbox.
- Enlazar una página entera del PDF (o un capítulo del EPUB) sin marcar texto: botón "Enlazar página" / "Enlazar capítulo" en la barra del lector o clic derecho sobre la página. Crea un ítem con el enlace, listo para escribir la nota, y aparece en Citas. Clic derecho → "Copiar enlace a la página" para pegarlo en cualquier lado.

- Lectores: si dejás el cursor en un ítem vacío, la próxima cita o enlace a página se escribe en ese ítem. Así elegís de antemano dónde va.
- Cronología: una era o un período sin número también es una fecha: `!!(Primera Edad)` va al principio de esa era.
- Manual de usuario completo en `docs/manual.md`, con enlace desde la ayuda (`Ctrl+/`) y el README.

### Cambiado
- Página del tag: una descripción larga se ve recortada en unas 5 líneas, con "Ver más". Al hacer clic para editarla se ve entera.
- Lectores de PDF y EPUB: con zoom en otra rama, las citas y notas nuevas se crean dentro del zoom (antes iban debajo del ítem del libro, fuera de la vista).
- La ayuda de Configuración → Tags → Relaciones al revés explica también el `/` en el texto (`[@Aldric hijo de/padre de @Bran]`).

## [1.4.1] - 2026-12-10

### Cambiado
- Grafo de relaciones: ⤢ hace que el grafo ocupe todo el lugar del documento (antes dejaba una franja angosta). Al abrir un documento vuelve a su ancho.
- El alias rápido también vale en minúscula: `@eru=iluvatar`.

### Corregido
- La página del tag no mostraba en "Otros nombres" los alias escritos en el texto (`@Eru=Ilúvatar`). Ahora aparecen; se quitan borrándolos del ítem.
- Corrector ortográfico: al volver a un ítem, los errores marcados antes no se volvían a subrayar.

## [1.4.0] - 2026-12-10

### Agregado
- Tipos de tag por símbolo: `@` Personas, `#` Temas, `&` Lugares, `$` Objetos y dinero, `%` Grupos y facciones, `?` Misterios y preguntas. Cada tipo tiene su color en el texto y su sección plegable en el panel. Se configuran en Configuración → Tags (símbolo, nombre, color; agregar, quitar y volver a los por defecto). Un tag es el símbolo seguido de una letra: "50%", "$100" y `$x$` no cambian.
- Descripción de los tags: clic derecho sobre un tag (en el texto o en el panel) → "Agregar descripción…". Se ve al pasar el mouse y debajo del nombre en el panel.
- La barra de estado muestra el zoom de la ventana cuando no es 100%; clic para volver a 100%.
- Relaciones entre corchetes, en cualquier parte del texto: `[@Aldric hijo de @Bran y @Elsa — adoptado]`, `[%Airu creados por @Eru]`. Se ven sin corchetes y con fondo suave; aparecen en la página de cada tag y en el panel **Relaciones**, un grafo con flechas, nivel 1 o 2 y filtro por relación. Sin límite de nodos: zoom con la rueda o con − / +, arrastrar el fondo, "Ajustar" y ⤢ para ampliar el panel. También desde el menú del tag → "Ver relaciones". Al escribir `[@Aldric hi…` sugiere las relaciones ya usadas.
- Nombre al revés de una relación ("hijo de" ↔ "padre de"): clic derecho sobre la relación en la página del tag, o en Configuración → Tags. Con el mismo nombre de los dos lados es simétrica (↔).
- Sintaxis extendida: varios tags a la izquierda (`[@Melkor y @Ulmo son %Ainur]`), nombre al revés en el texto (`[@Aldric hijo de/padre de @Bran]`, `[@Bran casado con/= @Elsa]` simétrica) y alias rápido `@Eru=Ilúvatar=Único` (se ve al pasar el mouse). Los alias aparecen en el autocompletado y la búsqueda de un alias encuentra también los ítems del tag principal.
- Renombrar un tag en toda la base (clic derecho → "Renombrar en toda la base…"): menciones en todos los documentos, descripción y alias; si ya existe, se unen.
- Al renombrar un documento, los enlaces `[Nombre](treedots://doc/…)` que mostraban el nombre viejo se actualizan.
- Vista previa de "↩ n" con `Ctrl` y el mouse encima, como los adjuntos.
- Paleta de comandos: "Base: …" cambia de base de datos.
- Lista de lenguajes del bloque de código: los últimos usados primero.
- Vista rápida (`Ctrl`+clic en un documento): se puede cambiar el ancho y lo recuerda.
- Aviso con "Deshacer" al ocultar un ícono de la barra lateral o quitar una base de la lista; Escape cierra la ficha del marcador.
- Varias bases de datos (`Ctrl+Alt+O`): lista con nombre, descripción, ítems y tamaño; crear, cambiar, renombrar, mostrar el archivo, quitar de la lista y borrar (va a la carpeta de copias). Tema, idioma, zoom y atajos pasan a la base a la que cambiás. El título de la ventana muestra la base.
- `[[` también enlaza a documentos (📄), y los ítems y documentos que otros enlazan muestran "↩ n" (clic: quién los enlaza).
- Marcadores del mapa: clic muestra su ficha con texto, hijos y enlaces clickeables, "Ir al ítem" y "Copiar enlace al marcador" para unir mapas.
- La imagen de un ítem muestra encima sus marcadores y dibujos (también en la exportación HTML).
- Bloques de código: chip con el lenguaje (se despliega una lista con buscador) y `↓` en la última línea pasa al ítem siguiente o crea uno nuevo; `↑` en la primera va al anterior.
- Barra lateral: los íconos se ordenan arrastrando y se ocultan o muestran con clic derecho ("Orden por defecto" vuelve todo atrás).

### Cambiado
- Los tags, los enlaces y las menciones se buscan en toda la base, sin el tope de 500 resultados (bases grandes).
- "De fábrica" pasa a decir "por defecto".
- La cronología deja de hablar solo de libros: "Fecha en la cronología…", ejemplos como `!!(1810)` o `!!(2024-03-15)` y la sección de Configuración se llama Cronología.
- Los años "a.C." (también BC, v. Chr., av. J.-C.) se ordenan hacia atrás: 300 a.C. va antes que 100 a.C., aunque no haya eras configuradas.
- Índice de Configuración: la sección activa se marca solo con el fondo gris, sin borde azul.

### Corregido
- Windows: el casillero "Crear acceso directo en el escritorio" del instalador ahora sí crea el ícono.
- "1 documentos" en la página del tag.
- Al cambiar a una base vacía, el título de la ventana seguía mostrando la anterior.
- Las copias automáticas de cada base adicional van a su propia subcarpeta, así la rotación de una no borra las copias de otra.
- La búsqueda no distinguía mayúsculas solo en letras sin acento: "ángel" no encontraba "Ángel" ni "úrsula" a "ÚRSULA". Ahora sí, también en las páginas de tag, los enlaces entrantes y el renombrado de tags.

## [1.3.0] - 2026-12-10

### Agregado
- Espejos de ítems: "Copiar como espejo" (`Ctrl+Alt+C`) y "Pegar espejo aquí" (`Ctrl+Alt+V`), también en otro documento. Texto, nota, tilde, checkbox, color y título se comparten; los hijos son de cada lugar. Bullet con anillo, "Otros lugares del espejo…" y "Desvincular espejo". Deshacer vuelve atrás todos los lugares. Mover el ítem a otro documento lo mantiene como espejo; duplicar no.
- Citas estilo Markdown: las líneas que empiezan con `> ` se ven como cita (barra a la izquierda), en ítems y notas, en los dos temas y al exportar.
- Fórmulas matemáticas con KaTeX: `$x^2$` en el texto y `$$…$$` centrada. Los precios como "$100 y $200" no se toman como fórmula. Incluye MathML para lectores de pantalla.
- Accesibilidad: `F6` / `Shift+F6` pasa entre barra lateral, panel, documento y panel derecho; flechas, Enter, F2 y `Shift+F10` en las listas de los paneles; `Shift+F10` abre el menú del ítem; menús y submenús con flechas; Configuración con flechas en el índice; ventanas con el foco adentro y Tab que no se escapa; nombres y roles para NVDA o Narrador (el documento se anuncia como árbol, con plegado y tildes); borde de foco solo con teclado; sin animaciones con "reducir movimiento".
- Comandos nuevos en la paleta: espejos, fecha del libro, mover, duplicar, copiar enlace, ver referencias y "Configurar atajos de teclado".
- La ayuda y la guía de bienvenida explican citas, fórmulas, espejos y el uso con teclado.

### Cambiado
- La fuente por defecto es Source Sans 3; Whitney ya no está en la app.
- Exportación HTML: incluye la fuente (se ve igual en cualquier PC), fechas del libro con su chip, citas, fórmulas y espejos; los enlaces a PDF, mapas y EPUB se ven como texto porque fuera de treedots no abren.

### Corregido
- Punto doble al final de la fecha en el pie de la exportación HTML.

## [1.2.0] - 2026-12-09

### Agregado
- Alias de tags: "+ Otro nombre" en la página de un tag (`@trancos` = `@aragorn`). Se suman en la página, el panel, los relacionados y la cronología.
- "+ nota" en la pestaña Citas del lector de PDF y EPUB: la nota queda como hijo del ítem de la cita y se ve debajo de ella.
- Exportar las citas de un libro (las que se ven, con tus notas) a Markdown o HTML.
- "Actualizar ahora" en el aviso de versión nueva (Windows): baja el instalador desde las Releases de GitHub, cierra la app y lo abre.
- Atajos configurables en Configuración → Atajos, con aviso de choques y "↺" para volver al por defecto.
- Aviso al abrir la base si otra PC la tiene abierta (archivo `<base>.abierta` que se renueva cada minuto y se borra al cerrar).

### Cambiado
- Configuración es una página propia en el área principal: secciones a la izquierda (se marca la que estás viendo), buscador de opciones arriba y "← Volver" o Esc para salir.
- La flechita de los menús "pincel" y "Ver" de las imágenes anotadas ahora se ve bien.
- Documentos enormes: se dibuja primero lo visible y el resto en segundo plano. Con 10.000 ítems, abrir pasa de 1,7 s a 0,5 s y salir del zoom de 1,0 s a 0,2 s.

## [1.1.0] - 2026-12-09

### Agregado
- Buscar dentro del PDF (`Ctrl+F` con el PDF enfocado): contador, anterior/siguiente, distinguir mayúsculas y palabra entera; la coincidencia actual en naranja.
- Pestaña "Citas" en el lector: resaltados ordenados por página, filtro por color, clic para ir al lugar y botón para ir al ítem.
- Lector de EPUB ("Leer y anotar" en el menú del archivo): capítulos con índice, barra de avance, tamaño de letra, recuerda dónde quedaste, búsqueda en todo el libro, citas por capítulo y resaltados que crean un ítem con enlace `treedots://epub/…`.
- Página de cada tag: descripción propia, menciones agrupadas por documento con contexto y página, filtros "Solo citas" / "Solo mis notas" y tags relacionados. `Alt+clic` en un tag filtra el documento como antes.
- Panel de tags dividido en Personas (`@`) y Temas y lugares (`#`).
- Fechas del libro `!!(T.E. 3018)` (también desde el menú del ítem) y Cronología (`Ctrl+Shift+T`, ícono de reloj de arena o clic en la fecha) con filtros por documento y tag; orden de las eras en Configuración → Libros.

### Cambiado
- Rendimiento con documentos grandes (10.000 ítems): abrir 3,3 s → 1,7 s, salir del zoom 2,7 s → 1,0 s, expandir todo 2,8 s → 0,9 s, panel de índice 2,6 s → 0,4 s. Sin quitar nada: el título del punto con las fechas se arma al pasar el mouse.
- Mermaid en el tema oscuro usa tonos azules como en el claro.
- La barra lateral ya no tiene el logo; la guía de bienvenida se crea en el primer inicio y sigue en Comandos.

### Corregido
- Al borrar el último documento sus tags quedaban en el panel.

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
