# Manual de usuario de treedots

Este manual explica todo lo que hace treedots, con los detalles que no entran en el README: qué se escribe, dónde aparece y qué pasa en los casos raros. Si buscás algo puntual, usá el índice o `Ctrl+F` en esta página.

> Los atajos están escritos para Windows y Linux. En macOS, `Ctrl` es `⌘`.

## Índice

1. [Lo básico](#1-lo-básico)
2. [Ítems: escribir, mover y dar formato](#2-ítems-escribir-mover-y-dar-formato)
3. [El menú del bullet](#3-el-menú-del-bullet)
4. [Documentos, carpetas y navegación](#4-documentos-carpetas-y-navegación)
5. [Enlaces entre ítems y documentos](#5-enlaces-entre-ítems-y-documentos)
6. [Tags](#6-tags)
7. [Alias: varios nombres para lo mismo](#7-alias-varios-nombres-para-lo-mismo)
8. [Relaciones entre tags](#8-relaciones-entre-tags)
9. [El grafo de relaciones](#9-el-grafo-de-relaciones)
10. [Fechas y cronología](#10-fechas-y-cronología)
11. [Libros: PDF y EPUB](#11-libros-pdf-y-epub)
12. [Imágenes anotadas y mapas](#12-imágenes-anotadas-y-mapas)
13. [Archivos, imágenes, audio y video](#13-archivos-imágenes-audio-y-video)
14. [Búsqueda](#14-búsqueda)
15. [Productividad](#15-productividad)
16. [Espejos](#16-espejos)
17. [Historial, deshacer y copias](#17-historial-deshacer-y-copias)
18. [Varias bases de datos](#18-varias-bases-de-datos)
19. [Exportar, importar y llevar tus datos](#19-exportar-importar-y-llevar-tus-datos)
20. [Configuración](#20-configuración)
21. [Teclado y accesibilidad](#21-teclado-y-accesibilidad)
22. [Preguntas frecuentes y casos raros](#22-preguntas-frecuentes-y-casos-raros)
23. [Hoja de referencia rápida](#23-hoja-de-referencia-rápida)
24. [Grupos, bloqueo, spoilers y contraseñas](#24-grupos-bloqueo-spoilers-y-contraseñas)

---

## 1. Lo básico

treedots es un **outliner**: todo es una lista de ítems (los puntos, o *bullets*) que se pueden anidar sin límite. Cada ítem puede tener hijos, una nota, un color, un tilde y archivos.

**La pantalla**
- **Barra lateral izquierda (ribbon):** arriba los paneles (archivos, marcadores, tags, índice, cronología, búsqueda, relaciones…), abajo ayuda, datos, tema y configuración. Arrastrá los íconos para ordenarlos y hacé clic derecho para ocultar los que no uses (siguen funcionando con su atajo y desde la paleta).
- **Panel:** se abre al lado de la barra, con el contenido del ícono elegido. `Ctrl+Shift+F` abre archivos y `Ctrl+Shift+B` abre marcadores.
- **Documento:** el centro, donde escribís.
- **Panel derecho:** ahí se abren el lector de PDF o EPUB, las imágenes anotadas, el grafo y la vista rápida.
- **Barra de estado (abajo):** ruta del zoom, palabras, tareas, última copia, zoom de la ventana y anotador. Con clic derecho elegís qué partes se ven.

**Primeros pasos**
1. Creá un documento con el `+` del panel de archivos.
2. Escribí. `Enter` crea un ítem nuevo; `Tab` lo mete adentro del de arriba y `Shift+Tab` lo saca.
3. Clic en un bullet: si tiene hijos, los pliega o despliega; si no tiene, entra en él (zoom).
4. `Ctrl+/` muestra la ayuda con los disparadores, el formato y los atajos.

La primera vez que abrís el programa se crea la **Guía de bienvenida**, un documento con ejemplos de todo. Si la borrás no vuelve sola; la recuperás desde la paleta (`Ctrl+Shift+P`) → "Guía de bienvenida".

---

## 2. Ítems: escribir, mover y dar formato

### Escribir
| Acción | Cómo |
|---|---|
| Ítem nuevo | `Enter` |
| Nota del ítem (texto más chico debajo) | `Shift+Enter` |
| Indentar / desindentar | `Tab` / `Shift+Tab` |
| Subir / bajar el ítem | `Ctrl+↑` / `Ctrl+↓` |
| Marcar como completado | `Ctrl+Enter` |
| Checkbox / lista numerada | `Ctrl+Shift+C` (o `[] ` al principio del ítem) / `Ctrl+Shift+X` |
| Título H1, H2, H3 | `Ctrl+Shift+H` (va rotando) o `# `, `## `, `### ` al principio |
| Color del ítem | `Ctrl+Shift+L` (6 colores) |
| Borrar ítem vacío | `Backspace` |

Los ítems completados se ven tachados. En Configuración → Apariencia podés ocultarlos.

### Formato del texto
Al seleccionar texto aparece una **barra de formato** (se puede apagar en Configuración → Edición). También podés escribir el formato a mano:

| Escribís | Resultado |
|---|---|
| `**negrita**` (`Ctrl+B`) | **negrita** |
| `*itálica*` (`Ctrl+I`) | *itálica* |
| `~~tachado~~` | ~~tachado~~ |
| `==resaltado==` (`Ctrl+U`) | texto resaltado |
| `` `código` `` (`` Ctrl+` ``) | `código` |
| `[texto](https://…)` (`Ctrl+K`) | enlace |
| `> texto` | cita, con una barra a la izquierda |
| `$x^2$` | fórmula dentro del texto (KaTeX) |
| `$$\frac{1}{3}$$` | fórmula centrada |

Mientras editás ves el texto tal cual lo escribiste; al salir del ítem se ve con formato.

**Detalles**
- "$100 y $200" no se toma como fórmula: hace falta que el `$` esté pegado a la fórmula.
- `$x$` tampoco es un tag, aunque `$` sea el símbolo de los objetos: un tag necesita una letra después del símbolo y no puede terminar en `$`.

### Bloques de código
Escribí ` ```python ` (o cualquier lenguaje) y `Enter`: el ítem pasa a ser un editor de código con resaltado de sintaxis.
- El chip con el nombre del lenguaje (arriba a la derecha) abre una lista para cambiarlo. Los lenguajes que usaste hace poco salen primero.
- Para salir del bloque: `↓` en la última línea, o `Esc`.
- ` ```mermaid ` dibuja diagramas (flujos, secuencias, Gantt…).

### Plantillas
1. Menú del bullet → "Guardar como plantilla". Se guardan el ítem y sus hijos.
2. En un ítem vacío escribí `/` y elegí la plantilla de la lista.

Las plantillas se ven y se borran en Configuración → Plantillas. Cada base de datos tiene las suyas.

---

## 3. El menú del bullet

Clic en el ícono ☰ a la izquierda del bullet (al pasar el mouse) o `Shift+F10` con el teclado. Arriba están los colores y los títulos H1–H3, después lo más usado y al final seis submenús con todo lo demás:

- **Arriba:** colores, H1/H2/H3, **Zoom** (`Ctrl+]`), **Agregar o editar nota**, **Expandir / Colapsar**, **Copiar enlace al ítem**, **Agregar a marcadores**, **Anotar imagen** (si el ítem tiene una imagen) y **Eliminar**.
- **Ver y plegar ▸** "Colapsar todo", "Expandir hasta nivel…", "Colapsar hermanos" y "Mostrar todos los spoilers".
- **Insertar ▸** archivo, video o audio desde enlace, fecha en la cronología, checkbox (y checkbox a los hijos), marcar como completado y numerar hijos.
- **Mover y ordenar ▸** Mover a… (`Ctrl+Shift+M`), Indentar, Desindentar, Duplicar, Pasar a documento nuevo y Ordenar ▸ (A → Z, Z → A, por fecha, completados al final).
- **Espejo ▸** copiar, pegar, otros lugares y desvincular: ver [Espejos](#16-espejos).
- **Proteger y agrupar ▸** agrupar / desagrupar, bloquear, spoiler y contraseña: ver [Grupos, bloqueo, spoilers y contraseñas](#24-grupos-bloqueo-spoilers-y-contraseñas).
- **Más ▸** Historial…, Ver referencias, Guardar como plantilla, Buscar y reemplazar…, Eliminar ítems completados y Exportar… (solo esa rama).

Los atajos son los mismos de siempre; los submenús se abren pasando el mouse o con `→` en el teclado (`←` vuelve).

---

## 4. Documentos, carpetas y navegación

- **Panel de archivos:** documentos y carpetas. Se arrastran para ordenarlos, y con clic derecho aparecen las opciones de cada documento.
- **Zoom:** entrá en cualquier ítem para trabajar solo con esa rama. Arriba se ve la ruta (*breadcrumb*) para volver.
- **Índice** (`Ctrl+Shift+I`): los títulos `#`, `##` y `###` del documento. Clic para ir a cada uno.
- **Vista rápida:** `Ctrl+clic` sobre un documento del panel o sobre un enlace lo abre a la derecha, de solo lectura, sin dejar lo que estás haciendo. El ancho se recuerda.
- **Abrir documento** (`Ctrl+O`): buscador de documentos por nombre.
- **Hilo de bullets:** una línea gris marca el camino desde los padres hasta el ítem activo (Configuración → Edición).
- **Documentos muy grandes:** se dibuja primero lo que se ve y el resto enseguida. 10.000 ítems abren en medio segundo.

Al borrar un documento se borran también sus tags del panel (si no aparecen en otro lado).

---

## 5. Enlaces entre ítems y documentos

### Crear un enlace
Escribí `[[` y parte del texto: aparece una lista con documentos (📄) primero y después ítems de todos los documentos. Elegí uno con `Enter`.
- A un ítem: `[texto](treedots://item/…)`.
- A un documento entero: `[Título](treedots://doc/…)`.
- Menú del bullet → "Copiar enlace al ítem" para pegarlo a mano.

### Enlaces entrantes ("↩ n")
Un ítem o documento que otros enlazan muestra **↩ 3** al final.
- **Clic:** la lista de quién lo enlaza.
- **`Ctrl` con el mouse encima:** vista previa sin hacer clic, igual que con los adjuntos.

### Renombrar un documento
Los enlaces que mostraban el nombre viejo (`[Nombre viejo](treedots://doc/…)`) se actualizan solos. Los que tienen otro texto (`[ver acá](treedots://doc/…)`) quedan como estaban. Un aviso dice cuántos cambiaron.

---

## 6. Tags

### Tipos de tag
Un tag es un **símbolo seguido de una letra**. Cada símbolo es un tipo, con su color y su sección en el panel de tags:

| Símbolo | Tipo por defecto | Ejemplo |
|---|---|---|
| `@` | Personas | `@gandalf` |
| `#` | Temas | `#magia` |
| `&` | Lugares | `&rivendel` |
| `$` | Objetos y dinero | `$anillo_unico` |
| `%` | Grupos y facciones | `%comunidad` |
| `?` | Misterios y preguntas | `?quien_mato_a_x` |

- Se configuran en **Configuración → Tags**: símbolo, nombre y color; se agregan o quitan tipos, y "↺" vuelve a los de por defecto.
- Los tags no distinguen mayúsculas: `@Gandalf` y `@gandalf` son el mismo.
- Pueden llevar `_`, `-`, `.` y `/` en el medio: `@juan_perez`, `#2026/notas`.
- "50%", "$100" o "5 #" no son tags, porque después del símbolo no viene una letra.
- Al escribir el símbolo aparece la lista de tags existentes, con los más usados primero.

### La página del tag
**Clic** sobre un tag abre su página (con `Alt+clic` en cambio se filtra el documento). La página tiene:
- **Descripción** ("¿Quién es?" / "¿Qué es?"): la escribís vos. Se ve al pasar el mouse sobre el tag en cualquier parte y debajo del nombre en el panel. Si es larga, la página muestra unas 5 líneas y "Ver más"; al hacer clic para editarla se ve entera.
- **Otros nombres:** sus alias (ver [Alias](#7-alias-varios-nombres-para-lo-mismo)).
- **Relaciones:** ver [Relaciones](#8-relaciones-entre-tags). "Ver como grafo" abre el grafo.
- **Menciones**, agrupadas por documento, con el contexto (el ítem padre) y la página del libro si viene de una cita.
- **Filtros:** "Todos", "Solo citas" (lo que viene de un PDF o EPUB), "Solo mis notas" y, si hay, "Para hacer" (TODO, IDEA, PENDIENTE y tareas sin tildar que nombran el tag).
- **Filtrar este documento:** cierra la página y filtra el documento abierto para mostrar solo los ítems con ese tag (lo mismo que `Alt+clic`). Para quitar el filtro, cerrá la barra de búsqueda o tocá `Esc`.
- **Tags relacionados:** los que aparecen en los mismos ítems, con cuántas veces.

### Menú del tag (clic derecho sobre el tag)
- **Agregar descripción…**
- **Ver relaciones** (el grafo).
- **Renombrar en toda la base…:** cambia el texto en todos los documentos (también los cerrados), la descripción y los alias. Si el nombre nuevo ya existe, ofrece **unirlos**. Se puede deshacer desde el aviso.
- **Filtrar este documento.**

---

## 7. Alias: varios nombres para lo mismo

Un alias hace que dos nombres cuenten como el mismo tag. Por ejemplo, Trancos es Aragorn, o Morgoth es Melkor. Las menciones se suman en la página del tag, el panel, los relacionados, las relaciones, el grafo, la cronología y la búsqueda. Si abrís la página del alias, te lleva a la del nombre principal.

Hay dos formas de crearlos.

### Alias rápido, en el texto
Escribí `=` y el otro nombre pegado al tag:

```
Al principio estaba @Eru=Ilúvatar.
```

- Se lee **@Eru**. Al pasar el mouse aparece `=Ilúvatar` en gris, y mientras editás se ve todo.
- Desde ese momento, `@ilúvatar` cuenta como `@eru` en toda la base, también lo que escribiste antes.
- **Varios alias a la vez:** `@Eru=Ilúvatar=Único`.
- **Mayúscula o minúscula:** `@eru=iluvatar` también vale.
- **Dentro de una relación:** `[@Eru creó a los/fueron creados por %Ainur=Los_Sagrados]`.
- **Para quitarlo:** borrá el `=Ilúvatar` del texto. En la página del tag aparece en "Otros nombres" sin ×, porque se quita desde el texto.
- **Ojo:** va sin el segundo símbolo. `@melkor=morgoth` es correcto; `@melkor=@morgoth` se lee como dos tags separados.

**Caso típico:** en tu resumen ya usaste `@morgoth` muchas veces y más adelante descubrís que es `@melkor`. Escribí `@melkor=morgoth` en cualquier ítem, por ejemplo donde aparece Melkor, y listo: no hace falta tocar el resumen.

**Efecto secundario:** cualquier tag seguido de `=palabra` pasa a ser un alias. Si escribís `#modo=oscuro`, el "=oscuro" se oculta hasta pasar el mouse. Si no querés eso, dejá un espacio: `#modo = oscuro`.

### Alias desde la página del tag
En la página de `@aragorn`, "+ Otro nombre" → `@trancos`. Queda guardado en la configuración de la base (no en el texto) y se quita con la × al lado del nombre.

### ¿Alias o renombrar?
- **Alias:** el texto queda como lo escribiste (`@trancos` sigue diciendo trancos) y los dos cuentan como uno.
- **Renombrar** (clic derecho sobre el tag → "Renombrar en toda la base…"): cambia el texto en todos lados, así que solo queda un nombre.

---

## 8. Relaciones entre tags

Una relación dice cómo se vinculan dos tags: "@Aldric es hijo de @Bran", "%Ainur fueron creados por @Eru".

### La regla de oro: entre corchetes
```
Supimos que [@Aldric hijo de @Bran] y nadie lo sabía.
```
- **Siempre va entre corchetes**, en cualquier parte del texto o de la nota, aunque sea en medio de una frase.
- Adentro va: **tag, nombre de la relación, tag**. El nombre puede tener hasta 6 palabras.
- Una frase sin corchetes **nunca** es relación. "Los %Ainur creados por @Eru" es texto común con dos tags.
- En el texto se ve sin los corchetes, con un fondo suave. Al pasar el mouse se ve qué relación es.
- Al escribir `[@Aldric hi…` te sugiere los nombres de relación que ya usaste.

### Dónde aparecen
En la página de los dos tags:
- En la de @Aldric: "hijo de @Bran".
- En la de @Bran: "← hijo de @Aldric" (la flecha indica que es al revés), o "padre de @Aldric" si le diste un nombre al revés.

También aparecen en el grafo (ver [El grafo](#9-el-grafo-de-relaciones)).

### Nombre al revés
Para que la página de @Bran diga "padre de @Aldric", hay tres formas. Todas hacen lo mismo y alcanza con hacerlo **una vez**: vale para todas las relaciones "hijo de" de la base.

1. **En el texto, con `/`:** `[@Aldric hijo de/padre de @Bran]`. La parte `/padre de` se oculta y aparece al pasar el mouse.
2. **En la página del tag:** clic derecho sobre "← hijo de" y escribí "padre de".
3. **En Configuración → Tags → Relaciones al revés:** un par por renglón, separado con `=`: `hijo de = padre de`.

En resumen: `/` se usa en el texto e `=` en la configuración.

### Relaciones simétricas
Cuando la relación vale igual para los dos lados (casados, hermanos, aliados):
- En el texto: `[@Bran casado con/= @Elsa]`.
- En la configuración: `casado con = casado con`.

Las dos páginas muestran "casado con ↔", y en el grafo la línea tiene flechas en las dos puntas.

### Varios tags a la vez
- **A la derecha:** `[@Aldric hijo de @Bran y @Elsa]` o `[@Aldric hijo de @Bran, @Elsa]`.
- **A la izquierda:** `[@Melkor y @Ulmo son %Ainur]` o `[@Melkor, @Ulmo son %Ainur]`.
- Se arma **una relación por cada par**: @Melkor→%Ainur y @Ulmo→%Ainur.
- Como separadores sirven `,`, `y`, `e`, `and`, `et`, `und`, `ed` y `&`.

### Nota de la relación
Un comentario corto al final, para dar contexto sin crear otra relación:
```
[@Aldric hijo de @Bran — adoptado]
[@Varek traicionó a %Guardia_Gris (sesión 4)]
[@Aldric vive en &Puerto_Gris: desde el capítulo 3]
```
- Se separa con `—`, `-`, `:`, `·`, `,` o entre paréntesis.
- Aparece en gris al lado de la relación en la página del tag ("hijo de @Bran · adoptado"). En el grafo no se muestra.

### Alias dentro de la relación
```
[@Eru=Ilúvatar creó a los/fueron creados por %Ainur=Los_Sagrados]
```
Crea la relación y los dos alias de una vez.

### Lo que NO es una relación
- Corchetes sin tags al principio: `[nota al margen]`.
- Un enlace: `[texto](https://…)` o `[[`.
- Un tag solo: `[@Aldric]`.
- Un nombre con signos como `.`, `!`, `?` o paréntesis en el medio.

En todos esos casos el texto queda como está.

---

## 9. El grafo de relaciones

Se abre con el ícono de relaciones de la barra lateral, desde la página de un tag ("Ver como grafo") o con clic derecho sobre un tag → "Ver relaciones".

- **Centro:** el tag elegido, en color lleno.
- **Nivel 1:** sus relaciones directas. **Nivel 2:** también las relaciones de esos tags.
- **Flechas:** van del primer tag al segundo, como se escribió ("@Aldric → @Bran" para "hijo de"). Las simétricas tienen flecha en las dos puntas.
- **Líneas llenas:** relaciones que tocan al tag del centro.
- **Líneas punteadas:** relaciones entre otros tags que están en el grafo. Por ejemplo, en el grafo de @aldric, "@bran casado con @elsa" va punteada. No se escriben distinto: el grafo las pone solo.
- **Filtro** "Todas las relaciones": muestra una sola (por ejemplo, solo "hijo de / padre de").
- **Clic en un nodo:** centra el grafo en ese tag y abre su página.
- **Zoom:** rueda del mouse o los botones `−` / `+`. **Moverse:** arrastrá el fondo.
- **Ajustar:** encuadra todo el grafo.
- **⤢:** el grafo ocupa todo el lugar del documento. Otra vez (⤡), o abrir un documento, lo vuelve a su ancho.
- El ancho del panel se cambia arrastrando su borde izquierdo y se recuerda.
- No tiene límite de nodos: si hay muchos, se acomodan en abanico y podés acercarte y moverte.

---

## 10. Fechas y cronología

### Fechas de ítem (agenda)
- `!` o `Ctrl+D` abre el selector de fecha y escribe `!(2026-12-10)`.
- Sirven para ordenar ("Ordenar → Por fecha") y para buscar (`fecha:hoy`, `fecha:semana`, `fecha:vencidas`).

### Fechas de la cronología (historia, libros, campañas)
- `!!(1810)`, `!!(2024-03-15)`, `!!(300 a.C.)` o `!!(T.E. 3018)` se ven como un chip ⌛.
- También vale una era o un período sin número: `!!(Primera Edad)`. Va al principio de esa era, antes que sus años (si definiste las eras en la configuración). Sin eras configuradas, las fechas sin número van primero.
- También desde el menú del bullet → "Fecha en la cronología…".
- **Cronología** (`Ctrl+Shift+T`, el reloj de arena, o clic en un chip): todas las fechas de todos los documentos en una línea de tiempo, con filtros por documento y por tag.
- Los años antes de Cristo (`a.C.`, `BC`, `v. Chr.`, `av. J.-C.`) cuentan hacia atrás.
- **Eras propias:** en Configuración → Cronología escribís el orden, de la más vieja a la más nueva: `E.A., S.E., T.E., C.E.`. Sin eras, ordena por número.

---

## 11. Libros: PDF y EPUB

### Abrir
- **PDF:** menú del archivo PDF (clic en su nombre) → "Anotar". Se abre a la derecha.
- **EPUB:** menú del `.epub` adjunto → "Leer y anotar". Muestra capítulos con índice, barra de avance y tamaño de letra (`A−` / `A+`), y recuerda dónde dejaste.

Las notas se crean **como hijos del ítem que tiene el libro**. Si estás con zoom en otra rama, se crean dentro de esa rama, para que las veas sin salir del zoom.

**Elegir de antemano dónde va:** creá un ítem vacío donde quieras la cita, dejá el cursor ahí y después resaltá (o enlazá la página). La cita se escribe en ese ítem en lugar de crear uno nuevo.

### Resaltar
Seleccioná texto: aparece una barra con 5 colores (amarillo, verde, azul, rosa y violeta) y "Copiar".
- Al elegir un color se crea un ítem con la cita y un enlace: `texto citado [p. 12](…)`, con el color correspondiente.
- **Clic en el resaltado:** va a su ítem. **Clic en el enlace del ítem:** abre el libro en ese lugar.
- El color del resaltado se guarda aparte del color del ítem.

### Recortar (solo PDF)
"Recortar" en la barra, o `Alt` + arrastrar sobre la página: el área se guarda como imagen en un ítem, con su enlace.

### Enlazar una página o un capítulo entero
Para anotar una página sin marcar texto:
- **"Enlazar página"** en la barra (usa la página que estás viendo), o **clic derecho sobre la página → "Enlazar esta página"**.
- Crea un ítem `[p. 12](…)` y te deja escribiendo la nota.
- **"Copiar enlace a la página"** (clic derecho) lo copia para pegarlo en cualquier lado.
- En EPUB: "Enlazar capítulo" y "Copiar enlace al capítulo".
- No pinta nada sobre la página. En Citas aparece primero en su grupo, con una barrita gris.

### Buscar en el libro
`Ctrl+F` con el lector enfocado: contador, anterior y siguiente, distinguir mayúsculas (Aa) y palabra entera. No distingue acentos: "accion" encuentra "acción".

### Pestaña Citas
- Todos los resaltados, ordenados por página o capítulo, con filtro por color.
- **Clic:** lleva al lugar del libro. **Flecha:** al ítem.
- **"+ nota":** escribís una nota debajo de la cita sin salir del lector (queda como hijo del ítem de la cita).
- **Exportar:** guarda las citas que se ven, con tus notas, en Markdown o HTML.

Si borrás el ítem de una cita, la cita desaparece del libro.

---

## 12. Imágenes anotadas y mapas

Menú del bullet de un ítem con imagen → **"Anotar imagen"**. La imagen se abre a la derecha, con zoom (rueda) y arrastre.

### Marcadores 📍
- **Doble clic** sobre la imagen pone un marcador. Cada marcador es un **ítem hijo** de la imagen.
- Su color es el color del ítem (clic derecho sobre el pin para elegirlo). Se arrastra para moverlo.
- **Clic en un marcador** abre su ficha: texto, hijos, enlaces, "Ir al ítem", "Copiar enlace al marcador", color, nombre y capa.
- **Unir mapas:** un marcador puede llevar a un marcador de otra imagen. Ver abajo.
- `Ctrl+F` con la imagen enfocada busca marcadores (también en sus notas).

### Un marcador que lleva a otro marcador (unir mapas)

Sirve para pasar de un mapa general a uno detallado: el pin de Minas Tirith en el mapa de Gondor lleva al pin de la Ciudadela en el plano de la ciudad.

**Paso a paso**
1. **Copiá el destino.** Abrí la imagen de destino (menú del ítem de la imagen → "Anotar imagen"), hacé clic en el marcador al que querés llegar (Ciudadela) y en su ficha tocá **"Copiar enlace al marcador"**. Se copia algo así: `[📍 Ciudadela](treedots://map/…?ann=…)`.
2. **Buscá el origen.** En el documento, el marcador de origen (Minas Tirith) es un ítem hijo de la imagen de Gondor. Su texto ya tiene su propio enlace: `[📍 Minas Tirith](treedots://map/…)`.
3. **Pegalo en la nota.** Hacé clic al final de ese ítem, apretá `Shift+Enter` para escribir en la nota y pegá con `Ctrl+V`. Podés agregar texto: `plano de la ciudad: [📍 Ciudadela](…)`.

```
• [📍 Minas Tirith](treedots://map/…?ann=…)        ← su propio enlace: no lo borres
    plano de la ciudad: [📍 Ciudadela](treedots://map/…?ann=…)   ← nota con el destino
```

**Qué cambia en el mapa**
- El marcador de origen dice **"Minas Tirith ↗"**: la flechita indica que lleva a otro lugar.
- Clic en el marcador: la ficha trae arriba el botón **"Ir a 📍 Ciudadela ↗"**.
- **Doble clic** en el marcador: va directo, sin abrir la ficha.
- Se abre la otra imagen centrada en ese marcador.

**Detalles**
- El enlace puede ir en la nota, en el mismo texto (después de su propio enlace) o en un ítem hijo del marcador. Si hay varios, `↗` usa el primero; los demás se ven en la ficha y se siguen con un clic.
- **No borres** el enlace `[📍 …]` propio del marcador: es el que lo une a su imagen y le da el nombre al pin.
- Para ir y volver, hacé lo mismo al revés: pegá en la Ciudadela el enlace de Minas Tirith.
- El enlace también funciona en cualquier otro ítem del documento: un clic abre esa imagen en ese marcador.
- Si renombrás el marcador de destino, el enlace sigue funcionando (apunta al marcador, no al nombre); el texto del enlace pegado queda con el nombre viejo hasta que lo cambies.

### Dibujos y textos
Herramientas: elegir (`V`), mover (`M`), texto (`T`), lápiz (`P`), flecha (`A`), línea (`L`), rectángulo (`R`) y elipse (`E`).
- 7 colores y 3 grosores, en el botón de pincel.
- Las flechas y líneas se curvan arrastrando el puntito del medio.
- **Escala:** "esta línea = 10 km". Desde ahí las líneas muestran su largo.
- Se borran con `Supr` y se deshacen con `Ctrl+Z`. No crean ítems.

### Capas y vista
- **Capas:** agrupan pines y dibujos. Se muestran u ocultan, y se elige en cuál caen los nuevos.
- **Menú "Ver":** nombres, dibujos, lista y filtro por color.
- **PNG** (disquete): guarda una copia de la imagen con todo dibujado. Elegís **Guardar en la PC…** (se abre la ventana para elegir carpeta y nombre) o **Agregar al documento**, que la pone como ítem debajo de la imagen y queda guardada en la base. Si hay marcadores a la vista, pregunta si van en la copia.
- La imagen en el documento ya muestra sus marcadores y dibujos, sin abrir el anotador. En la exportación HTML también.

---

## 13. Archivos, imágenes, audio y video

- **Pegar o soltar** un archivo en un ítem lo guarda **dentro de la base de datos**.
- `![nombre](archivo)` (con `!`) lo muestra: imagen, audio, video o PDF.
- `[nombre](archivo)` (sin `!`) es un adjunto: clic para abrir o guardar como.
- **Vista previa:** `Ctrl` con el mouse encima de un adjunto o un enlace.
- "Insertar video o audio desde enlace…" (menú del bullet) para YouTube y similares.
- Los archivos que ya no usa ningún ítem se borran solos al abrir la base.

---

## 14. Búsqueda

- **En el documento:** `Ctrl+F`. Filtra los ítems que coinciden.
- **En todos los documentos:** `Ctrl+Shift+O` o la lupa de la barra lateral.
- No distingue mayúsculas, tampoco en letras con acento ("ángel" encuentra "Ángel").
- Buscar un **alias** encuentra también los ítems del tag principal (`@ilúvatar` trae los de `@eru`).

### Filtros
Se combinan entre sí y con palabras:

| Filtro | Qué hace |
|---|---|
| `"frase exacta"` | la frase tal cual |
| `-palabra` | sin esa palabra |
| `#tag`, `@persona` | con ese tag |
| `pendiente`, `hecho`, `tarea` | tareas pendientes, completadas, con checkbox |
| `color:amarillo` (rojo, naranja, verde, azul, violeta) | color del ítem |
| `fecha:hoy`, `fecha:mañana`, `fecha:semana`, `fecha:mes`, `fecha:vencidas`, `fecha:futuras`, `fecha:2026-12` | fecha del ítem |
| `editado:hoy`, `editado:semana`, `editado:mes` | cambiados hace poco |
| `doc:novela` | solo en documentos con ese nombre |
| `TODO`, `IDEA`, `PENDIENTE` (en mayúsculas) | ítems de "Para hacer" con esa palabra |
| `parahacer` | ítems de "Para hacer" con cualquier palabra |
| `relaciones`, `rel:hijo` | ítems con relaciones; con `rel:` solo las que dicen eso (vale también el nombre al revés: `rel:padre`) |
| `crono`, `crono:primera` | ítems con fecha de la cronología `!!(…)`; con valor, solo esa era o año |
| `citas` | ítems con un enlace a un PDF o EPUB (citas y páginas enlazadas) |
| `grupos`, `grupo:casa` | ítems agrupados; con `grupo:` solo los grupos cuyo nombre dice eso |
| `bloqueados`, `spoilers` | ítems bloqueados o marcados como spoiler |

Ojo con las mayúsculas: `pendiente` (minúscula) son las tareas con checkbox sin tildar; `PENDIENTE` (mayúscula) son los ítems que empiezan con esa palabra. Para buscar una frase con espacios en `rel:`, `crono:` o `grupo:` usá guion bajo: `rel:hijo_de`, `grupo:casa_de_fëanor`. Las palabras sueltas `grupo`, `cita` o `relación` (en singular) se buscan como texto normal.

Los filtros funcionan en castellano y en inglés (`is:done`, `color:blue`, `date:week`…).

**Búsquedas guardadas:** la ⭐ "Guardar búsqueda" la agrega al panel de marcadores.

---

## 15. Productividad

- **Paleta de comandos** (`Ctrl+Shift+P`, o `Ctrl+K` fuera del editor): todas las acciones, documentos y bases. Escribí "Base: " para cambiar de base.
- **Diario** (`Ctrl+Shift+J`): abre la entrada de hoy en el documento "Diario", ordenada por año y mes.
- **Captura rápida** (`Ctrl+Alt+Espacio`, desde cualquier programa): guarda una idea en el documento "Bandeja de entrada" sin abrir treedots. En Linux funciona en X11.
- **Anotador** (`Ctrl+Shift+N`): una hoja de texto libre por documento que sube desde abajo, para borradores. Se puede despegar como ventanita flotante. Viaja con el documento.
- **Modo foco** (`F11`): oculta todo menos el texto y atenúa los ítems que no editás.
- **Barra de estado:** clic en "Copia" hace una copia; clic en el zoom lo vuelve a 100%.

### Tareas y "Para hacer"

El panel **Tareas** (ícono ☑ de la barra lateral, o `Ctrl+Shift+K`) junta, de **todos** los documentos, dos cosas distintas:

**Para hacer:** cosas que querés dejar asentadas, sin tilde. Se escriben con una palabra en mayúsculas **al principio** del ítem:
- `TODO revisar el capítulo 3`
- `IDEA: que @varek traicione al grupo`
- `PENDIENTE preguntar por el mapa`

La palabra se pinta de color. Tiene que ir en mayúsculas y al principio: "todo bien" o "una IDEA suelta" no cuentan, para que no salte sin querer. Clic sobre la palabra → **Listo (quitar la palabra)** o **Convertir en tarea** (pasa a tener checkbox). Las palabras se cambian en Configuración → Tags → Palabras de "Para hacer": una por renglón con su color (`DUDA #2e86c1`). Vacío vuelve a TODO, IDEA y PENDIENTE.

**Tareas:** los ítems con checkbox (`Ctrl+Shift+C`, o escribí `[] ` al principio del ítem). Pestañas **Pendientes**, **Con fecha** (ordenadas por fecha) y **Hechas**. Las que tienen una fecha `!` ya pasada salen arriba, en rojo, como **Vencidas**.

En el panel:
- La **nota** del ítem (`Shift+Enter`) es la descripción; se ve debajo, en gris.
- Clic en una fila va al ítem; el checkbox la tilda sin moverte.
- Clic en una palabra (TODO, IDEA…) muestra solo esas; otro clic, todas.
- **Filtrar**: escribí `@persona`, `#tema` o palabras para ver solo lo que las tiene. Entiende los alias (`@melkor` encuentra también `@Morgoth`) y los mismos filtros que el buscador: `fecha:vencidas`, `fecha:semana`, `color:rojo`, `doc:campaña`.
- **+ Nueva tarea**: la escribís y `Enter`; va al documento "Bandeja de entrada" con checkbox.
- Al tildar desde el panel aparece **Deshacer** por unos segundos (también si el documento está cerrado).
- Un ítem con espejos aparece una sola vez.
- El contador del ícono se pone **rojo** si hay tareas vencidas.
- `[] ` al principio también funciona en la captura rápida, en "+ Nueva tarea" y en las plantillas.
- En la **página de cada tag**, el filtro **Para hacer** muestra lo pendiente que lo nombra (por ejemplo, `PENDIENTE confirmar si @Varek…` en la página de @Varek).
- El ícono muestra cuántas cosas quedan (Para hacer + tareas pendientes).

---

## 16. Espejos

El mismo ítem en varios lugares, incluso en documentos distintos.
- **Copiar como espejo** (`Ctrl+Alt+C`) y **Pegar espejo aquí** (`Ctrl+Alt+V`).
- Si cambiás el texto, la nota, el tilde, el color o el título en uno, cambian todos.
- **Los hijos son de cada lugar:** la misma cita puede tener notas distintas en el resumen y en la ficha del personaje.
- El bullet se ve como un anillo. El menú tiene "Otros lugares del espejo…" y "Desvincular espejo".

---

## 17. Historial, deshacer y copias

- **Deshacer / rehacer:** `Ctrl+Z` / `Ctrl+Y`. Algunas acciones grandes (renombrar un tag, borrar) muestran un aviso con "Deshacer".
- **Historial del ítem:** cada vez que terminás de editar un ítem se guarda cómo estaba antes. `Ctrl+S` guarda la versión actual "a mano". Hasta 50 versiones por ítem. Se ven en el menú del bullet → "Historial…".
- **Copias automáticas:** una por día en la carpeta `copias` (junto a la base), conservando las últimas 10. Se configuran en Configuración → Copias de seguridad.
- **Copia a mano:** ícono de datos → "Guardar una copia".

---

## 18. Varias bases de datos

`Ctrl+Alt+O` o el ícono de base de datos → "Bases de datos…". Sirve, por ejemplo, para tener una base para libros y otra para partidas de rol.

- Cada base es un archivo `.db` con su nombre y descripción adentro. La lista muestra cuántos ítems tiene y cuánto pesa.
- Desde la lista se crea, se cambia, se renombra, se muestra en la carpeta, se quita de la lista o se borra. Al borrar, el archivo va a la carpeta de copias, por si te arrepentís.
- **Cada base tiene lo suyo:** documentos, tags, alias, relaciones al revés, plantillas y último documento abierto.
- **Te siguen al cambiar:** tema, idioma, zoom y atajos.
- Las copias automáticas de cada base van a su propia subcarpeta.
- El título de la ventana dice qué base está abierta.

---

## 19. Exportar, importar y llevar tus datos

- **Un solo archivo:** `%APPDATA%\treedots\treedots.db` en Windows o `~/.local/share/treedots/treedots.db` en Linux. Para llevarlo a otra PC, copiá ese archivo.
- **Modo portable:** si creás una carpeta `treedots-data` al lado de `treedots.exe`, los datos se guardan ahí.
- **Exportar** (documento, rama o todo): Markdown, texto, OPML, JSON, HTML interactivo de solo lectura, o imprimir/guardar como PDF.
- **Importar:** OPML, Markdown y texto (sirve para traer exportaciones de Dynalist).
- **Copia completa en JSON** y su restauración, desde el ícono de datos.
- **Base en Dropbox o Drive:** si la abrís en dos PCs a la vez, treedots avisa (al lado de la base queda un archivo `.abierta` mientras se usa).
- **Cifrado** (Configuración → Seguridad): toda la base con contraseña. **Si olvidás la contraseña, no hay forma de recuperar los datos.** Las exportaciones comunes no se cifran.
- **HTML con contraseña:** en el menú del documento, "Exportar a HTML con contraseña…". Elegís una contraseña nueva (no la tuya) y el archivo queda cifrado: al abrirlo en cualquier navegador pide esa contraseña. Sirve para pasarle un documento a alguien sin darle tu contraseña.
- **Lo protegido no sale en las exportaciones:** un ítem con contraseña aparece como "Protegido con contraseña", aunque lo tengas abierto en ese momento. Los grupos (con su corchete), los spoilers (tapados con un recuadro hasta hacer clic) y los candados sí se ven en el HTML.
- **Empezar de cero:** ícono de datos → "Borrar todos los datos…". Pide escribir una palabra y antes guarda una copia completa.

---

## 20. Configuración

`Ctrl+,` abre la página de configuración, con secciones a la izquierda y un buscador arriba.

| Sección | Qué tiene |
|---|---|
| Apariencia | idioma, tema, tamaño de letra, fuente, cómo se ven los completados |
| Edición | barra de formato, hilo de bullets |
| Atajos | cambiar las combinaciones generales (avisa si una ya se usa; ↺ vuelve a la de por defecto) |
| Tags | tipos de tag (símbolo, nombre, color) y relaciones al revés |
| Cronología | orden de las eras propias |
| Plantillas | ver y borrar plantillas |
| Copias de seguridad | activar, carpeta y cuántas conservar |
| Corrector | corrector ortográfico mientras editás |
| Seguridad | cifrado con contraseña |
| Datos | dónde está la base de datos y sus opciones |
| Acerca de | versión, aviso de versiones nuevas, buscar actualizaciones y registro de errores |

**Zoom de la ventana:** `Ctrl +`, `Ctrl -` y `Ctrl+0`.

**Actualizaciones:** la app avisa cuando hay una versión nueva. En Windows, "Actualizar ahora" la baja e instala; tus datos no se tocan.

---

## 21. Teclado y accesibilidad

- `F6` / `Shift+F6`: pasar entre la barra lateral, el panel, el documento y el panel derecho.
- En los paneles: flechas, `Enter`, `F2` para renombrar, `Shift+F10` para el menú.
- `Shift+F10` sobre un ítem abre su menú. Los menús se recorren con flechas.
- Funciona con lectores de pantalla (NVDA, Narrador): el documento se anuncia como árbol, con plegado y tildes.
- Con "reducir movimiento" activado en el sistema no hay animaciones.

---

## 22. Preguntas frecuentes y casos raros

**Escribí "Los %Ainur creados por @Eru" y no aparece la relación.**
Las relaciones van entre corchetes: `[%Ainur creados por @Eru]`. Sin corchetes es texto común, a propósito, para que nada se convierta en relación sin querer.

**¿Tengo que escribir "/padre de" en cada relación "hijo de"?**
No. Alcanza con una vez, en el texto o en la configuración: vale para todas.

**Puse `@melkor=@morgoth` y no funcionó.**
Va sin la segunda @: `@melkor=morgoth`.

**El `=algo` de un tag desapareció.**
Es un alias rápido: se ve al pasar el mouse o al editar. Si no querías un alias, dejá un espacio antes del `=`.

**Cambié el color del ítem de una cita y el resaltado del PDF no cambió.**
Es a propósito: son dos colores separados. El del resaltado se elige al resaltar.

**El corrector no subraya un error que ya había marcado.**
El corrector del sistema revisa lo que escribís. Al volver a entrar en un ítem, treedots lo obliga a revisar todo el texto otra vez (desde la versión 1.4.1).

**¿Por qué una flecha del grafo es punteada?**
Porque es una relación entre dos tags que no son el del centro. Ver [El grafo](#9-el-grafo-de-relaciones).

**Borré la guía de bienvenida.**
Paleta (`Ctrl+Shift+P`) → "Guía de bienvenida".

**¿Dónde quedan mis datos si borro una base desde la lista?**
En la carpeta `copias`, con el nombre `borrada-<nombre>-<fecha>.db`. Para recuperarla, abrila desde "Bases de datos…".

**Usé "Filtrar este documento" y ahora no veo todo.**
Cerrá la barra de búsqueda de arriba o tocá `Esc`.

---

## 23. Hoja de referencia rápida

### Disparadores (lo que se escribe)
| Escribís | Pasa |
|---|---|
| `@`, `#`, `&`, `$`, `%`, `?` + letra | tag (con autocompletado) |
| `@Eru=Ilúvatar` | alias rápido |
| `[@A hijo de @B]` | relación |
| `[@A hijo de/padre de @B]` | relación con nombre al revés |
| `[@A casado con/= @B]` | relación simétrica |
| `[@A y @B son %C — nota]` | varias relaciones con nota |
| `[[` | enlace a un ítem o documento |
| `!` | fecha (selector) |
| `!!(1810)` | fecha de la cronología |
| `/` en un ítem vacío | plantillas |
| ` ```lenguaje ` + `Enter` | bloque de código |
| `# `, `## `, `### ` | títulos |
| `> ` | cita |
| `$…$`, `$$…$$` | fórmulas |
| `TODO `, `IDEA `, `PENDIENTE ` al principio | va a "Para hacer" |
| `[] ` al principio | checkbox (tarea) |
| `\|\|texto\|\|` | spoiler (tapado con un recuadro hasta hacer clic) |

### Atajos más usados
| Acción | Atajo |
|---|---|
| Nota | `Shift+Enter` |
| Completar | `Ctrl+Enter` |
| Zoom / salir | `Ctrl+]` / `Ctrl+[` |
| Mover a… | `Ctrl+Shift+M` |
| Buscar en el documento / en todo | `Ctrl+F` / `Ctrl+Shift+O` |
| Paleta de comandos | `Ctrl+Shift+P` |
| Diario | `Ctrl+Shift+J` |
| Cronología | `Ctrl+Shift+T` |
| Panel de tareas | `Ctrl+Shift+K` |
| Anotador | `Ctrl+Shift+N` |
| Bases de datos | `Ctrl+Alt+O` |
| Captura rápida (global) | `Ctrl+Alt+Espacio` |
| Espejo: copiar / pegar | `Ctrl+Alt+C` / `Ctrl+Alt+V` |
| Agrupar / desagrupar | `Ctrl+G` / `Ctrl+Shift+G` |
| Guardar versión | `Ctrl+S` |
| Modo foco | `F11` |
| Configuración / ayuda | `Ctrl+,` / `Ctrl+/` |

La lista completa de atajos está en el [README](../README.md#atajos-de-teclado) y en la ayuda (`Ctrl+/`).

---

## 24. Grupos, bloqueo, spoilers y contraseñas

Todo esto está en el menú del bullet → **Proteger y agrupar ▸**.

### Grupos
Un grupo junta varios ítems hermanos para tratarlos como uno, **sin crear un ítem padre**.

- **Crear:** seleccioná dos o más ítems del mismo nivel (`Shift+↓`, o arrastrando el mouse de uno a otro) y apretá `Ctrl+G`. Si no están al mismo nivel, avisa.
- **Cómo se ve:** un corchete redondeado, con patitas en las puntas, al **borde derecho del documento** (siempre en el mismo lugar, no donde termina el texto). Arriba a la derecha va su nombre: "GRUPO" mientras no le pongas otro. Los hijos de los ítems del grupo quedan adentro del corchete.
- **Clic en el corchete:** selecciona el grupo entero. Con el grupo seleccionado funciona todo lo del menú normal: color, checkbox, mover, indentar, copiar, exportar…
- **Clic en el nombre:** el menú del grupo:
  - los **6 colores** de la app (cambian el nombre y el corchete de ese grupo, no los ítems);
  - **Seleccionar el grupo**, **Cambiar nombre…** (por ejemplo "Casa de Fëanor"), **Colapsar / Expandir el grupo**;
  - **Bloquear el grupo** (bloquea todos sus ítems; el nombre muestra un candado);
  - **Copiar enlace al grupo** y **Agregar a marcadores**: abrirlos te lleva al grupo y lo deja seleccionado entero;
  - **Desagrupar** (`Ctrl+Shift+G`): los ítems quedan como estaban, sin el corchete.
- **Se mueven juntos:** `Ctrl+↑/↓`, `Tab`, `Shift+Tab`, arrastrar el bullet, Mover a… y Eliminar sobre cualquier ítem del grupo actúan sobre el grupo entero. Un ítem vecino que sube o baja salta el grupo completo.
- **Copias:** Duplicar o copiar y pegar un grupo crea un **grupo nuevo**, separado del original.
- **Enlaces con `[[`:** escribí `[[` y parte del nombre del grupo; aparece como "▤ Casa de Fëanor · grupo". Los grupos que ofrece son los de los documentos que abriste en esa sesión.
- **Búsqueda:** `grupos` muestra todos los ítems agrupados y `grupo:casa` solo los del grupo con ese nombre.

### Bloquear un ítem
"Bloquear" deja el ítem (y todo lo que tiene adentro) **sin poder editarse, moverse ni borrarse** por error. Se sigue viendo, se busca, se copia y se enlaza. Muestra un candado chico al final. Para cambiarlo: menú → Proteger y agrupar → Desbloquear.

### Documento en solo lectura
En el panel de archivos, menú del documento (⋯ o clic derecho) → **Bloquear documento (solo lectura)**. Arriba del documento aparece el aviso "Solo lectura" con el botón **Desbloquear**, y en el panel de archivos se ve un candado. Se puede leer, buscar y citar, pero no cambiar nada.

### Spoilers
- **Un ítem entero:** menú → Proteger y agrupar → **Spoiler (ocultar hasta hacer clic)**. El texto, la nota y los hijos quedan tapados con un recuadro; un clic los muestra (hasta que cambies de documento).
- **Una parte del texto:** escribí `||texto||`, por ejemplo `Al final ||Eärendil lleva el Silmaril||`. Queda tapado con un recuadro hasta que le hacés clic. Mientras editás el ítem se ve todo.
- **Todos de una vez:** menú → Ver y plegar → **Mostrar todos los spoilers** (o en la paleta de comandos). Vuelve a ocultarlos con la misma opción.

### Contraseña en un ítem
- Menú → Proteger y agrupar → **Proteger con contraseña…**. Escribís la contraseña dos veces. El texto, la nota y los hijos se guardan **cifrados** (AES-256), y el ítem muestra "Protegido con contraseña · clic para abrir".
- Mientras está cerrado **no aparece en búsquedas, tags, tareas ni exportaciones**, y sus versiones anteriores se borran del historial (si no, el texto seguiría guardado ahí).
- **Abrir:** clic en el aviso y la contraseña. Al lado del texto aparece el botón **Cerrar** para volver a protegerlo. Al cambiar de documento se vuelve a cerrar solo.
- **Quitar la contraseña:** con el ítem abierto, menú → Proteger y agrupar → Quitar la contraseña.
- Un espejo no se puede proteger con contraseña.
- **Si la app se cierra con un ítem abierto** (o se corta la luz), queda abierto y en claro. Para cerrarlo hacé clic en "Cerrar" y escribí la contraseña de nuevo.
- **Si olvidás la contraseña, no hay forma de recuperar lo que tenía.**

### Contraseña en un documento
- Menú del documento → **Proteger con contraseña…**. Todo el documento se guarda cifrado: no aparece en búsquedas, tags ni tareas hasta que lo abras.
- Al abrirlo pide la contraseña. Mientras está abierto, arriba se ve el aviso "Abierto con su contraseña" con el botón **Cerrar ahora**. Al ir a otro documento se vuelve a cifrar solo.
- En el panel de archivos se ve un candado.
- Igual que con los ítems: si la app se cierra con el documento abierto, queda en claro y el aviso ofrece **Volver a proteger**; y si olvidás la contraseña, no hay forma de recuperarlo.

### Exportar
- En el HTML exportado se ven los grupos (corchete, nombre y color), los spoilers (tapados con un recuadro hasta hacer clic) y los candados.
- Lo que tiene contraseña nunca se exporta: aparece como "Protegido con contraseña".
- **Exportar a HTML con contraseña…** (menú del documento o paleta de comandos) cifra el archivo con una contraseña nueva, independiente de la tuya, para pasárselo a alguien.
