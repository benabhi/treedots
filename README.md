# treedots

[![Pruebas](https://github.com/benabhi/treedots/actions/workflows/pruebas.yml/badge.svg)](https://github.com/benabhi/treedots/actions/workflows/pruebas.yml)
[![Última versión](https://img.shields.io/github/v/release/benabhi/treedots?label=versi%C3%B3n)](https://github.com/benabhi/treedots/releases/latest)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)

**treedots** es un outliner de escritorio, local y rápido, inspirado en Dynalist. Organiza ideas, notas y tareas en listas que se pueden anidar sin límite y hacer zoom en cualquier ítem. Está escrito en Rust (Tauri 2 + SQLite). Todo funciona sin conexión y sin cuentas: tus datos son un solo archivo en tu PC.

![treedots con un documento de ejemplo](docs/captura-clara.png)

📖 **[Manual de usuario](docs/manual.md):** todo lo que hace la app, con ejemplos y los detalles finos (tags, alias, relaciones, lectores, mapas, búsqueda…).

<details>
<summary>Tema oscuro</summary>

![treedots en tema oscuro](docs/captura-oscura.png)

</details>

## Índice

- [Manual de usuario](docs/manual.md)
- [Características](#características)
- [Descargar](#descargar)
- [Instalación y compilación](#instalación-y-compilación)
- [Uso rápido](#uso-rápido)
- [Atajos de teclado](#atajos-de-teclado)
- [Formato del texto](#formato-del-texto)
- [Tus datos](#tus-datos)
- [Pruebas](#pruebas)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Arquitectura](#arquitectura)
- [Licencia](#licencia)
- [Licencias de terceros](#licencias-de-terceros)

## Características

**Escritura**
- Ítems anidados sin límite, con notas debajo de cada ítem (`Shift+Enter`).
- Checkboxes, listas numeradas, ítems completados y etiquetas de color.
- Fechas con selector (`!` o `Ctrl+D`) y etiquetas por tipo: `@persona`, `#tema`, `&lugar`, `$objeto`, `%grupo`, `?misterio` (configurables).
- Barra de formato al seleccionar texto: negrita, itálica, tachado, resaltado, código y enlace con un clic.
- Anotador por documento (`Ctrl+Shift+N`): una hoja de texto libre que sube desde abajo, encima de los ítems, para borradores e ideas sueltas. Cada documento tiene el suyo y viaja con él. Se puede despegar como ventanita flotante.
- Plantillas: guardá un ítem como plantilla y escribí `/` en un ítem vacío para insertarla.
- Historial por ítem: se guarda una versión al terminar de editar, y `Ctrl+S` guarda una a mano. Se recuperan desde el menú del bullet.
- Espejos: el mismo ítem en varios lugares, aunque sean otros documentos. "Copiar como espejo" (`Ctrl+Alt+C`) y "Pegar espejo aquí" (`Ctrl+Alt+V`); si editás el texto, la nota, el tilde o el color en uno, cambian todos. Los hijos son de cada lugar, así la misma cita puede tener notas distintas en el resumen y en la ficha del personaje. El punto se ve como un anillo, y el menú tiene "Otros lugares del espejo…" y "Desvincular espejo".
- Grupos (`Ctrl+G` / `Ctrl+Shift+G`): varios ítems hermanos se tratan como uno, sin crear un padre. Un corchete redondeado al borde derecho del documento con su nombre arriba; clic en el corchete selecciona el grupo, clic en el nombre cambia el nombre, el color (por grupo), lo bloquea, copia un enlace al grupo o lo agrega a marcadores. Se mueven, se borran y se duplican juntos; `[[` y los filtros `grupos` / `grupo:nombre` los encuentran.
- Bloquear un ítem (no se edita, mueve ni borra por error) o un documento entero (solo lectura, con aviso arriba y candado en el panel).
- Spoilers: un ítem entero tapado con un recuadro hasta hacer clic, o una parte del texto con `||texto||`. "Mostrar todos los spoilers" los revela de una vez.
- Contraseña en un ítem o en un documento: se guardan cifrados (AES-256, clave PBKDF2), no aparecen en búsquedas ni exportaciones y se vuelven a cerrar solos al cambiar de documento. Si olvidás la contraseña no hay forma de recuperarlos.
- Menú del bullet ordenado: arriba colores, títulos y lo más usado; el resto en seis submenús (Ver y plegar, Insertar, Mover y ordenar, Espejo, Proteger y agrupar, Más).

**Libros: PDF y EPUB**
- Elegí "Anotar" en el menú de un PDF: se ve a la derecha y las notas se agregan debajo del ítem que lo tiene.
- Resaltá texto para crear un ítem con la cita y un enlace a la página, o recortá un área con Alt + arrastrar.
- Para anotar una página entera sin marcar texto: "Enlazar página" en la barra (o clic derecho sobre la página → "Enlazar esta página"). Crea un ítem con el enlace y te deja escribiendo la nota. "Copiar enlace a la página" lo copia para pegarlo donde quieras. En EPUB es "Enlazar capítulo".
- Buscar dentro del libro (`Ctrl+F` con el lector enfocado): contador, anterior y siguiente, distinguir mayúsculas y palabra entera. Las coincidencias se marcan en amarillo y la actual en naranja.
- Pestaña "Citas": todos los resaltados ordenados por página (o capítulo), con filtro por color. Un clic lleva al lugar del libro y la flecha al ítem. Con "+ nota" escribís debajo de una cita sin salir del lector, y "Exportar" guarda las citas que se ven (con tus notas) en Markdown o HTML.
- EPUB: elegí "Leer y anotar" en el menú de un `.epub` adjunto. Muestra los capítulos con índice, barra de avance y tamaño de letra, y recuerda dónde dejaste. Al resaltar se crea un ítem con la cita y un enlace al capítulo, igual que en los PDF.

**Personajes, lugares y cronología** (libros, partidas de rol o lo que quieras)
- Página de cada tag: clic en `@Gandalf` o `#Rivendel` abre una página con su descripción (la escribís vos), todas sus menciones agrupadas por documento con su contexto y su página del libro, filtros "Solo citas" y "Solo mis notas", y los tags que aparecen junto a él. `Alt+clic` filtra el documento como antes.
- Tipos de tag por símbolo: `@` Personas, `#` Temas, `&` Lugares, `$` Objetos y dinero, `%` Grupos y facciones, `?` Misterios y preguntas. Cada tipo tiene su color en el texto y su sección plegable en el panel de tags. En Configuración → Tags cambiás símbolo, nombre y color, agregás o quitás tipos. Un tag es el símbolo seguido de una letra, así "50%" o "$100" siguen siendo texto (y `$x$` sigue siendo fórmula).
- Descripción de cada tag (clic derecho sobre el tag → "Agregar descripción…", o en su página): se ve al pasar el mouse y debajo del nombre en el panel.
- Relaciones: se escriben entre corchetes en cualquier parte del texto: `supimos que [@Aldric hijo de @Bran y @Elsa — adoptado] y nadie lo sabía`, `[%Airu creados por @Eru]`. En el texto se ven sin los corchetes, con un fondo suave; una frase sin corchetes nunca es relación. Aparecen en la página de los dos tags y en el panel **Relaciones**, un grafo con flechas (nivel 1 o 2, filtro por relación, sin límite de nodos: rueda del mouse para acercar, arrastrá el fondo para moverte, "Ajustar" para ver todo y ⤢ para que el grafo ocupe todo el lugar del documento). Escribiendo `[@Aldric hi…` te sugiere las relaciones que ya usaste.
- Nombre al revés: en la página de @Bran, clic derecho sobre "← hijo de" y escribí "padre de": desde entonces se lee "padre de @Aldric" (en todas las relaciones "hijo de"). Si los dos nombres son iguales ("casado con") la relación es simétrica (↔). La lista completa está en Configuración → Tags → Relaciones al revés.
- Renombrar un tag en toda la base: clic derecho sobre el tag → "Renombrar en toda la base…". Cambia las menciones en todos los documentos, la descripción y los alias; si el nombre nuevo ya existe, ofrece unirlos.
- Alias: en la página de `@aragorn`, "+ Otro nombre" agrega `@trancos`; desde ahí cuentan como la misma persona (menciones, panel, relacionados y cronología).
- Sintaxis extendida de relaciones: varios a la izquierda (`[@Melkor y @Ulmo son %Ainur]` o `[@Melkor, @Ulmo son %Ainur]`, una relación por cada uno), nombre al revés en el mismo texto (`[@Aldric hijo de/padre de @Bran]`, vale para todas las "hijo de"; `[@Bran casado con/= @Elsa]` es simétrica). La parte `/padre de` se ve al pasar el mouse.
- Alias rápido: `@Eru=Ilúvatar` se lee "@Eru" (el `=Ilúvatar` aparece en gris al pasar el mouse y completo al editar) y desde ahí `@ilúvatar` cuenta como `@eru`. Varios se encadenan: `@Eru=Ilúvatar=Único`. Vale en mayúscula o minúscula (`@eru=iluvatar`). Al escribir `@Ilú…` el autocompletado sugiere `@eru`, y buscar `@ilúvatar` encuentra también los ítems de `@eru`. Si borrás el texto, el alias deja de existir.
- Fechas de la cronología: `!!(1810)`, `!!(2024-03-15)`, `!!(300 a.C.)` o `!!(T.E. 3018)` (o una era sola, `!!(Primera Edad)`) se ven como un chip ⌛ (también desde el menú del ítem → "Fecha en la cronología…"). Sirven para historia, proyectos, biografías o libros.
- Cronología (`Ctrl+Shift+T`, el reloj de arena de la barra lateral, o clic en un chip): todas las fechas de todos los documentos en una línea de tiempo, con filtros por documento y por tag. Los años "a.C." (o BC, v. Chr., av. J.-C.) cuentan hacia atrás. Si usás eras propias (por ejemplo `E.A., S.E., T.E., C.E.`), su orden se define en Configuración → Cronología. Sin eras, ordena por número.

**Imágenes anotadas y mapas**
- Elegí "Anotar imagen" en el menú del ítem: la imagen se abre a la derecha con zoom y arrastre.
- Marcadores 📍: doble clic pone uno. Cada marcador es un ítem hijo de la imagen, con su nombre y su capa dentro del enlace, así podés escribir y mover el ítem sin cambiarlos. Su color es el color del ítem.
- Clic en un marcador: su ficha, con su texto, sus hijos y sus enlaces (a otro ítem, a un documento, a la web o a otro marcador), más "Ir al ítem", "Copiar enlace al marcador", color, nombre y capa. Pegando ese enlace en otro marcador unís mapas: el clic abre la otra imagen en ese punto.
- La imagen del ítem muestra encima sus marcadores y dibujos, sin abrir el anotador (también en la exportación HTML).
- Barra de opciones: buscar marcadores (también en sus notas), filtrar por color, capas para mostrar u ocultar y elegir dónde caen los pines nuevos, nombres y lista.
- Dibujos y textos encima de la imagen: lápiz, flecha, línea, rectángulo, elipse y texto, con 7 colores y 3 grosores. Las flechas y líneas se curvan arrastrando el puntito del medio, y se estiran o cambian de tamaño desde sus puntas y esquinas. El texto se escribe directo sobre la imagen. Con una escala ("esta línea = 10 km") las líneas muestran su largo. Las capas agrupan pines y dibujos. Se eligen, se mueven, se borran con `Supr` y se deshacen con `Ctrl+Z`. No crean ítems.
- El botón "PNG" (disquete) agrega debajo del ítem una copia de la imagen con los dibujos.
- La barra entra en una sola fila: herramientas, un botón de pincel con color y grosor, lupa, Capas y un menú "Ver" (nombres, dibujos, lista y filtro por color).

**Navegación**
- Zoom infinito: entrá en cualquier ítem y trabajá solo con esa rama.
- `[[` enlaza a otro ítem o a un documento entero (📄). Un ítem o documento que otros enlazan muestra "↩ 3" al final; clic: quién lo enlaza; `Ctrl` con el mouse encima: vista previa. Al renombrar un documento, los enlaces que mostraban su nombre se actualizan solos.
- Barra lateral a tu gusto: arrastrá los íconos para ordenarlos y con clic derecho mostrá u ocultá cada uno (lo oculto sigue con su atajo y en la paleta).
- Documentos enormes: se dibuja primero lo que se ve y el resto enseguida, en segundo plano (10.000 ítems abren en medio segundo).
- Panel de archivos con carpetas, panel de marcadores (los ítems marcados muestran una estrella en lugar del punto) e índice de títulos del documento.
- Vista rápida: `Ctrl+clic` sobre un documento o un enlace lo abre en un panel lateral, de solo lectura.
- Enlaces entre ítems con `[[`, búsqueda en el documento y en todos los documentos.
- Búsqueda con filtros (`pendiente`, `color:azul`, `fecha:semana`, `editado:mes`, `doc:novela`, `TODO`, `parahacer`, `relaciones`, `rel:hijo`, `crono`, `citas`, `-palabra`, `"frase"`) y búsquedas guardadas en el panel de marcadores.
- Paleta de comandos (`Ctrl+Shift+P`) para llegar a cualquier acción sin el mouse.

**Contenido enriquecido**
- Markdown: títulos, negrita, itálica, tachado, ==resaltado==, código, enlaces y citas (`> `).
- Fórmulas matemáticas con [KaTeX](https://katex.org): `$E=mc^2$` en el texto y `$$…$$` centrada. Los precios como "$100 y $200" no se confunden con fórmulas.
- Bloques de código con resaltado de sintaxis y un editor propio para pegar código cómodo.
- Diagramas Mermaid dentro de bloques ` ```mermaid ` (en tonos azules, tanto en el tema claro como en el oscuro).
- Imágenes, audio, video, PDF y cualquier archivo adjunto, guardados dentro de la base de datos.
- Vista previa de un adjunto al pasar el mouse con `Ctrl` apretado.

**Productividad**
- Panel de tareas (`Ctrl+Shift+K`): "Para hacer" (ítems que empiezan con `TODO`, `IDEA` o `PENDIENTE`, palabras configurables) y tareas con checkbox (pendientes, con fecha, hechas y vencidas) de todos los documentos, con filtro y contador. `[] ` al principio de un ítem le pone checkbox.
- Diario: `Ctrl+Shift+J` abre la entrada de hoy, ordenada por año y mes.
- Captura rápida global: `Ctrl+Alt+Espacio` desde cualquier programa guarda una idea en "Bandeja de entrada".
- Barra de estado útil: ruta del zoom, palabras de la selección, tareas completadas, última copia y anotador (clic derecho para elegir qué se ve).
- Modo foco (`F11`): oculta todo menos el texto y atenúa los ítems que no estás editando.
- Hilo de bullets: una línea marca el camino desde la raíz hasta el ítem activo (se puede apagar).
- Pasar un ítem a un documento nuevo, dejando un enlace en su lugar.

**Seguridad de los datos**
- Copias de seguridad automáticas una vez por día, con cantidad de copias a conservar configurable.
- Exportación a Markdown, texto, OPML y JSON, impresión o guardado como PDF, y HTML interactivo de solo lectura: se puede entrar en los puntos, colapsar ramas, ver y descargar los adjuntos.
- Importación de OPML, Markdown y texto (sirve para traer exportaciones de Dynalist).
- Aviso cuando hay una versión nueva en GitHub (se puede desactivar). En Windows, "Actualizar ahora" baja el instalador, cierra la app y lo instala.
- Aviso si la base está abierta en otra PC: útil si la guardás en Dropbox, Drive o similar y la usás en dos máquinas (al lado de la base queda un archivo `.abierta` mientras está en uso).
- Cifrado opcional de toda la base con contraseña (SQLCipher), apagado por defecto. Si se olvida la contraseña, los datos no se pueden recuperar.

**Atajos**
- Las acciones generales (paneles, comandos, diario, cronología, anotador, foco, tema, buscar…) se pueden cambiar en Configuración → Atajos. Si elegís una combinación que ya usa otra cosa, avisa. "↺" vuelve al por defecto.

**Accesibilidad**
- Todo con teclado: `F6` pasa entre la barra lateral, el panel, el documento y el panel derecho; en los paneles se usan las flechas, Enter, F2 y `Shift+F10`; `Shift+F10` abre el menú del ítem y los menús se recorren con flechas.
- Lectores de pantalla (NVDA, Narrador): el documento se anuncia como un árbol con plegado y tildes, los botones tienen nombre y los avisos se leen solos. Las fórmulas incluyen MathML.
- Con "reducir movimiento" activado en el sistema no hay animaciones.

**Configuración**
- Es una página propia (`Ctrl+,`): secciones a la izquierda y un buscador de opciones arriba.

**Apariencia**
- Tema claro y oscuro, zoom de la interfaz (`Ctrl +` / `Ctrl -` / `Ctrl+0`); si no está en 100%, la barra de estado lo muestra (clic para volver a 100%).
- Fuente por defecto Source Sans 3, y otras 12 incluidas para elegir en Configuración: sans serif (Inter, Open Sans, Roboto, Lato…) y serif (Tinos, Merriweather, Lora, Libre Baskerville…).
- Corrector ortográfico mientras editás (se puede desactivar).
- Interfaz en inglés, español, portugués, alemán, francés e italiano. Por defecto usa el idioma del sistema.
- Guía de bienvenida: se crea sola la primera vez que se abre el programa (si la borrás, no vuelve; queda en Comandos → "Guía de bienvenida").

## Descargar

Los instaladores de cada versión están en [Releases](https://github.com/benabhi/treedots/releases/latest):

| Sistema | Archivo |
|---|---|
| Windows 10 y 11 | `treedots_x.y.z_x64-setup.exe` |
| Debian, Ubuntu y derivados | `treedots_x.y.z_amd64.deb` |
| Cualquier Linux | `treedots_x.y.z_amd64.AppImage` |

La app avisa sola cuando hay una versión nueva (se puede desactivar en Configuración). Para actualizar alcanza con instalar la versión nueva encima: tus datos no se tocan.

## Instalación y compilación

treedots se compila desde el código fuente con Rust. Funciona en **Windows** y en **Linux** (y también debería compilar en macOS, aunque no está probado). No hace falta Node ni npm: la interfaz es HTML, CSS y JavaScript sin paso de compilación.

### Windows

**Requisitos**

| Herramienta | Notas |
|---|---|
| [Rust](https://rustup.rs) 1.92 o más nuevo | Si ya lo tenés: `rustup update` |
| Microsoft C++ Build Tools | Lo ofrece rustup al instalar; elegí "Desarrollo para el escritorio con C++" |
| WebView2 | Ya viene con Windows 10 y 11 |
| [Strawberry Perl](https://strawberryperl.com) | Lo necesita OpenSSL, que se compila para el cifrado opcional |

**Compilar y ejecutar**

```powershell
cd src-tauri
cargo run --release
```

La primera compilación tarda unos minutos; las siguientes son mucho más rápidas. El ejecutable queda en `src-tauri\target\release\treedots.exe` y se puede usar tal cual, sin instalar.

**Generar el instalador**

```powershell
cargo install tauri-cli --version "^2"
cd src-tauri
cargo tauri build
```

El instalador queda en `src-tauri\target\release\bundle\nsis\`.

**Instalador firmado**

Sin firma, Windows muestra una advertencia de SmartScreen al instalar. El script `scripts\firmar.ps1` compila el instalador firmado:

```powershell
.\scripts\firmar.ps1                         # crea un certificado de prueba y firma con él
.\scripts\firmar.ps1 -Thumbprint <huella>    # firma con un certificado real instalado en Windows
```

El certificado de prueba sirve para comprobar que la firma funciona. Para que SmartScreen deje de advertir hace falta un certificado de una autoridad reconocida, como [Azure Trusted Signing](https://learn.microsoft.com/azure/trusted-signing/) o un certificado de firma de código OV/EV. Una vez instalado en Windows, se pasa su huella con `-Thumbprint`.

### Linux

**Requisitos** (Debian, Ubuntu y derivados)

```bash
sudo apt update
sudo apt install build-essential curl wget file libssl-dev libxdo-dev \
  libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

En Fedora: `sudo dnf install webkit2gtk4.1-devel openssl-devel libxdo-devel libappindicator-gtk3-devel librsvg2-devel` y el grupo "C Development Tools and Libraries". En Arch: `sudo pacman -S webkit2gtk-4.1 base-devel openssl xdotool libappindicator-gtk3 librsvg`.

**Compilar y ejecutar**

```bash
cd src-tauri
cargo run --release
```

El ejecutable queda en `src-tauri/target/release/treedots`.

**Generar paquetes**

```bash
cargo install tauri-cli --version "^2"
cd src-tauri
cargo tauri build --bundles deb,appimage
```

Los paquetes quedan en `src-tauri/target/release/bundle/deb/` y `.../appimage/`. En Linux no hace falta firmar.

Nota: en Linux la captura rápida global (`Ctrl+Alt+Espacio`) funciona en X11; en Wayland depende del escritorio y puede no estar disponible.

### Probar solo la interfaz en el navegador

```bash
cd ui
python -m http.server 8765
```

Abrí http://localhost:8765. En este modo los datos se guardan en el `localStorage` del navegador y no se toca ninguna base de datos real.

## Uso rápido

1. Creá un documento desde el panel de archivos.
2. Escribí y usá `Enter` para un ítem nuevo, `Tab` y `Shift+Tab` para anidar.
3. Hacé clic en un bullet para entrar en ese ítem (zoom); si tiene hijos, el clic lo colapsa o expande.
4. Abrí el menú del bullet para más opciones: color, historial, plantilla, mover, pasar a documento nuevo.
5. `Ctrl+/` muestra la ayuda con todos los atajos y el formato.

## Atajos de teclado

Los de la parte general se pueden cambiar en Configuración → Atajos.

| Acción | Atajo |
|---|---|
| Nuevo ítem / nota del ítem | `Enter` / `Shift+Enter` |
| Indentar / desindentar | `Tab` / `Shift+Tab` |
| Completar ítem | `Ctrl+Enter` |
| Expandir o colapsar | `Ctrl+.` (todo: `Ctrl+Shift+.`) |
| Zoom / salir del zoom | `Ctrl+]` / `Ctrl+[` |
| Bases de datos | `Ctrl+Alt+O` |
| Salir de un bloque de código | `↓` en la última línea (o `Esc`) |
| Subir / bajar ítem | `Ctrl+↑` / `Ctrl+↓` |
| Mover ítem a… | `Ctrl+Shift+M` |
| Checkbox / lista numerada | `Ctrl+Shift+C` / `Ctrl+Shift+X` |
| Cambiar título (H1 a H3) / color | `Ctrl+Shift+H` / `Ctrl+Shift+L` |
| Negrita / itálica / resaltado / código | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` / ``Ctrl+` `` |
| Enlace / fecha | `Ctrl+K` / `Ctrl+D` |
| Buscar en el documento / en todo | `Ctrl+F` / `Ctrl+Shift+O` |
| Buscar marcadores en una imagen anotada | `Ctrl+F` (con la imagen enfocada) |
| Herramientas de dibujo | `V` `M` `T` `P` `A` `L` `R` `E` |
| Abrir documento | `Ctrl+O` |
| Paleta de comandos | `Ctrl+Shift+P` (o `Ctrl+K` fuera del editor) |
| Diario de hoy | `Ctrl+Shift+J` |
| Cronología | `Ctrl+Shift+T` |
| Buscar dentro del PDF o EPUB | `Ctrl+F` (con el lector enfocado) |
| Anotador del documento | `Ctrl+Shift+N` |
| Captura rápida (global) | `Ctrl+Alt+Espacio` |
| Modo foco | `F11` |
| Índice del documento | `Ctrl+Shift+I` |
| Panel de tareas | `Ctrl+Shift+K` |
| Panel de archivos / marcadores | `Ctrl+Shift+F` / `Ctrl+Shift+B` |
| Vista rápida lateral | `Ctrl+clic` |
| Configuración / ayuda | `Ctrl+,` / `Ctrl+/` |
| Deshacer / rehacer | `Ctrl+Z` / `Ctrl+Y` |
| Guardar versión del ítem | `Ctrl+S` |
| Copiar como espejo / pegar espejo | `Ctrl+Alt+C` / `Ctrl+Alt+V` |
| Agrupar los ítems seleccionados / desagrupar | `Ctrl+G` / `Ctrl+Shift+G` |
| Pasar entre barra, panel y documento | `F6` / `Shift+F6` |
| Menú del ítem o del documento | `Shift+F10` |

## Formato del texto

| Escribís | Ves |
|---|---|
| `**negrita**`, `*itálica*`, `~~tachado~~` | **negrita**, *itálica*, ~~tachado~~ |
| `==resaltado==` | texto resaltado |
| `` `código` `` | `código` |
| ` ```rust ` + `Enter` | editor de código con resaltado |
| ` ```mermaid ` | diagrama |
| `# Título`, `## Título`, `### Título` | títulos de tres tamaños |
| `> texto` | cita (barra a la izquierda) |
| `$x^2$`, `$$\frac{1}{3}$$` | fórmula en el texto o centrada (KaTeX) |
| `[texto](https://…)` | enlace |
| `[[` | enlace a otro ítem |
| `!(2026-12-08)` | fecha |
| `@persona`, `#tema`, `&lugar`, `$objeto`, `%grupo`, `?misterio` | etiquetas por tipo (clic: su página; clic derecho: menú) |
| `!!(1810)`, `!!(300 a.C.)` | fecha para la cronología |
| `![nombre](archivo)` | archivo visible en la app (imagen, audio, video, PDF) |
| `[nombre](archivo)` | adjunto para abrir o guardar |

Pegar o soltar un archivo en un ítem lo guarda dentro de la base de datos.

## Tus datos

- **Un solo archivo:** todo vive en `%APPDATA%\treedots\treedots.db` en Windows o `~/.local/share/treedots/treedots.db` en Linux (SQLite), archivos adjuntos incluidos. Para llevarlo a otra PC alcanza con copiar ese archivo.
- **Modo portable:** si creás una carpeta `treedots-data` al lado de `treedots.exe`, los datos se guardan ahí.
- **Copias automáticas:** una por día en la carpeta `copias`, junto a la base de datos (o la carpeta que elijas en Configuración), conservando las últimas 10 por defecto.
- **Historial:** cada vez que terminás de editar un ítem se guarda cómo estaba antes, y con Ctrl+S guardás la versión actual cuando quieras (hasta 50 versiones por ítem).
- **Varias bases de datos** (`Ctrl+Alt+O` o el ícono de base de datos → "Bases de datos…"): por ejemplo una para libros y otra para partidas de rol. Cada una es un solo archivo `.db` con su nombre y descripción adentro; la lista muestra cuántos ítems tiene y cuánto pesa. Se crean, se cambian, se renombran, se muestran en la carpeta, se quitan de la lista o se borran (el archivo va a la carpeta de copias, por si te arrepentís). Cada base tiene sus documentos, tags y plantillas; el tema, el idioma, el zoom y los atajos te siguen al cambiar. El título de la ventana dice cuál está abierta, y desde la paleta de comandos (`Ctrl+K`) escribís "Base: …" para cambiar sin abrir la lista. Cada base recuerda su último documento y guarda sus copias automáticas en su propia subcarpeta.
- **Desde la barra izquierda** (ícono de base de datos): guardar una copia, copia completa en JSON y restaurarla, exportar e importar documentos.
- Los archivos adjuntos que ya no usa ningún ítem se borran solos al abrir la base.
- **Cifrado (opcional):** Configuración → Seguridad → Cifrar. La base y las copias nuevas quedan cifradas; las exportaciones (JSON, Markdown, OPML) no.
- **HTML con contraseña:** "Exportar a HTML con contraseña…" cifra el archivo con una contraseña nueva, para pasárselo a alguien sin darle la tuya. Se abre en cualquier navegador.
- **Empezar de cero:** "Borrar todos los datos…" en el menú de datos deja treedots como recién instalado. Hay que escribir una palabra para confirmar, y antes se guarda una copia completa (`antes-de-borrar-….db`) en la carpeta de copias.

## Pruebas

```powershell
# Pruebas de Rust (base de datos, exportación, historial, copias)
cd src-tauri
cargo test --lib

# Batería de 139 pruebas de la interfaz (maneja Chrome o Edge en modo navegador)
pip install playwright pillow reportlab
python tests/e2e/run.py              # todas
python tests/e2e/run.py diario zoom  # solo las que contienen esas palabras
python tests/e2e/run.py --headed     # mirando el navegador
```

Para medir el rendimiento con un documento grande (10.000 ítems por defecto):

```powershell
python tests/perf/rendimiento.py          # o, por ejemplo, rendimiento.py 20000
```

Resultado de referencia con 10.000 ítems: abrir el documento tarda medio segundo; escribir, crear, indentar y mover ítems responde en menos de 0,1 s; buscar, unos 0,3 s.

GitHub ejecuta las pruebas en cada cambio, y al subir una etiqueta de versión (`git tag v1.0.1 && git push origin v1.0.1`) compila los instaladores de Windows y Linux y los publica en Releases.

Las pruebas de la interfaz usan el modo navegador, así que nunca tocan tu base de datos. Si alguna falla, la captura de pantalla queda en `tests/e2e/fallas/`.

## Estructura del proyecto

```
treedots/
├── .github/workflows/    Pruebas automáticas y publicación de versiones
├── docs/                 Manual de usuario y capturas
├── scripts/firmar.ps1    Firma del instalador de Windows
├── src-tauri/            Backend en Rust
│   ├── src/lib.rs        Comandos de Tauri, ventana, atajo global
│   ├── src/db.rs         Base SQLite: documentos, ítems, archivos, historial, copias
│   ├── src/export.rs     Exportar e importar (Markdown, texto, OPML, JSON)
│   ├── src/openlock.rs   Aviso de base abierta en otra PC
│   └── src/model.rs      Tipos compartidos
├── ui/                   Interfaz (HTML, CSS y JS sin compilar)
│   ├── index.html
│   ├── css/app.css
│   ├── js/app.js         Paneles, ajustes, atajos globales
│   ├── js/outline.js     Editor del outline
│   ├── js/features.js    Paleta, copias, historial, foco, plantillas, diario, captura, HTML/PDF
│   ├── js/pdf.js         Visor y anotación de PDFs
│   ├── js/epub.js        Lector y anotación de EPUB
│   ├── js/reader.js      Búsqueda y lista de citas de los lectores
│   ├── js/tagpage.js     Página de cada tag
│   ├── js/tasks.js       Panel de tareas y "Para hacer"
│   ├── js/relations.js   Relaciones entre tags y panel con el grafo
│   ├── js/annoverlay.js  Marcadores y dibujos sobre la imagen del ítem
│   ├── js/chrono.js      Fechas del libro y cronología
│   ├── js/keys.js        Atajos configurables
│   ├── js/mirror.js      Espejos de ítems
│   ├── js/protect.js     Grupos, bloqueo, spoilers y contraseñas
│   ├── js/a11y.js        Teclado y lector de pantalla
│   ├── js/map.js         Imágenes anotadas: zoom, marcadores, capas y filtros
│   ├── js/draw.js        Dibujos y textos sobre imágenes
│   ├── js/scratch.js     Anotador de cada documento
│   ├── js/search.js      Filtros de búsqueda
│   ├── js/security.js    Cifrado: desbloqueo y contraseña
│   ├── js/i18n.js        Idiomas (los textos traducidos están en js/locales/)
│   ├── js/api.js         Puente con Rust (y versión simulada para el navegador)
│   ├── fonts/            Source Sans 3 y fuentes extra (extra/)
│   └── vendor/           highlight.js, Mermaid, KaTeX y PDF.js
├── tests/e2e/run.py      Pruebas automáticas de la interfaz
└── tests/perf/           Prueba de rendimiento con documentos grandes
```

## Arquitectura

- **Backend:** Rust con Tauri 2. La base es un único archivo SQLite (rusqlite, con SQLCipher para el cifrado opcional); los adjuntos se guardan como blobs y se sirven a la interfaz con un protocolo propio que admite pedidos por rango (para audio y video).
- **Interfaz:** HTML, CSS y JavaScript con módulos ES, sin frameworks ni paso de compilación. Usa el WebView del sistema, por eso el ejecutable pesa pocos MB.
- **Guardado:** los cambios se agrupan y se envían a Rust en lotes; el historial y las copias se manejan del lado de Rust.
- **Modo navegador:** `api.js` detecta si corre fuera de Tauri y usa una versión simulada guardada en `localStorage`, que es la que usan las pruebas.

## Licencia

treedots se distribuye bajo la [licencia MIT](LICENSE). Los cambios de cada versión están en el [CHANGELOG](CHANGELOG.md).

## Licencias de terceros

- **Source Sans 3** (SIL Open Font License) en `ui/fonts/`.
- **Inter, Open Sans, Roboto, Lato, Tinos, Source Serif 4, Merriweather, Lora y Libre Baskerville** (SIL Open Font License, vía Fontsource) en `ui/fonts/extra/`, con sus licencias.
- **highlight.js** (BSD-3) en `ui/vendor/`.
- **Mermaid** (MIT) en `ui/vendor/`.
- **KaTeX** (MIT) en `ui/vendor/katex/`, con su licencia y sus fuentes.
- **PDF.js** (Apache-2.0) en `ui/vendor/pdfjs/`, con su licencia.
- **SQLCipher** (BSD) y **OpenSSL** (Apache-2.0), compilados dentro del ejecutable para el cifrado opcional.
- **Tauri** y **rusqlite** (MIT / Apache-2.0).

