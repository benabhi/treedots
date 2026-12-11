"""
Batería de pruebas de interfaz de treedots.

Abre la interfaz (carpeta ui/) en Chrome con el backend simulado (localStorage) y prueba
cada función: edición, formato, estructura, selección, documentos, archivos, temas y
casos límite (muchos documentos, miles de ítems, textos enormes, ventana angosta...).

Uso:
    pip install playwright
    python tests/e2e/run.py                 # todas
    python tests/e2e/run.py zoom tags       # solo las que contienen esas palabras
    python tests/e2e/run.py --headed        # mirando el navegador

Usa el Chrome (o Edge) instalado; si no hay, el Chromium de Playwright
(`python -m playwright install chromium`). Las capturas de las pruebas que fallan
quedan en tests/e2e/fallas/.
"""

import asyncio
import functools
import http.server
import json
import os
import shutil
import socketserver
import sys
import threading
import time
import traceback
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]
UI = ROOT / "ui"
OUT = Path(__file__).resolve().parent / "fallas"
MEDIA = Path(__file__).resolve().parent / "media"

TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


class Fail(AssertionError):
    pass


def check(cond, msg):
    if not cond:
        raise Fail(msg)


# ---------------------------------------------------------------- servidor


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    handler = functools.partial(Quiet, directory=str(UI))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/"


# ---------------------------------------------------------------- utilidades


def node(id, doc, parent, pos, content, note="", **kw):
    t = 1765000000000
    n = dict(id=id, doc_id=doc, parent_id=parent, position=pos, content=content, note=note,
             checked=False, checkbox=False, color=0, heading=0, collapsed=False, numbered=False,
             created=t, modified=t)
    n.update(kw)
    return n


def doc(id, title, pos=1, parent=None, kind="doc"):
    t = 1765000000000
    return dict(id=id, parent_id=parent, kind=kind, title=title, position=pos, collapsed=False,
                created=t, modified=t)


class T:
    """Contexto de una prueba: página + atajos."""

    def __init__(self, page, url):
        self.p = page
        self.url = url

    async def open(self, data=None, width=1400, height=860, wait_store=True, lang="es"):
        await self.p.set_viewport_size({"width": width, "height": height})
        await self.p.goto(self.url)
        await self.p.evaluate("localStorage.clear()")
        if lang:
            await self.p.evaluate("l => localStorage.setItem('treedots-lang', l)", lang)
        if data is not None:
            await self.p.evaluate("d => localStorage.setItem('treedots-mock', JSON.stringify(d))", data)
        await self.p.reload()
        await self.p.wait_for_function("window.treedots && window.treedots.outline" + (" && window.treedots.outline.store" if wait_store else ""))
        await self.p.wait_for_timeout(150)

    async def ev(self, js, arg=None):
        return await self.p.evaluate(js, arg)

    async def key(self, *keys):
        for k in keys:
            await self.p.keyboard.press(k)
        await self.p.wait_for_timeout(40)

    async def type(self, text):
        await self.p.keyboard.type(text, delay=5)
        await self.p.wait_for_timeout(40)

    async def wait(self, ms=100):
        await self.p.wait_for_timeout(ms)

    async def items(self):
        """Texto de cada ítem visible (en orden)."""
        return await self.ev("""() => [...document.querySelectorAll('.Document-children .Node')]
            .filter(n => n.offsetParent).map(n => {
              const s = n.querySelector(':scope > .Node-self');
              const ed = s.querySelector('.Node-content');
              return ed.isContentEditable ? ed.innerText : s.querySelector('.Node-renderedContent').innerText; })""")

    async def store(self):
        """Ítems del documento abierto según el modelo: [{id, content, note, parent, depth}]"""
        return await self.ev("""() => { const o = window.treedots.outline, s = o.store, out = [];
            const walk = (id, d) => s.children(id).forEach(k => { const n = s.get(k);
              out.push({ id: k, content: n.content, note: n.note, parent: s.parentOf(k), depth: d,
                         checked: n.checked, color: n.color, heading: n.heading, collapsed: n.collapsed });
              walk(k, d + 1); });
            walk(s.id, 0); return out; }""")

    async def edit(self, text_or_index, where="end"):
        """Entra a editar un ítem por índice o por texto."""
        await self.ev("""([q, where]) => { const o = window.treedots.outline, s = o.store;
            const ids = []; const walk = id => s.children(id).forEach(k => { ids.push(k); walk(k); }); walk(o.rootId);
            const id = typeof q === 'number' ? ids[q] : ids.find(k => s.get(k).content.includes(q));
            if (!id) throw new Error('no existe el ítem ' + q);
            o.edit(id, 'content', where); }""", [text_or_index, where])
        await self.wait(60)

    async def editing(self):
        return await self.ev("""() => { const e = window.treedots.outline.editing;
            return e ? { id: e.id, field: e.field, text: e.el.innerText } : null; }""")

    async def exit(self):
        await self.ev("() => window.treedots.outline.exitEdit()")
        await self.wait(60)

    async def flush(self):
        await self.ev("() => window.treedots.outline.store.flush()")
        await self.wait(50)

    async def visible_overflow_x(self, selector):
        return await self.ev("""s => { const e = document.querySelector(s); return e ? e.scrollWidth - e.clientWidth : -1; }""", selector)


def simple_doc(*contents, title="Prueba"):
    nodes = {}
    for i, c in enumerate(contents):
        nodes[f"n{i}"] = node(f"n{i}", "d1", "d1", i + 1, c)
    return {"docs": [doc("d1", title)], "nodes": nodes, "images": {}, "settings": {}}


# ================================================================ EDICIÓN


@test
async def enter_crea_item_debajo(t):
    await t.open(simple_doc("uno", "dos"))
    await t.edit("uno")
    await t.key("End", "Enter")
    await t.type("nuevo")
    await t.exit()
    check(await t.items() == ["uno", "nuevo", "dos"], f"orden inesperado: {await t.items()}")


@test
async def enter_en_el_medio_parte_el_texto(t):
    await t.open(simple_doc("holamundo"))
    await t.edit("holamundo", 4)
    await t.key("Enter")
    await t.exit()
    check(await t.items() == ["hola", "mundo"], f"no partió bien: {await t.items()}")


@test
async def backspace_en_item_vacio_lo_borra(t):
    await t.open(simple_doc("uno", "dos"))
    await t.edit("uno")
    await t.key("End", "Enter", "Backspace")
    ed = await t.editing()
    check(ed and ed["text"].strip() == "uno", f"el cursor no volvió a 'uno': {ed}")
    await t.exit()
    check(await t.items() == ["uno", "dos"], f"quedó un ítem de más: {await t.items()}")


@test
async def backspace_al_inicio_une_con_el_anterior(t):
    await t.open(simple_doc("uno", "dos"))
    await t.edit("dos", 0)
    await t.key("Backspace")
    await t.exit()
    check(await t.items() == ["unodos"], f"no se unieron: {await t.items()}")


@test
async def tab_indenta_y_shift_tab_desindenta(t):
    await t.open(simple_doc("padre", "hijo"))
    await t.edit("hijo")
    await t.key("Tab")
    s = await t.store()
    check(s[1]["depth"] == 1 and s[1]["parent"] == s[0]["id"], f"Tab no indentó: {s}")
    await t.key("Shift+Tab")
    s = await t.store()
    check(s[1]["depth"] == 0, f"Shift+Tab no desindentó: {s}")


@test
async def tab_en_el_primer_item_no_rompe_nada(t):
    await t.open(simple_doc("único"))
    await t.edit("único")
    await t.key("Tab", "Tab", "Shift+Tab", "Shift+Tab")
    s = await t.store()
    check(len(s) == 1 and s[0]["depth"] == 0, f"estado raro: {s}")


@test
async def shift_enter_abre_nota_sin_linea_vacia(t):
    await t.open(simple_doc("ítem"))
    await t.edit("ítem")
    await t.key("Shift+Enter")
    await t.type("mi nota")
    ed = await t.editing()
    check(ed["field"] == "note", f"no está en la nota: {ed}")
    await t.key("Shift+Enter")
    ed = await t.editing()
    check(ed["field"] == "content", "Shift+Enter no volvió al ítem")
    await t.exit()
    s = await t.store()
    check(s[0]["note"] == "mi nota", f"nota guardada mal: {s[0]['note']!r}")


@test
async def ctrl_shift_enter_salto_de_linea_dentro_del_item(t):
    await t.open(simple_doc("a"))
    await t.edit("a")
    await t.key("Control+Shift+Enter")
    await t.type("b")
    await t.exit()
    s = await t.store()
    check(s[0]["content"] == "a\nb", f"contenido: {s[0]['content']!r}")


@test
async def no_quedan_lineas_vacias_al_final(t):
    await t.open(simple_doc("x"))
    await t.edit("x")
    await t.key("Control+Shift+Enter", "Control+Shift+Enter")
    await t.exit()
    s = await t.store()
    check(s[0]["content"] == "x", f"quedaron saltos de línea: {s[0]['content']!r}")


@test
async def ctrl_flechas_mueven_el_item(t):
    await t.open(simple_doc("a", "b", "c"))
    await t.edit("c")
    await t.key("Control+ArrowUp", "Control+ArrowUp")
    await t.exit()
    check(await t.items() == ["c", "a", "b"], f"orden: {await t.items()}")


@test
async def deshacer_y_rehacer(t):
    await t.open(simple_doc("a", "b"))
    await t.edit("b")
    await t.key("Tab")
    await t.exit()
    await t.key("Control+z")
    s = await t.store()
    check(s[1]["depth"] == 0, f"Ctrl+Z no deshizo la indentación: {s}")
    await t.key("Control+y")
    s = await t.store()
    check(s[1]["depth"] == 1, f"Ctrl+Y no rehízo: {s}")


@test
async def ctrl_enter_completa_el_item(t):
    await t.open(simple_doc("tarea"))
    await t.edit("tarea")
    await t.key("Control+Enter")
    s = await t.store()
    check(s[0]["checked"], "no quedó completado")
    await t.key("Control+Enter")
    s = await t.store()
    check(not s[0]["checked"], "no se desmarcó")


@test
async def pegar_varias_lineas_crea_items_con_niveles(t):
    await t.open(simple_doc("base"))
    await t.edit("base")
    await t.key("End", "Enter")
    await t.ev("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'uno\\n  dos\\n  tres\\ncuatro');
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    await t.wait(150)
    s = await t.store()
    got = [(x["content"], x["depth"]) for x in s]
    check(got == [("base", 0), ("uno", 0), ("dos", 1), ("tres", 1), ("cuatro", 0)], f"pegado: {got}")


@test
async def pegar_dentro_de_bloque_de_codigo(t):
    await t.open(simple_doc("base"))
    await t.edit("base")
    await t.key("End", "Enter")
    await t.type("```mermaid")
    await t.key("Enter")
    await t.ev("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'flowchart TD\\n    A[Inicio] --> B{Tiene cuenta?}\\n    B -- Si --> C[Entrar]\\n    B -- No --> D[Registrarse]\\n');
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    await t.wait(150)
    await t.key("Enter")
    await t.type("```")
    await t.exit()
    s = await t.store()
    check(len(s) == 2, f"el pegado creó items aparte: {[x['content'] for x in s]}")
    check(s[1]["content"].startswith("```mermaid\nflowchart TD\n    A[Inicio]") and s[1]["content"].endswith("\n```"), f"contenido: {s[1]['content']!r}")
    await t.p.wait_for_function("document.querySelector('.node-mermaid svg')", timeout=15000)


@test
async def pegar_con_el_cursor_fuera_de_un_bloque_vacio(t):
    await t.open(simple_doc("base", "```mermaid\n```"))
    await t.p.wait_for_function("document.querySelector('.node-mermaid.is-error')", timeout=15000)
    await t.p.click(".Document-children .Node:nth-child(2) .node-mermaid")
    await t.wait(150)
    ed = await t.ev("() => document.activeElement.closest('.Node-self')?.className || ''")
    check("is-codeEditing" in ed, f"al hacer clic en el diagrama no se abrió el editor de código: {ed!r}")
    await t.ev("() => { const r = document.createRange(); r.setStart(document.activeElement, 0); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }")
    await t.ev("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'flowchart TD\\n    A --> B\\n    B --> C');
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    await t.wait(150)
    await t.exit()
    s = await t.store()
    check(len(s) == 2, f"el pegado creó items aparte: {[x['content'] for x in s]}")
    check(s[1]["content"] == "```mermaid\nflowchart TD\n    A --> B\n    B --> C\n```", f"contenido: {s[1]['content']!r}")
    await t.p.wait_for_function("document.querySelector('.node-mermaid svg')", timeout=15000)
    stray = await t.ev("() => [...document.body.children].filter(e => /mermaid/.test(e.id)).length")
    check(stray == 0, f"quedaron {stray} restos de Mermaid sueltos en la página")


@test
async def bloque_de_codigo_lenguaje_y_salir(t):
    await t.open(simple_doc("base", "```python\nx = 1\ny = 2\n```"))
    await t.edit("x = 1")
    check(await t.ev("() => document.querySelector('.CodeLang').textContent") == "python ▾", "sin chip de lenguaje")
    await t.p.click(".CodeLang")
    await t.wait(100)
    await t.type("rus")
    await t.key("Enter")
    await t.wait(100)
    check(await t.ev("() => !!document.activeElement.closest('.is-codeEditing')"), "se salió del editor al elegir el lenguaje")
    await t.key("Control+End")
    await t.key("ArrowDown")
    await t.wait(100)
    s = await t.store()
    check(len(s) == 3 and s[1]["content"] == "```rust\nx = 1\ny = 2\n```" and s[2]["content"] == "", f"↓ al final: {[x['content'] for x in s]}")
    # ↑ desde el ítem nuevo vuelve al bloque; ↑ en su primera línea va al anterior
    await t.key("ArrowUp")
    await t.wait(100)
    check(await t.ev("() => !!document.activeElement.closest('.is-codeEditing')"), "↑ no volvió al bloque")
    await t.key("Control+Home")
    await t.key("ArrowUp")
    await t.wait(100)
    check(await t.ev("() => document.activeElement.textContent") == "base", "↑ en la primera línea no fue al anterior")
    # fuera de edición: clic en el lenguaje
    await t.exit()
    await t.p.click(".node-codeblock-lang")
    await t.wait(100)
    await t.type("json")
    await t.key("Enter")
    await t.wait(150)
    s = await t.store()
    check(s[1]["content"].startswith("```json\n"), f"cambio desde la vista: {s[1]['content']!r}")
    # los últimos lenguajes usados aparecen primero
    await t.p.click(".node-codeblock-lang")
    await t.wait(100)
    first = await t.ev("() => [...document.querySelectorAll('.CodeLangMenu-list > *')].slice(1, 3).map(x => x.textContent)")
    check(first == ["json", "rust"], f"recientes: {first}")
    await t.key("Escape")


@test
async def enlace_a_documento_y_enlaces_entrantes(t):
    data = simple_doc("La profecía del faro", "ver [faro](treedots://node/n0?doc=d1)", "base")
    data["docs"].append(doc("d2", "Sesión 3", 2))
    data["nodes"]["x0"] = node("x0", "d2", "d2", 1, "otra vez [profecía](treedots://node/n0?doc=d1)")
    await t.open(data)
    await t.p.wait_for_selector('.Node[data-id="n0"] > .Node-self > .Backlinks', timeout=3000)
    check(await t.ev("() => document.querySelector('.Node[data-id=\"n0\"] > .Node-self > .Backlinks').textContent") == "↩ 2", "contador de enlaces entrantes")
    # Ctrl con el mouse encima: vista previa de quién enlaza
    await t.p.hover('.Node[data-id="n0"] > .Node-self > .Backlinks')
    await t.p.keyboard.down("Control")
    await t.p.wait_for_selector(".BacklinkPreview-item", timeout=3000)
    check(await t.ev("() => document.querySelectorAll('.BacklinkPreview-item').length") == 2, "vista previa de enlaces entrantes")
    await t.p.keyboard.up("Control")
    check(await t.ev("() => !document.querySelector('.BacklinkPreview')"), "la vista previa no se cerró al soltar Ctrl")
    # [[ ofrece documentos
    await t.edit("base")
    await t.key("End")
    await t.type(" [[Sesi")
    await t.p.wait_for_selector(".Autocomplete-item", timeout=3000)
    first = await t.ev("() => document.querySelector('.Autocomplete-item').textContent")
    check(first.startswith("📄 Sesión 3"), f"primer resultado: {first}")
    await t.key("Enter")
    await t.exit()
    s = await t.store()
    check("(treedots://doc/d2)" in s[2]["content"], f"enlace al documento: {s[2]['content']}")
    check(await t.ev("() => !!document.querySelector('.Node[data-id=\"n2\"] .node-link.is-doclink')"), "sin ícono de documento")
    # el documento enlazado muestra su contador en el título
    await t.ev("() => window.treedots.openDoc('d2')")
    await t.p.wait_for_selector('.Node.is-title > .Node-self > .Backlinks', timeout=4000)
    await t.p.click('.Node.is-title > .Node-self > .Backlinks')
    await t.p.wait_for_selector(".Finder-item", timeout=3000)
    check(await t.ev("() => document.querySelectorAll('.Finder-item').length") == 1, "lista de quién enlaza al documento")


@test
async def renombrar_documento_y_tag(t):
    data = simple_doc("ver [Prueba](treedots://doc/d1) y [otro texto](treedots://doc/d1)", "@Ana conoce a @Anabel", "@ana. fin")
    data["docs"].append(doc("d2", "Sesión 3", 2))
    data["nodes"]["x0"] = node("x0", "d2", "d2", 1, "con @Ana en [Prueba](treedots://doc/d1)", note="nota de @ana")
    data["settings"]["tagNotes"] = {"@ana": "la protagonista"}
    await t.open(data)
    mock = "() => JSON.parse(localStorage.getItem('treedots-mock')).nodes.x0"
    # renombrar el documento desde el panel actualiza los enlaces con el título viejo, también en otros documentos
    await t.ev("() => { const d = window.treedots.docs.find(x => x.id === 'd1'); window.treedots.renameDoc(d, 'Crónica'); }")
    await t.p.wait_for_function(f"() => ({mock})().content.includes('[Crónica]')", timeout=4000)
    s = await t.store()
    check(s[0]["content"] == "ver [Crónica](treedots://doc/d1) y [otro texto](treedots://doc/d1)", s[0]["content"])
    # renombrar un tag en toda la base
    await t.ev("() => window.treedots.tagMenu('@ana', { left: 100, right: 100, top: 100, bottom: 100 })")
    await t.p.click(".Menu-item:has-text('Renombrar en toda la base')")
    await t.p.fill(".Modal .Finder-input", "@Ana_Gris")
    await t.key("Enter")
    await t.p.wait_for_function(f"() => ({mock})().content.includes('@Ana_Gris')", timeout=4000)
    s = await t.store()
    check(s[1]["content"] == "@Ana_Gris conoce a @Anabel", s[1]["content"])
    check(s[2]["content"] == "@Ana_Gris. fin", s[2]["content"])
    x0 = await t.ev(mock)
    check(x0["note"] == "nota de @Ana_Gris", x0["note"])
    check(await t.ev("() => window.treedots.settings.tagNotes['@ana_gris']") == "la protagonista", "la descripción no pasó al nombre nuevo")


@test
async def editor_de_codigo(t):
    await t.open(simple_doc("base"))
    await t.edit("base")
    await t.key("End", "Enter")
    await t.type("```python")
    await t.key("Enter")
    cls = await t.ev("() => document.activeElement.closest('.Node-self').className")
    check("is-codeEditing" in cls, f"no se abrió el editor de código: {cls}")
    await t.type("def f():")
    await t.key("Enter", "Tab")
    await t.type("return 1  # nada")
    await t.ev("""() => { const dt = new DataTransfer(); dt.setData('text/plain', '\\nprint(f())\\nprint(2)');
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    await t.wait(100)
    await t.exit()
    s = await t.store()
    check(len(s) == 2, f"se crearon items de más: {[x['content'] for x in s]}")
    check(s[1]["content"] == "```python\ndef f():\n  return 1  # nada\nprint(f())\nprint(2)\n```", f"contenido: {s[1]['content']!r}")
    check(await t.ev("() => !!document.querySelector('.node-codeblock')"), "no se dibujó el bloque")
    # volver a editarlo con un clic
    await t.p.click(".node-codeblock")
    await t.wait(100)
    txt = await t.ev("() => document.activeElement.textContent")
    check(txt.startswith("def f():") and "```" not in txt, f"al volver a editar: {txt!r}")
    # vacío + Backspace vuelve a texto normal
    await t.key("Control+a", "Delete", "Backspace")
    await t.exit()
    s = await t.store()
    check(s[1]["content"] == "```python", f"tras borrar todo: {s[1]['content']!r}")


@test
async def los_cambios_se_guardan_y_sobreviven_recargar(t):
    await t.open(simple_doc("original"))
    await t.edit("original")
    await t.type(" editado")
    await t.exit()
    await t.flush()
    await t.p.wait_for_timeout(500)
    await t.p.reload()
    await t.p.wait_for_function("window.treedots && window.treedots.outline.store")
    check("original editado" in await t.items(), f"no se guardó: {await t.items()}")


# ================================================================ FORMATO


@test
async def formato_markdown_se_dibuja(t):
    await t.open(simple_doc("**negrita** __itálica__ ~~tachado~~ ==resaltado== `código`"))
    html = await t.ev("() => document.querySelector('.Document-children .Node-renderedContent').innerHTML")
    for frag in ["<b>negrita</b>", "<i>itálica</i>", "node-strike", "node-highlight", "node-inline-code"]:
        check(frag in html, f"falta {frag} en {html}")


@test
async def titulos_markdown(t):
    await t.open(simple_doc("# Grande", "## Mediano", "### Chico"))
    cls = await t.ev("() => [...document.querySelectorAll('.Document-children .Node-self')].map(s => s.className)")
    check("is-heading1" in cls[0] and "is-heading2" in cls[1] and "is-heading3" in cls[2], f"clases: {cls}")


@test
async def bloque_de_codigo_con_resaltado(t):
    await t.open(simple_doc("```rust\nfn main() { println!(\"hola\"); }\n```"))
    html = await t.ev("() => document.querySelector('.node-codeblock').innerHTML")
    check("hljs-" in html, "no hay resaltado de sintaxis")
    check("node-codeblock-copy" in html, "falta el botón Copiar")


@test
async def diagrama_mermaid(t):
    await t.open(simple_doc("```mermaid\ngraph LR\n A --> B\n```", "```mermaid\nesto no es mermaid ((\n```"))
    await t.p.wait_for_function("[...document.querySelectorAll('.node-mermaid')].every(e => e.querySelector('svg') || e.classList.contains('is-error'))", timeout=15000)
    ok = await t.ev("() => [...document.querySelectorAll('.node-mermaid')].map(e => [!!e.querySelector('svg'), e.classList.contains('is-error')])")
    check(ok[0] == [True, False], f"el diagrama válido no se dibujó: {ok}")
    check(ok[1][1], f"el diagrama inválido no mostró error: {ok}")
    stray = await t.ev("() => [...document.body.children].filter(e => /mermaid/.test(e.id)).length")
    check(stray == 0, f"quedaron {stray} dibujos de error de Mermaid sueltos en la página")


@test
async def html_en_el_texto_no_se_ejecuta(t):
    await t.open(simple_doc('<img src=x onerror="window.__xss=1"> <script>window.__xss=2</script> <b>hola</b>'))
    await t.wait(300)
    check(await t.ev("() => window.__xss") is None, "se ejecutó HTML del texto")
    txt = (await t.items())[0]
    check("<script>" in txt, f"el HTML no se mostró como texto: {txt}")


@test
async def enlaces_y_urls(t):
    await t.open(simple_doc("[Rust](https://www.rust-lang.org) y https://example.com/a?b=1."))
    links = await t.ev("() => [...document.querySelectorAll('.node-link')].map(a => a.dataset.href)")
    check(links == ["https://www.rust-lang.org", "https://example.com/a?b=1"], f"links: {links}")


@test
async def autocompletar_enlace_a_item_con_corchetes(t):
    await t.open(simple_doc("Destino especial", "origen"))
    await t.edit("origen")
    await t.type(" [[Destino")
    await t.wait(200)
    n = await t.ev("() => document.querySelectorAll('.Autocomplete .Autocomplete-item, .Autocomplete [class*=item]').length")
    check(n >= 1, "no apareció la lista de [[")
    await t.key("Enter")
    await t.exit()
    s = await t.store()
    check("treedots://node/" in s[1]["content"], f"no se insertó el enlace: {s[1]['content']!r}")


@test
async def tags_se_dibujan_y_se_listan(t):
    await t.open(simple_doc("compra #super", "otra #super y @juan", "nada #ñandú"))
    tags = await t.ev("() => [...document.querySelectorAll('.node-tag')].map(e => e.dataset.tag)")
    check(tags == ["#super", "#super", "@juan", "#ñandú"], f"tags: {tags}")
    await t.ev("() => window.treedots.togglePane('tags')")
    await t.wait(150)
    rows = await t.ev("() => [...document.querySelectorAll('.TagItem')].map(e => e.innerText.replace(/\\s+/g, ' ').trim())")
    check(any(r.startswith("#super") and r.endswith("2") for r in rows), f"panel de tags: {rows}")


@test
async def tipos_de_tag_por_simbolo(t):
    await t.open(simple_doc("@Aldric en &Puerto_Gris con $Llave y %Gremio ?Traidor #misión", "50% de $100, a&b y $x$"))
    tags = await t.ev("() => [...document.querySelectorAll('.node-tag')].map(e => e.dataset.tag)")
    check(tags == ["@aldric", "&puerto_gris", "$llave", "%gremio", "?traidor", "#misión"], f"tags: {tags}")
    check(await t.ev("() => !!document.querySelector('.Node[data-id=\"n1\"] .katex')"), "$x$ dejó de ser fórmula")
    c = await t.ev("() => getComputedStyle(document.querySelector('.node-tag[data-tag=\"&puerto_gris\"]')).color")
    check(c == "rgb(46, 154, 91)", f"color de &lugar: {c}")
    await t.ev("() => window.treedots.togglePane('tags')")
    await t.wait(150)
    groups = await t.ev("() => [...document.querySelectorAll('.TagGroup-sym')].map(e => e.textContent)")
    check(groups == ["@", "#", "&", "$", "%", "?"], f"secciones: {groups}")
    # descripción desde el menú del tag
    await t.p.locator('.node-tag[data-tag="@aldric"]').click(button="right")
    await t.wait(150)
    await t.p.click(".Menu-item:has-text('Agregar descripción')")
    await t.p.fill(".Finder-input", "Guerrero humano")
    await t.key("Enter")
    await t.wait(200)
    check(await t.ev("() => document.querySelector('.node-tag[data-tag=\"@aldric\"]').title") == "Guerrero humano", "sin descripción al pasar el mouse")
    check(await t.ev("() => document.querySelector('.TagItem[data-tag=\"@aldric\"] .TagItem-note').textContent") == "Guerrero humano", "sin descripción en el panel")
    # un tipo nuevo cambia el texto
    await t.ev("() => { const a = window.treedots; a.setSetting('tagTypes', [{sym:'@',name:'Personas',color:'#3b7dd8'},{sym:'+',name:'Hechizos',color:'#ff0000'}]); a.applyTagTypes(); a.outline.renderAll(); }")
    await t.wait(150)
    await t.ev("() => { window.treedots.outline.store.get('n1').content = 'lanza +Bola_de_fuego y #nada'; window.treedots.outline.renderAll(); }")
    await t.wait(100)
    tags = await t.ev("() => [...document.querySelectorAll('.Node[data-id=\"n1\"] .node-tag')].map(e => e.dataset.tag)")
    check(tags == ["+bola_de_fuego"], f"tipo nuevo: {tags}")


@test
async def barra_lateral_ordenar_y_ocultar(t):
    await t.open(simple_doc("uno"))
    order = "() => [...document.querySelectorAll('.Ribbon-top .RibbonButton')].map(b => b.dataset.rib)"
    first = await t.ev(order)
    check(first[:3] == ["files", "bookmarks", "tags"], f"orden inicial: {first}")
    # arrastrar Tags arriba de todo
    tb = await t.p.locator('.RibbonButton[data-rib="tags"]').bounding_box()
    fb = await t.p.locator('.RibbonButton[data-rib="files"]').bounding_box()
    await t.p.mouse.move(tb["x"] + tb["width"] / 2, tb["y"] + tb["height"] / 2)
    await t.p.mouse.down()
    await t.p.mouse.move(fb["x"] + fb["width"] / 2, fb["y"] + 10, steps=6)
    await t.p.mouse.move(fb["x"] + fb["width"] / 2, fb["y"] + 3, steps=2)
    await t.p.mouse.up()
    await t.wait(100)
    now = await t.ev(order)
    check(now[:3] == ["tags", "files", "bookmarks"], f"después de arrastrar: {now}")
    # ocultar Índice con clic derecho
    await t.p.click(".Ribbon", button="right", position={"x": 10, "y": 400})
    await t.p.click(".Menu-item:has-text('Índice')")
    await t.wait(100)
    check("index" not in await t.ev(order), "no se ocultó el Índice")
    # el aviso permite deshacer
    await t.p.click(".Toast-action")
    await t.wait(100)
    check("index" in await t.ev(order), "Deshacer no volvió a mostrar el Índice")
    await t.p.click(".Ribbon", button="right", position={"x": 10, "y": 400})
    await t.p.click(".Menu-item:has-text('Índice')")
    await t.wait(100)
    await t.p.click(".Ribbon", button="right", position={"x": 10, "y": 400})
    await t.p.click(".Menu-item:has-text('Orden por defecto')")
    await t.wait(100)
    check(await t.ev(order) == first, "no volvió al orden de fábrica")


@test
async def varias_bases_de_datos(t):
    await t.open(simple_doc("de la campaña"))
    await t.p.evaluate("() => { localStorage.removeItem('treedots-mock-recent'); localStorage.removeItem('treedots-mock-cur'); }")
    await t.ev("() => window.treedots.setSetting('theme', 'dark')")
    await t.key("Control+Alt+O")
    await t.p.wait_for_selector(".DbRow", timeout=2000)
    check(await t.ev("() => document.querySelectorAll('.DbRow').length") == 1, "una sola base al empezar")
    # renombrar la abierta
    await t.p.click(".DbRow.is-current .DbRow-more")
    await t.p.click(".Menu-item:has-text('Renombrar y descripción')")
    await t.p.fill(".DbEdit input", "Campañas de rol")
    await t.p.fill(".DbEdit textarea", "Las Tierras Grises")
    await t.p.click(".Modal button:has-text('Guardar')")
    await t.wait(200)
    check("Campañas de rol" in await t.ev("() => document.title"), "el título no muestra la base")
    # nueva base
    await t.p.click(".DbFooter button:has-text('Nueva base')")
    await t.p.fill(".Finder-input", "Libros")
    await t.key("Enter")
    await t.p.wait_for_function("() => document.title.includes('Libros')", timeout=3000)
    check(await t.ev("() => window.treedots.docs.length") == 0, "la base nueva no está vacía: " + str(await t.ev("() => window.treedots.docs.map(d => d.title)")) + str(await t.ev("() => localStorage.getItem('treedots-mock-cur')")))
    check(await t.ev("() => window.treedots.settings.theme") == "dark", "no pasó el tema a la base nueva")
    # volver a la primera
    await t.key("Control+Alt+O")
    await t.p.wait_for_selector(".DbRow:not(.is-current)", timeout=2000)
    meta = await t.ev("() => document.querySelector('.DbRow:not(.is-current) .DbRow-meta').textContent")
    check("Las Tierras Grises" in meta and "1 ítem" in meta, f"datos de la otra base: {meta}")
    await t.p.click(".DbRow:not(.is-current)")
    await t.p.wait_for_function("() => document.title.includes('Campañas de rol')", timeout=3000)
    check(await t.ev("() => window.treedots.docs.length") == 1, "no volvió a la base con datos")
    # cambiar de base desde la paleta de comandos
    await t.ev("async () => { const m = await import('./js/features.js'); await m.openPalette(window.treedots); }")
    await t.p.fill(".Palette .Finder-input", "Base: Libros")
    await t.key("Enter")
    await t.p.wait_for_function("() => document.title.includes('Libros')", timeout=3000)
    await t.ev("async () => { const m = await import('./js/features.js'); await m.openPalette(window.treedots); }")
    await t.p.fill(".Palette .Finder-input", "Base: Campañas")
    await t.key("Enter")
    await t.p.wait_for_function("() => document.title.includes('Campañas de rol')", timeout=3000)
    # borrar la otra (no la abierta)
    await t.key("Control+Alt+O")
    await t.p.wait_for_selector(".DbRow:not(.is-current)", timeout=2000)
    await t.p.click(".DbRow:not(.is-current) .DbRow-more")
    await t.p.click(".Menu-item:has-text('Borrar el archivo')")
    await t.p.click(".Modal .Btn.is-danger, .Modal button:has-text('Borrar')")
    await t.wait(300)
    check(await t.ev("() => document.querySelectorAll('.DbRow').length") == 1, "no se borró")


@test
async def zoom_de_ventana_en_barra_de_estado(t):
    await t.open(simple_doc("uno"))
    vis = "() => !document.querySelector('.st-zoom').classList.contains('u-hidden')"
    check(not await t.ev(vis), "se ve el zoom en 100%")
    await t.ev("() => window.treedots.zoomUi(1)")
    await t.wait(100)
    check(await t.ev(vis) and await t.ev("() => document.querySelector('.st-zoom').textContent") == "Zoom 110%", "no muestra el zoom")
    await t.p.click(".st-zoom")
    await t.wait(100)
    check(not await t.ev(vis), "clic no volvió a 100%")


@test
async def relaciones_desde_el_texto(t):
    await t.open(simple_doc(
        "Se sabe que [@Aldric hijo de @Bran y @Elsa — adoptado] desde chico",
        "[@Aldric vive en &Puerto_Gris]",
        "[@Mira hermana de @Aldric] y [%Airu creados por @Eru]",
        "@Aldric hijo de @Varek (sin corchetes no es relación)",
        "ver [@Aldric] o [mapa](treedots://doc/d1)",
        "[@Bran casado con @Elsa]"))
    rels = await t.ev("""async () => { const m = await import('./js/relations.js'); return (await m.allRelations(window.treedots)).map(r => r.from + '|' + r.label + '|' + r.to.join(',') + '|' + r.note); }""")
    check(sorted(rels) == sorted(["@aldric|hijo de|@bran,@elsa|adoptado", "@aldric|vive en|&puerto_gris|", "@mira|hermana de|@aldric|", "%airu|creados por|@eru|", "@bran|casado con|@elsa|"]), f"relaciones: {rels}")
    check(await t.ev("() => document.querySelectorAll('.node-rel').length") == 5, "chips de relación en el texto")
    check(await t.ev("() => document.querySelector('.Node[data-id=\"n0\"] .node-rel').textContent") == "@Aldric hijo de @Bran y @Elsa — adoptado", "el chip muestra el texto sin corchetes")
    # nombre al revés y relación simétrica
    await t.ev("async () => { const m = await import('./js/relations.js'); m.setInverse(window.treedots, 'hijo de', 'padre de'); m.setInverse(window.treedots, 'casado con', 'casado con'); }")
    await t.ev("() => window.treedots.openTagPage('@bran')")
    await t.p.wait_for_selector(".RelRow", timeout=3000)
    rows = await t.ev("() => [...document.querySelectorAll('.RelRow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())")
    check(any(r.startswith("padre de @aldric") for r in rows) and any(r.startswith("casado con @elsa") for r in rows), f"filas de @bran: {rows}")
    check(await t.ev("() => document.querySelector('.RelRow-label.is-sym').textContent") == "casado con", "sin marca de simétrica")
    await t.ev("() => window.treedots.openTagPage('@aldric')")
    await t.p.wait_for_function("() => document.querySelector('.TagPage').dataset.tag === '@aldric' && document.querySelector('.RelRow')", timeout=3000)
    rows = await t.ev("() => [...document.querySelectorAll('.RelRow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())")
    check(any(r.startswith("hijo de @bran, @elsa") for r in rows) and any(r.startswith("← hermana de @mira") for r in rows), f"filas: {rows}")
    await t.p.click(".TagPage-relHead button")
    await t.p.wait_for_selector(".RelPanel .RelNode", timeout=3000)
    n = await t.ev("() => document.querySelectorAll('.RelPanel .RelNode').length")
    check(n == 5, f"nodos en el grafo (nivel 1): {n}")
    await t.p.select_option(".RelPanel-level", "2")
    await t.wait(150)
    check(await t.ev("() => document.querySelectorAll('.RelPanel .RelEdge').length") == 5, "aristas con nivel 2 (Bran–Elsa incluida)")
    # clic en un nodo: su página y el grafo centrado en él
    await t.p.click(".RelPanel .RelNode[aria-label='@bran'] circle")
    await t.wait(300)
    check(await t.ev("() => document.querySelector('.TagPage').dataset.tag") == "@bran", "no abrió la página del nodo")
    check(await t.ev("() => document.querySelector('.RelNode.is-center').getAttribute('aria-label')") == "@bran", "no centró el grafo")
    # zoom con los botones y arrastre del fondo
    tr0 = await t.ev("() => document.querySelector('.RelWorld').getAttribute('transform')")
    await t.p.click(".RelZoom-btn >> nth=1")
    tr1 = await t.ev("() => document.querySelector('.RelWorld').getAttribute('transform')")
    check(tr0 != tr1, "el botón + no acercó")
    box = await t.p.locator(".RelGraph").bounding_box()
    await t.p.mouse.move(box["x"] + 15, box["y"] + 15)
    await t.p.mouse.down(); await t.p.mouse.move(box["x"] + 80, box["y"] + 60, steps=5); await t.p.mouse.up()
    tr2 = await t.ev("() => document.querySelector('.RelWorld').getAttribute('transform')")
    check(tr2 != tr1, "arrastrar no movió el grafo")
    await t.p.click(".RelZoom-btn:has-text('Ajustar')")
    labels = await t.ev("() => [...document.querySelectorAll('.RelEdge-label')].map(x => x.textContent)")
    check("padre de" in labels, f"etiquetas del grafo desde @bran: {labels}")
    # filtrar el grafo por una relación ("hijo de / padre de" van juntas)
    await t.p.select_option(".RelPanel-label", "casado con")
    await t.wait(100)
    check(await t.ev("() => document.querySelectorAll('.RelPanel .RelNode').length") == 2, "el filtro no dejó solo casado con")
    # ⤢ ocupa todo el lugar del documento; abrir un documento lo devuelve a su ancho
    await t.p.click(".RelZoom-btn >> nth=3")
    await t.wait(150)
    check(await t.ev("() => getComputedStyle(document.getElementById('main')).display === 'none' && document.querySelector('.RelPanel').getBoundingClientRect().right >= window.innerWidth - 2"), "ampliar no ocupó todo el lugar")
    # autocompletar la etiqueta dentro de los corchetes
    await t.ev("() => window.treedots.openDoc('d1')")
    await t.wait(200)
    check(await t.ev("() => getComputedStyle(document.getElementById('main')).display !== 'none'"), "el documento quedó tapado por el grafo")
    await t.edit("[@Bran casado con @Elsa]")
    await t.key("End", "Enter")
    await t.type("[@Elsa herm")
    await t.p.wait_for_selector(".Autocomplete-item", timeout=3000)
    check((await t.ev("() => document.querySelector('.Autocomplete-item').textContent")).startswith("hermana de"), "no sugiere la etiqueta")
    await t.key("Enter")
    check(await t.ev("() => document.activeElement.textContent") == "[@Elsa hermana de ", "no completó la etiqueta")


@test
async def relaciones_multiples_al_reves_y_alias(t):
    await t.open(simple_doc(
        "[@Melkor y @Ulmo son %Ainur]",
        "[@Aldric hijo de/padre de @Bran]",
        "[@Bran casado con/= @Elsa]",
        "Al principio @Eru=Ilúvatar=Único cantó",
        "@Ilúvatar habló con @Manwë",
        "luz #modo=oscuro"))
    # en minúscula también es alias
    check(await t.ev("() => [...document.querySelectorAll('.node-tag')].some(e => e.dataset.tag === '#modo' && e.querySelector('.node-alias'))"), "#modo=oscuro no tomado como alias")
    rels = await t.ev("""async () => { const m = await import('./js/relations.js'); return (await m.allRelations(window.treedots)).map(r => r.from + '|' + r.label + '|' + r.to.join(',')); }""")
    check(sorted(rels) == sorted(["@melkor|son|%ainur", "@ulmo|son|%ainur", "@aldric|hijo de|@bran", "@bran|casado con|@elsa"]), f"relaciones: {rels}")
    # el "/padre de" y el "=Ilúvatar" no se ven sin el mouse encima
    check(await t.ev("() => getComputedStyle(document.querySelector('.node-relinv')).display") == "none", "se ve el nombre al revés")
    check(await t.ev("() => getComputedStyle(document.querySelector('.node-alias')).display") == "none", "se ve el alias")
    await t.p.hover(".node-alias >> xpath=..")
    check(await t.ev("() => getComputedStyle(document.querySelector('.node-alias')).display") == "inline", "el alias no aparece al pasar el mouse")
    # @Bran: "padre de @aldric" (escrito en el texto) y simétrica con @Elsa
    await t.ev("() => window.treedots.openTagPage('@bran')")
    await t.p.wait_for_selector(".RelRow", timeout=3000)
    rows = await t.ev("() => [...document.querySelectorAll('.RelRow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())")
    check(any(r.startswith("padre de @aldric") for r in rows) and any(r.startswith("casado con @elsa") for r in rows), f"filas de @bran: {rows}")
    # %Ainur recibe dos
    await t.ev("() => window.treedots.openTagPage('%ainur')")
    await t.p.wait_for_function("() => document.querySelector('.TagPage').dataset.tag === '%ainur' && document.querySelector('.RelRow')", timeout=3000)
    rows = await t.ev("() => [...document.querySelectorAll('.RelRow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())")
    check(any("@melkor" in r and "@ulmo" in r for r in rows), f"filas de %ainur: {rows}")
    # el alias escrito en el texto: @ilúvatar cuenta como @eru
    await t.ev("() => window.treedots.openTagPage('@ilúvatar')")
    await t.p.wait_for_function("() => document.querySelector('.TagPage') && document.querySelector('.TagPage').dataset.tag === '@eru'", timeout=3000)
    n = await t.ev("() => document.querySelector('.Page-sub') && document.querySelector('.Page-sub').textContent")
    check(n and n.startswith("2 menciones"), f"menciones de @eru con su alias: {n}")
    al = await t.ev("() => [...document.querySelectorAll('.TagPage-alias.is-text')].map(e => e.textContent)")
    check(sorted(al) == ["@ilúvatar", "@único"], f"otros nombres escritos en el texto: {al}")
    await t.ev("() => window.treedots.openTagPage('@único')")
    await t.p.wait_for_function("() => document.querySelector('.TagPage').dataset.tag === '@eru'", timeout=3000)
    await t.ev("async () => (await import('./js/tagpage.js')).closePage(window.treedots)")
    # la búsqueda de un alias encuentra los ítems del tag principal
    await t.ev("() => window.treedots.itemFinder('@único')")
    await t.p.wait_for_function("() => document.querySelectorAll('.Finder-item').length >= 2", timeout=3000)
    await t.key("Escape")
    # el autocompletado sugiere el tag principal al escribir un alias
    await t.edit("luz #modo=oscuro")
    await t.key("End")
    await t.type(" @Ún")
    await t.p.wait_for_selector(".Autocomplete-item", timeout=3000)
    ac = await t.ev("() => [...document.querySelectorAll('.Autocomplete-item')].map(e => e.textContent)")
    check(any(x.startswith("@eru") for x in ac), f"autocompletado de alias: {ac}")


@test
async def descripcion_larga_del_tag_se_recorta(t):
    data = simple_doc("habla @eru")
    data["settings"]["tagNotes"] = {"@eru": " ".join(["Ilúvatar es el creador del mundo en el legendarium."] * 30)}
    await t.open(data)
    await t.ev("() => window.treedots.openTagPage('@eru')")
    await t.p.wait_for_selector(".TagPage-desc")
    await t.wait(100)
    h1 = await t.ev("() => document.querySelector('.TagPage-desc').offsetHeight")
    check(h1 < 140 and await t.ev("() => !document.querySelector('.TagPage-more').classList.contains('u-hidden')"), f"no se recortó: {h1}")
    await t.p.click(".TagPage-more")
    h2 = await t.ev("() => document.querySelector('.TagPage-desc').offsetHeight")
    check(h2 > 200, f"Ver más no la abrió: {h2}")
    await t.p.click(".TagPage-more")
    check(await t.ev("() => document.querySelector('.TagPage-desc').offsetHeight") < 140, "Ver menos no la cerró")
    await t.p.click(".TagPage-desc")
    check(await t.ev("() => document.querySelector('.TagPage-desc').offsetHeight") > 200, "al editar no se ve entera")


@test
async def tareas_y_para_hacer(t):
    data = simple_doc("TODO revisar el capítulo", "IDEA: traición de @varek", "todo bien", "comprar pan", "vieja")
    data["nodes"]["n3"]["checkbox"] = True
    data["nodes"]["n4"].update(checkbox=True, checked=True)
    data["nodes"]["n0"]["note"] = "con detalle"
    await t.open(data)
    chips = await t.ev("() => [...document.querySelectorAll('.Node-renderedContent .node-todo')].map(e => e.textContent)")
    check(chips == ["TODO", "IDEA"], f"palabras: {chips}")
    # panel
    await t.ev("() => window.treedots.togglePane('tasks')")
    await t.p.wait_for_selector(".Tasks-row")
    await t.wait(150)
    rows = await t.ev("() => [...document.querySelectorAll('.Tasks-row .Tasks-text')].map(e => e.textContent)")
    check(any("revisar el capítulo" in r for r in rows) and any("comprar pan" in r for r in rows), f"filas: {rows}")
    check(not any("vieja" in r for r in rows), "una tarea hecha aparece en Pendientes")
    check("con detalle" in await t.ev("() => document.querySelector('.Tasks-note').textContent"), "falta la nota")
    badge = await t.ev("() => (document.querySelector('.Ribbon-badge') || {}).textContent")
    check(badge == "3", f"contador: {badge}")
    # filtro por palabra
    await t.ev("() => [...document.querySelectorAll('.Tasks-words .node-todo')].find(e => e.textContent === 'IDEA').click()")
    await t.wait(200)
    n = await t.ev("() => document.querySelectorAll('.Tasks-row > .node-todo').length")
    check(n == 1, f"filtro IDEA dejó {n}")
    # tildar desde el panel
    await t.ev("() => document.querySelector('.Tasks-check').click()")
    await t.wait(300)
    st = await t.ev("() => Object.fromEntries(['n0','n1','n2','n3'].map(k => [k, window.treedots.store.get(k)]))")
    check(st["n3"]["checked"], "no se tildó desde el panel")
    await t.ev("() => [...document.querySelectorAll('.Tasks-tab')].find(e => e.textContent === 'Hechas').click()")
    await t.wait(200)
    done = await t.ev("() => [...document.querySelectorAll('.Tasks-row .Tasks-text')].map(e => e.textContent).join('|')")
    check("comprar pan" in done and "vieja" in done, f"hechas: {done}")
    # menú de la palabra: Listo
    await t.ev("() => document.querySelector('.Node-renderedContent .node-todo').click()")
    await t.wait(150)
    await t.p.click(".Menu-item:has-text('Listo')")
    await t.wait(200)
    st = await t.ev("() => Object.fromEntries(['n0','n1','n2','n3'].map(k => [k, window.treedots.store.get(k)]))")
    check(st["n0"]["content"] == "revisar el capítulo", f"Listo dejó: {st['n0']['content']!r}")
    # Convertir en tarea
    await t.ev("() => document.querySelector('.Node-renderedContent .node-todo').click()")
    await t.wait(150)
    await t.p.click(".Menu-item:has-text('Convertir en tarea')")
    await t.wait(200)
    st = await t.ev("() => Object.fromEntries(['n0','n1','n2','n3'].map(k => [k, window.treedots.store.get(k)]))")
    check(st["n1"]["checkbox"] and st["n1"]["content"].startswith("traición"), f"convertir: {st['n1']}")
    # "[] " pone checkbox
    await t.edit("todo bien", 0)
    await t.type("[] ")
    await t.wait(100)
    st = await t.ev("() => Object.fromEntries(['n0','n1','n2','n3'].map(k => [k, window.treedots.store.get(k)]))")
    check(st["n2"]["checkbox"] and st["n2"]["content"] == "todo bien", f"[] : {st['n2']}")
    check(await t.editing(), "se perdió la edición")
    await t.type("x")
    await t.exit()
    st = await t.ev("() => Object.fromEntries(['n0','n1','n2','n3'].map(k => [k, window.treedots.store.get(k)]))")
    check(st["n2"]["content"] == "xtodo bien", f"caret: {st['n2']['content']!r}")


@test
async def tareas_cruces_con_otros_sistemas(t):
    import datetime
    ayer = (datetime.date.today() - datetime.timedelta(days=2)).isoformat()
    data = simple_doc("PENDIENTE confirmar si @Varek sabe", "algo de @Melkor=Morgoth", "TODO hablar con @Morgoth",
                      f"vence !({ayer})", "espejo uno", "espejo dos")
    data["nodes"]["n3"]["checkbox"] = True
    data["nodes"]["n4"].update(checkbox=True, mirror="g1")
    data["nodes"]["n5"].update(content="espejo uno", checkbox=True, mirror="g1")
    await t.open(data)
    await t.ev("() => window.treedots.togglePane('tasks')")
    await t.p.wait_for_selector(".Tasks-row"); await t.wait(150)
    # espejo una sola vez
    n = await t.ev("() => [...document.querySelectorAll('.Tasks-row .Tasks-text')].filter(e => e.textContent.includes('espejo uno')).length")
    check(n == 1, f"espejo repetido: {n}")
    # contador rojo con vencidas
    check(await t.ev("() => document.querySelector('.Ribbon-badge').classList.contains('is-late')"), "contador sin rojo")
    # filtro con alias: @melkor encuentra @Morgoth
    await t.p.fill(".Tasks-input >> nth=0", "@melkor"); await t.wait(500)
    rows = await t.ev("() => [...document.querySelectorAll('.Tasks-row .Tasks-text')].map(e => e.textContent).join('|')")
    check("hablar con @Morgoth" in rows and "Varek" not in rows, f"alias en el filtro: {rows}")
    # filtro con filtros del buscador
    await t.p.fill(".Tasks-input >> nth=0", "fecha:vencidas"); await t.wait(500)
    rows = await t.ev("() => [...document.querySelectorAll('.Tasks-row .Tasks-text')].map(e => e.textContent).join('|')")
    check(rows.startswith("vence") and "espejo" not in rows, f"fecha:vencidas: {rows}")
    await t.p.fill(".Tasks-input >> nth=0", ""); await t.wait(500)
    # tildar desde el panel ofrece Deshacer
    await t.ev("() => document.querySelector('.Tasks-check').click()"); await t.wait(300)
    check(await t.ev("() => !!document.querySelector('.Toast-action')"), "falta Deshacer")
    await t.ev("() => document.querySelector('.Toast-action').click()"); await t.wait(300)
    check(not await t.ev("() => window.treedots.store.get('n3').checked"), "Deshacer no desmarcó")
    # nueva tarea con "[] " → checkbox sin corchetes
    await t.p.fill(".Tasks-input >> nth=1", "[] comprar dados"); await t.key("Enter"); await t.wait(400)
    inbox = await t.ev("() => [...window.treedots.stores.values()].flatMap(s => [...s.nodes.values()]).filter(n => (n.content || '').includes('comprar dados')).map(n => n.content + ':' + n.checkbox)")
    check(inbox == ["comprar dados:true"], f"[] en nueva tarea: {inbox}")
    # página del tag: filtro Para hacer
    await t.ev("() => window.treedots.openTagPage('@varek')")
    await t.p.wait_for_selector(".TagPage-filter[data-f=todo]")
    await t.p.click(".TagPage-filter[data-f=todo]"); await t.wait(100)
    check(await t.ev("() => !!document.querySelector('.TagPage-item .node-todo')"), "la página del tag no muestra PENDIENTE")


@test
async def borrar_ultimo_documento_limpia_tags(t):
    await t.open(simple_doc("algo #ideas @persona"))
    await t.ev("() => window.treedots.togglePane('tags')")
    await t.wait(150)
    await t.ev("() => { window.treedots.deleteDoc(window.treedots.docs[0]); }")
    await t.wait(150)
    await t.p.click(".Modal .Btn.is-danger, .Modal button:has-text('Eliminar')")
    await t.wait(300)
    n = await t.ev("() => document.querySelectorAll('.TagItem').length")
    check(n == 0, f"quedaron {n} tags después de borrar el único documento")


@test
async def clic_en_tag_filtra(t):
    await t.open(simple_doc("a #x", "b", "c #x"))
    await t.p.locator(".node-tag").first.click(modifiers=["Alt"])
    await t.wait(300)
    vis = await t.items()
    check(vis == ["a #x", "c #x"], f"filtro por tag: {vis}")


@test
async def pagina_de_tag(t):
    data = simple_doc("El Concilio [p. 12](treedots://pdf/f1?ann=a1&page=12) @gandalf", "otra cosa", title="Libro")
    data["nodes"]["c0"] = node("c0", "d1", "n0", 1, "mi nota: @gandalf sabe más #rivendel")
    data["docs"].append(doc("d2", "Diario"))
    data["nodes"]["x0"] = node("x0", "d2", "d2", 1, "Releí sobre @Gandalf hoy")
    await t.open(data)
    await t.ev("() => window.treedots.togglePane('tags')")
    await t.wait(200)
    groups = await t.ev("() => [...document.querySelectorAll('.TagGroup-name')].map(e => e.textContent)")
    check(groups == ["Personas", "Temas"], f"grupos: {groups}")
    await t.p.click('.TagItem[data-tag="@gandalf"]')
    await t.p.wait_for_selector(".TagPage", timeout=3000)
    check(await t.ev("() => getComputedStyle(document.querySelector('.Document')).display") == "none", "el documento sigue visible")
    sub = await t.ev("() => document.querySelector('.Page-sub').textContent")
    check(sub == "3 menciones en 2 documentos", f"sub: {sub}")
    docs = await t.ev("() => [...document.querySelectorAll('.TagPage-doc')].map(e => e.textContent)")
    check(docs == ["Libro", "Diario"], f"documentos: {docs}")
    ctx = await t.ev("() => [...document.querySelectorAll('.TagPage-item')].map(e => [e.classList.contains('is-cita'), (e.querySelector('.TagPage-context') || {}).textContent || '', (e.querySelector('.TagPage-page') || {}).textContent || ''])")
    check(ctx == [[True, "", "p. 12"], [False, "↳ El Concilio @gandalf", "p. 12"], [False, "", ""]], f"menciones: {ctx}")
    # filtros
    await t.p.click('.TagPage-filter[data-f="citas"]'); await t.wait(50)
    check(await t.ev("() => document.querySelectorAll('.TagPage-item').length") == 1, "filtro de citas")
    await t.p.click('.TagPage-filter[data-f="notes"]'); await t.wait(50)
    check(await t.ev("() => document.querySelectorAll('.TagPage-item').length") == 2, "filtro de notas")
    # descripción guardada
    await t.p.fill(".TagPage-desc", "Mago gris, Istar.")
    await t.p.click(".Page-title")
    await t.wait(100)
    check(await t.ev("() => window.treedots.settings.tagNotes['@gandalf']") == "Mago gris, Istar.", "no se guardó la descripción")
    # relacionados -> otra página
    rel = await t.ev("() => [...document.querySelectorAll('.TagPage-rel > span')].map(e => e.textContent)")
    check(rel == ["#rivendel"], f"relacionados: {rel}")
    await t.p.click(".TagPage-rel")
    await t.p.wait_for_selector('.TagPage[data-tag="#rivendel"]', timeout=3000)
    await t.p.click(".Page-back")
    await t.wait(100)
    check(await t.ev("() => !document.querySelector('.TagPage') && getComputedStyle(document.querySelector('.Document')).display !== 'none'"), "Volver no cerró la página")
    # clic en el tag de un ítem abre la página; clic en una mención va al ítem
    await t.p.locator('.Node[data-id="n0"] .node-tag').first.click()
    await t.p.wait_for_selector('.TagPage[data-tag="@gandalf"]', timeout=3000)
    check(await t.ev("() => document.querySelector('.TagPage-desc').value") == "Mago gris, Istar.", "la descripción no quedó")
    await t.p.locator(".TagPage-item").nth(2).click()
    await t.wait(300)
    check(await t.ev("() => window.treedots.store.id === 'd2' && !document.querySelector('.TagPage')"), "la mención no llevó al ítem")


@test
async def cronologia(t):
    data = simple_doc("Bilbo cumple 111 !!(T.E. 3001) #comarca", "Caída de Sauron !!(T.E. 3019-03-25)", "Forja de los anillos !!(S.E. 1600)", "Concilio !!(T.E. 3018-10-25) @elrond", title="Tolkien")
    data["docs"].append(doc("d2", "Silmarillion"))
    data["nodes"]["x0"] = node("x0", "d2", "d2", 1, "Despertar de los elfos !!(E.A. 1050)")
    data["nodes"]["x1"] = node("x1", "d2", "d2", 2, "Comienza la edad !!(S.E.)")
    data["settings"] = {"bookEras": "E.A., S.E., T.E., C.E."}
    await t.open(data)
    chip = await t.ev("() => document.querySelector('.Node[data-id=\"n1\"] .node-bookdate').textContent")
    check(chip == "⌛ T.E. 3019-03-25", f"chip: {chip}")
    await t.key("Control+Shift+t")
    await t.p.wait_for_selector(".Chrono", timeout=3000)
    rows = await t.ev("() => [...document.querySelectorAll('.Chrono-era, .Chrono-date')].map(e => e.textContent)")
    check(rows == ["E.A.", "E.A. 1050", "S.E.", "S.E.", "S.E. 1600", "T.E.", "T.E. 3001", "T.E. 3018-10-25", "T.E. 3019-03-25"], f"orden: {rows}")
    # filtros por documento y por tag
    await t.p.select_option(".Chrono-sel >> nth=0", "d2")
    check(await t.ev("() => document.querySelectorAll('.Chrono-item').length") == 2, "filtro por documento")
    await t.p.select_option(".Chrono-sel >> nth=0", "")
    await t.p.select_option(".Chrono-sel >> nth=1", "@elrond")
    check(await t.ev("() => [...document.querySelectorAll('.Chrono-date')].map(e => e.textContent)") == ["T.E. 3018-10-25"], "filtro por tag")
    # clic en una fecha lleva al ítem
    await t.p.click(".Chrono-item")
    await t.wait(300)
    check(await t.ev("() => !document.querySelector('.Chrono') && window.treedots.outline.editing && window.treedots.outline.editing.id") == "n3", "no fue al ítem")
    await t.exit()
    # clic en el chip abre la cronología en ese año
    await t.p.click('.Node[data-id="n0"] .node-bookdate')
    await t.p.wait_for_selector(".Chrono-item.is-target", timeout=3000)
    check(await t.ev("() => document.querySelector('.Chrono-item.is-target').dataset.bd") == "T.E. 3001", "no marcó el año")
    await t.key("Escape"); await t.wait(100)
    check(await t.ev("() => !document.querySelector('.Chrono')"), "Esc no cerró la cronología")
    # menú del ítem: Fecha en la cronología…
    await open_item_menu(t, "n2")
    await menu_pick(t, "Fecha en la cronología…")
    await t.p.fill(".Finder-input", "S.E. 1697")
    await t.key("Enter"); await t.wait(150)
    c = await t.ev("() => window.treedots.store.get('n2').content")
    check(c == "Forja de los anillos !!(S.E. 1697)", f"contenido: {c}")
    # sin eras: ordena por número
    await t.ev("() => window.treedots.setSetting('bookEras', '')")
    err = await t.ev("async () => { try { await window.treedots.openChronology(); return ''; } catch (e) { return String(e.stack); } }")
    check(not err, err)
    rows = await t.ev("() => [...document.querySelectorAll('.Chrono-date')].map(e => e.textContent)")
    check(len(rows) == 6, f"sin eras: {rows}")
    check(rows[0] == "S.E." and rows[1] == "E.A. 1050" and rows[2] == "S.E. 1697" and rows[-1] == "T.E. 3019-03-25" and not await t.ev("() => document.querySelector('.Chrono-era')"), f"sin eras: {rows}")


@test
async def cronologia_general_y_antes_de_cristo(t):
    await t.open(simple_doc("Revolución !!(1810-05-25)", "Alejandro !!(300 a.C.)", "César !!(44 BC)", "Hoy !!(2024)"))
    await t.ev("() => window.treedots.openChronology()")
    await t.p.wait_for_selector(".Chrono-item", timeout=3000)
    order = await t.ev("() => [...document.querySelectorAll('.Chrono-date')].map(e => e.textContent)")
    check(order == ["300 a.C.", "44 BC", "1810-05-25", "2024"], f"orden: {order}")
    check(await t.ev("() => document.querySelector('.Page-sub').textContent") == "4 fechas", "subtítulo")


@test
async def alias_de_tags(t):
    data = simple_doc("Aragorn llega @aragorn", "En Bree lo llaman @trancos", "Elfos #rivendel", "Otra vez @trancos #imladris")
    await t.open(data)
    await t.ev("() => window.treedots.openTagPage('@aragorn')")
    await t.p.wait_for_selector(".TagPage", timeout=3000)
    await t.p.click(".TagPage-addAlias")
    await t.p.fill(".Finder-input", "@Trancos")
    await t.key("Enter")
    await t.p.wait_for_function("() => document.querySelector('.Page-sub') && document.querySelector('.Page-sub').textContent.startsWith('3 menciones')", timeout=3000)
    check(await t.ev("() => window.treedots.settings.tagAliases['@trancos']") == "@aragorn", "no se guardó el alias")
    check(await t.ev("() => [...document.querySelectorAll('.TagPage-alias > span:first-child')].map(e => e.textContent)") == ["@trancos"], "no muestra el alias")
    # clic en el alias dentro de un ítem abre la página principal
    await t.p.click(".Page-back")
    await t.p.locator('.Node[data-id="n1"] .node-tag').click()
    await t.p.wait_for_selector('.TagPage[data-tag="@aragorn"]', timeout=3000)
    # el panel suma el alias al principal
    await t.ev("() => window.treedots.togglePane('tags')")
    await t.wait(200)
    rows = await t.ev("() => [...document.querySelectorAll('.TagItem')].map(e => e.dataset.tag + ':' + e.querySelector('.TagItem-count').textContent)")
    check("@aragorn:3" in rows and not any(r.startswith("@trancos") for r in rows), f"panel: {rows}")
    # un alias de #
    await t.ev("() => window.treedots.openTagPage('#rivendel')")
    await t.p.wait_for_selector('.TagPage[data-tag="#rivendel"]', timeout=3000)
    await t.p.click(".TagPage-addAlias")
    await t.p.fill(".Finder-input", "#imladris")
    await t.key("Enter")
    await t.p.wait_for_function("() => document.querySelector('.Page-sub').textContent.startsWith('2 menciones')", timeout=3000)
    # relacionados usa el nombre principal
    await t.ev("() => window.treedots.openTagPage('@aragorn')")
    await t.p.wait_for_selector('.TagPage[data-tag="@aragorn"]', timeout=3000)
    rel = await t.ev("() => [...document.querySelectorAll('.TagPage-rel > span')].map(e => e.textContent)")
    check(rel == ["#rivendel"], f"relacionados: {rel}")
    # quitar el alias
    await t.p.click(".TagPage-aliasX")
    await t.p.wait_for_function("() => document.querySelector('.Page-sub').textContent.startsWith('1 mención')", timeout=3000)


@test
async def espejos_de_items(t):
    data = {"docs": [doc("d1", "Resumen"), doc("d2", "Personajes", 2)],
            "nodes": {"n0": node("n0", "d1", "d1", 1, "Cita: no todo lo que es oro reluce"),
                      "n1": node("n1", "d1", "d1", 2, "Capítulo 10"),
                      "p0": node("p0", "d2", "d2", 1, "Aragorn")},
            "images": {}, "settings": {}}
    await t.open(data)
    await t.ev("() => window.treedots.openDoc('d1')")
    await t.wait(150)
    await open_item_menu(t, "n0")
    await menu_pick(t, "Copiar como espejo")
    # pegar en otro documento, debajo de Aragorn
    await t.ev("() => window.treedots.openDoc('d2')")
    await t.wait(150)
    await open_item_menu(t, "p0")
    await menu_pick(t, "Pegar espejo aquí")
    await t.wait(150)
    st = await t.store()
    check([x["content"] for x in st] == ["Aragorn", "Cita: no todo lo que es oro reluce"], f"no pegó el espejo: {st}")
    m = st[1]["id"]
    check(await t.ev("id => document.querySelector(`.Node[data-id='${id}'] > .Node-self`).classList.contains('is-mirror')", m), "el bullet no se ve como espejo")
    # editar el espejo cambia el original (el otro documento)
    await t.edit("Cita")
    await t.type(" (Gandalf)")
    await t.exit()
    await t.ev("() => Promise.all([...window.treedots.stores.values()].map(s => s.flush()))")
    await t.wait(100)
    check(await t.ev("() => window.treedots.stores.get('d1').get('n0').content") == "Cita: no todo lo que es oro reluce (Gandalf)", "no cambió el original en memoria")
    check((await t.ev("() => JSON.parse(localStorage.getItem('treedots-mock')).nodes.n0.content")).endswith("(Gandalf)"), "no se guardó en el original")
    # en el mismo documento: atajo Ctrl+Alt+V pega otro espejo, y editar uno redibuja el otro
    await t.ev("() => window.treedots.openDoc('d1')")
    await t.wait(150)
    check("(Gandalf)" in (await t.items())[0], "el original no muestra el cambio")
    await t.edit("Capítulo")
    await t.key("Control+Alt+v")
    await t.wait(150)
    st = await t.store()
    check(len(st) == 3 and st[2]["content"].endswith("(Gandalf)"), f"atajo de pegar espejo: {st}")
    await t.edit(0)
    await t.key("Control+Enter")
    await t.wait(120)
    vis = await t.ev("() => [...document.querySelectorAll('.Node.is-checked')].length")
    check(vis == 2, f"completar no llegó al otro espejo ({vis})")
    await t.exit()
    await t.key("Control+z")
    await t.wait(150)
    check(await t.ev("() => [...window.treedots.store.nodes.values()].filter(n => n.checked).length") == 0, "deshacer no volvió atrás los espejos")
    check(await t.ev("() => window.treedots.stores.get('d2').get(Object.keys(JSON.parse(localStorage.getItem('treedots-mock')).nodes).find(k => k !== 'n0' && k !== 'n1' && k !== 'p0' && window.treedots.stores.get('d2').get(k))).checked") is False, "el espejo del otro documento quedó completado")
    # otros lugares: lleva al otro documento
    await open_item_menu(t, "n0")
    await menu_pick(t, "Otros lugares del espejo…")
    await t.wait(200)
    labels = await t.ev("() => [...document.querySelectorAll('.Menu .Menu-label')].map(e => e.textContent)")
    check(len(labels) == 2 and any(l.startswith("Personajes") for l in labels), f"lugares: {labels}")
    await t.p.click(".Menu-item >> text=Personajes")
    await t.wait(200)
    check(await t.ev("() => window.treedots.store.id") == "d2", "no fue al otro lugar")
    # desvincular: deja de seguir los cambios
    await open_item_menu(t, m)
    await menu_pick(t, "Desvincular espejo")
    await t.wait(100)
    check(await t.ev("id => window.treedots.store.get(id).mirror", m) == "", "no se desvinculó")
    # duplicar no crea espejos
    await t.ev("() => window.treedots.openDoc('d1')")
    await t.wait(150)
    await open_item_menu(t, "n1")
    await menu_pick(t, "Duplicar")
    await t.wait(100)
    check(await t.ev("() => [...window.treedots.store.nodes.values()].filter(n => n.mirror).length") == 2, "duplicar copió el espejo")


async def foco(t):
    return await t.ev("() => { const a = document.activeElement; return a ? { cls: a.className || a.tagName, name: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40) } : null }")


@test
async def accesibilidad_con_teclado(t):
    data = simple_doc("uno", "dos", "tres #tema")
    data["docs"].append(doc("d2", "Otro", 2))
    data["nodes"]["o1"] = node("o1", "d2", "d2", 1, "primero del otro")
    data["nodes"]["o2"] = node("o2", "d2", "o1", 1, "hijo")
    await t.open(data)
    # F6: barra lateral -> panel -> documento
    await t.key("F6")
    check("RibbonButton" in (await foco(t))["cls"], f"F6 no fue a la barra: {await foco(t)}")
    await t.key("F6")
    f = await foco(t)
    check("DocumentItem-header" in f["cls"] and f["name"] == "Prueba", f"F6 no fue al panel: {f}")
    # flechas en la lista y Enter abre (el foco pasa al documento)
    await t.key("ArrowDown")
    check((await foco(t))["name"] == "Otro", "flecha abajo en el panel")
    await t.key("Enter")
    await t.wait(250)
    check(await t.ev("() => window.treedots.store.id") == "d2", "Enter no abrió el documento")
    check(await t.ev("() => !!window.treedots.outline.editing"), "el foco no pasó al documento")
    # Shift+F10 abre el menú del ítem con foco en la primera opción; flechas y Esc vuelve al ítem
    await t.key("Shift+F10")
    await t.wait(120)
    check((await foco(t))["cls"].startswith("Menu-item"), f"el menú no tomó el foco: {await foco(t)}")
    await t.key("ArrowDown")
    await t.key("Escape")
    await t.wait(80)
    ed = await t.editing()
    check(ed and ed["id"] == "o1" and await t.ev("() => document.activeElement === window.treedots.outline.editing.el"), f"Esc no devolvió el foco al ítem: {ed} {await foco(t)}")
    # elegir una opción con Enter: "Agregar nota"
    await t.key("Shift+F10")
    await t.wait(120)
    for _ in range(12):
        if (await foco(t))["name"].startswith("Agregar nota"):
            break
        await t.key("ArrowDown")
    await t.key("Enter")
    await t.wait(120)
    check((await t.editing() or {}).get("field") == "note", "Enter en el menú no ejecutó la opción")
    await t.exit()
    # submenú con flecha derecha
    await t.edit(0)
    await t.key("Shift+F10")
    await t.wait(120)
    for _ in range(30):
        if (await foco(t))["name"].startswith("Ver y plegar"):
            break
        await t.key("ArrowDown")
    await t.key("ArrowRight")
    await t.wait(80)
    check(await t.ev("() => document.querySelectorAll('.Menu').length") == 2 and (await foco(t))["name"].startswith("Colapsar todo"), f"submenú: {await foco(t)}")
    await t.key("ArrowLeft")
    check((await foco(t))["name"].startswith("Ver y plegar"), "flecha izquierda no volvió al menú")
    await t.key("Escape")
    await t.exit()
    # Configuración: el índice se recorre con flechas
    await t.key("Control+,")
    await t.wait(300)
    await t.p.focus(".SettingsNav-item")
    await t.key("ArrowDown")
    f = await foco(t)
    check("SettingsNav-item" in f["cls"] and "is-active" in f["cls"], f"índice de configuración: {f}")
    await t.key("Escape")
    await t.wait(150)
    # ventana: el foco entra y Tab no se escapa
    await t.ev("() => { import('./js/ui.js').then(m => m.confirmDialog('¿Seguro?')); }")
    await t.wait(100)
    check(await t.ev("() => document.querySelector('.Modal').contains(document.activeElement)"), "el foco no entró a la ventana")
    for _ in range(5):
        await t.key("Tab")
    check(await t.ev("() => document.querySelector('.Modal').contains(document.activeElement)"), "Tab se escapó de la ventana")
    check(await t.ev("() => document.querySelector('.Modal').getAttribute('role')") == "dialog", "la ventana no tiene rol")
    await t.key("Escape")


@test
async def lector_de_pantalla_nombres_y_roles(t):
    data = simple_doc("padre", "otro #tema", "# Título", title="Prueba")
    data["nodes"]["h1"] = node("h1", "d1", "n0", 1, "hijo", checkbox=True)
    data["nodes"]["n0"]["collapsed"] = True
    await t.open(data)
    unnamed_js = """() => [...document.querySelectorAll('button, [role=button], a[href], [role=menuitem], [role=treeitem]:not(.Node), [role=option], select, input:not([type=hidden])')]
        .filter(e => e.offsetParent).filter(e => !(e.getAttribute('aria-label') || e.textContent.trim() || e.getAttribute('title') || e.getAttribute('placeholder') || (e.labels && e.labels.length) || e.closest('label')))
        .map(e => e.outerHTML.slice(0, 100))"""
    bad = []
    for pane in ["files", "bookmarks", "tags", "index", "templates"]:
        await t.ev(f"() => window.treedots.togglePane('{pane}')")
        await t.wait(120)
        bad += await t.ev(unnamed_js)
    await open_item_menu(t, "n1")
    bad += await t.ev(unnamed_js)
    await t.key("Escape")
    await t.key("Control+,")
    await t.wait(300)
    bad += await t.ev(unnamed_js)
    await t.key("Escape")
    check(not bad, f"controles sin nombre: {bad[:5]}")
    # el documento es un árbol: plegado y tildes se anuncian
    roles = await t.ev("""() => { const n = document.querySelector('.Node[data-id=n0]');
        return [document.querySelector('.Document-children').getAttribute('role'), n.getAttribute('role'), n.getAttribute('aria-expanded')]; }""")
    check(roles == ["tree", "treeitem", "false"], f"roles del documento: {roles}")
    await t.ev("() => window.treedots.outline.toggleCollapse('n0', false)")
    await t.wait(80)
    check(await t.ev("() => document.querySelector('.Node[data-id=n0]').getAttribute('aria-expanded')") == "true", "aria-expanded no cambia")
    check(await t.ev("() => document.querySelector('.Node[data-id=h1]').getAttribute('aria-checked')") == "false", "checkbox sin aria-checked")
    # avisos que se leen
    await t.ev("() => import('./js/ui.js').then(m => m.toast('hola'))")
    check(await t.ev("() => document.querySelector('.Toast').getAttribute('role')") == "status", "los avisos no se anuncian")
    # zonas con nombre
    check(await t.ev("() => ['#ribbon', '#pane', '#main'].every(s => document.querySelector(s).getAttribute('aria-label'))"), "zonas sin nombre")


@test
async def citas_y_formulas(t):
    await t.open(simple_doc("> No todo lo que es oro reluce\n> ni toda la gente errante anda perdida",
                            "Energía $E=mc^2$ y precio $100 y $200",
                            "$$\\frac{1}{3}$$",
                            "Mal escrita $\\frac{1$ sigue"))
    await t.p.wait_for_function("() => !!window.katex", timeout=3000)
    await t.ev("() => window.treedots.outline.renderAll()")
    await t.wait(100)
    q = await t.ev("() => { const b = document.querySelector('.Node[data-id=n0] .node-quote'); return b && [b.tagName, b.innerText]; }")
    check(q and q[0] == "BLOCKQUOTE" and "errante" in q[1] and ">" not in q[1], f"cita: {q}")
    check(await t.ev("() => document.querySelectorAll('.Node[data-id=n1] .katex').length") == 1, "fórmula en línea")
    check("$100 y $200" in (await t.items())[1], "tomó los precios como fórmula")
    check(await t.ev("() => !!document.querySelector('.Node[data-id=n2] .node-math.is-display .katex-display')"), "fórmula centrada")
    check(await t.ev("() => !!document.querySelector('.Node[data-id=n1] math')"), "sin MathML para el lector de pantalla")
    # una fórmula mal escrita no rompe el ítem
    check("sigue" in (await t.items())[3], "fórmula con error rompió el ítem")
    # al editar se ve el texto tal cual
    await t.edit(0)
    check((await t.editing())["text"].startswith("> No todo"), "al editar no se ve el > ")
    await t.exit()
    # tema oscuro: la barra de la cita cambia de color
    light = await t.ev("() => getComputedStyle(document.querySelector('.node-quote')).borderLeftColor")
    await t.key("Control+Shift+d")
    await t.wait(150)
    dark = await t.ev("() => getComputedStyle(document.querySelector('.node-quote')).borderLeftColor")
    check(light != dark, "la cita no cambia con el tema")
    # exportación HTML: cita y fórmula con su CSS
    html = await t.ev("async () => { const m = await import('./js/features.js'); return m.buildExportHtml(window.treedots); }")
    check("<blockquote class=\"node-quote\"" in html and "class=\"katex\"" in html and "KaTeX_Main" in html, "exportación sin citas o fórmulas")
    # la paleta tiene los comandos nuevos
    await t.edit(1)
    await t.ev("() => window.treedots.cmd.palette()")
    await t.wait(150)
    await t.type("espejo")
    labels = await t.ev("() => [...document.querySelectorAll('.Palette-list .hit')].map(e => e.textContent)")
    check("Copiar ítem como espejo" in labels, f"paleta: {labels}")
    await t.key("Escape")


@test
async def documento_enorme_se_dibuja_en_tandas(t):
    data = simple_doc(*[f"ítem {i}" for i in range(3000)])
    await t.open(data)
    first = await t.ev("() => document.querySelectorAll('.Node[data-id^=n]').length")
    # editar uno que quizás todavía no se dibujó: termina el dibujo y lo encuentra
    await t.ev("() => window.treedots.goTo('d1', 'n2990')")
    await t.wait(100)
    check(await t.ev("() => window.treedots.outline.editing && window.treedots.outline.editing.id") == "n2990", "no editó un ítem del final")
    total = await t.ev("() => document.querySelectorAll('.Node[data-id^=n]').length")
    check(total == 3000, f"ítems dibujados: {total}")
    # al volver a dibujar, primero una parte y después el resto solo
    await t.exit()
    await t.ev("() => window.treedots.outline.renderAll({ keepScroll: false })")
    first = await t.ev("() => document.querySelectorAll('.Node[data-id^=n]').length")
    check(first < 3000, f"dibujó todo de una: {first}")
    await t.p.wait_for_function("() => document.querySelectorAll('.Node[data-id^=n]').length === 3000", timeout=5000)
    order = await t.ev("() => [...document.querySelectorAll('.Node[data-id^=n]')].slice(-3).map(e => e.dataset.id)")
    check(order == ["n2997", "n2998", "n2999"], f"orden: {order}")
    # una operación en el medio del dibujo no duplica ni pierde ítems
    await t.ev("() => window.treedots.outline.renderAll({ keepScroll: false })")
    await t.ev("() => { const o = window.treedots.outline; o.op(() => o.store.update('n2500', { content: 'cambiado' })); }")
    await t.p.wait_for_function("() => document.querySelectorAll('.Node[data-id^=n]').length === 3000", timeout=5000)
    check(await t.ev("() => new Set([...document.querySelectorAll('.Node[data-id^=n]')].map(e => e.dataset.id)).size") == 3000, "ítems duplicados")
    check("cambiado" in await t.ev("() => document.querySelector('.Node[data-id=\"n2500\"] .Node-renderedContent').textContent"), "no se vio el cambio")


@test
async def fecha_con_signo_de_exclamacion(t):
    await t.open(simple_doc("reunión"))
    await t.edit("reunión")
    await t.type(" !")
    await t.wait(150)
    check(await t.ev("() => !!document.querySelector('.DatePicker')"), "no se abrió el selector de fecha")
    await t.key("Enter")
    await t.exit()
    s = await t.store()
    check("!(" in s[0]["content"], f"no se insertó la fecha: {s[0]['content']!r}")
    check(await t.ev("() => !!document.querySelector('.node-time')"), "la fecha no se dibujó como píldora")


# ================================================================ ESTRUCTURA Y NAVEGACIÓN


def tree_doc():
    nodes = {
        "p": node("p", "d1", "d1", 1, "padre"),
        "h1": node("h1", "d1", "p", 1, "hijo 1"),
        "h2": node("h2", "d1", "p", 2, "hijo 2"),
        "n": node("n", "d1", "h2", 1, "nieto"),
        "o": node("o", "d1", "d1", 2, "otro"),
    }
    return {"docs": [doc("d1", "Árbol")], "nodes": nodes, "images": {}, "settings": {}}


@test
async def hilo_de_bullets(t):
    await t.open(tree_doc())
    await t.edit("nieto")
    await t.wait(100)
    th = await t.ev("() => [...document.querySelectorAll('.Node-self.is-threaded')].map(e => e.closest('.Node').dataset.id)")
    check(th == ["p", "h2", "n"], f"bullets del hilo: {th}")
    d = await t.ev("() => document.querySelector('.ThreadLayer path')?.getAttribute('d') || ''")
    check(d.count("M") == 2, f"la línea del hilo no se dibujó bien: {d!r}")
    if os.environ.get("TD_SHOTS"): await t.p.screenshot(path="/tmp/shot_hilo.png")
    await t.exit()
    await t.wait(100)
    check(await t.ev("() => !document.querySelector('.ThreadLayer') || !document.querySelector('.ThreadLayer').isConnected"), "el hilo quedó dibujado sin ítem activo")
    # se puede apagar
    await t.ev("() => { treedots.settings.threading = false; }")
    await t.edit("nieto")
    await t.wait(100)
    check(await t.ev("() => document.querySelectorAll('.Node-self.is-threaded').length") == 0, "el hilo sigue con la opción apagada")


@test
async def nota_con_zoom_va_debajo(t):
    nodes = {"p": node("p", "d1", "d1", 1, "Mitología y Cosmología", note="Eru, Ainur, creación del mundo, origen del universo y naturaleza de Arda. Más texto largo para que ocupe."), "h": node("h", "d1", "p", 1, "hijo")}
    await t.open({"docs": [doc("d1", "Doc")], "nodes": nodes, "images": {}, "settings": {}})
    await t.ev("() => treedots.outline.zoom('p')")
    await t.wait(300)
    r = await t.ev("() => { const a = document.querySelector('.Document-title').getBoundingClientRect(); const b = document.querySelector('.Document-titleNote').getBoundingClientRect(); return [a.bottom, b.top, a.left, b.left]; }")
    check(r[1] >= r[0] - 1 and abs(r[2] - r[3]) < 2, f"la nota no quedó debajo del título: {r}")
    if os.environ.get("TD_SHOTS"): await t.p.screenshot(path="/tmp/zz.png", clip={"x": 400, "y": 0, "width": 600, "height": 250})


@test
async def vista_previa_de_adjunto_con_ctrl(t):
    png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAF0lEQVR4nGP8z4AfMOGVZRhVMKpg+CgAAA0ZAR/1m3BnAAAAAElFTkSuQmCC"
    data = simple_doc("[foto.png](tdimg:img1)")
    data["images"] = {"img1": png}
    await t.open(data)
    await t.p.hover(".node-file")
    await t.wait(100)
    check(await t.ev("() => !document.querySelector('.FilePreview')"), "la vista previa apareció sin Ctrl")
    await t.p.keyboard.down("Control")
    await t.wait(150)
    check(await t.ev("() => !!document.querySelector('.FilePreview img')"), "no apareció la vista previa con Ctrl")
    await t.p.keyboard.up("Control")
    await t.wait(100)
    check(await t.ev("() => !document.querySelector('.FilePreview')"), "la vista previa no se cerró al soltar Ctrl")


@test
async def enlace_a_item_con_cabecera_sin_numerales(t):
    await t.open(simple_doc("### Eru", "ver [### Eru](treedots://node/n0?doc=d1)"))
    txt = await t.ev("() => document.querySelector('.node-link').textContent")
    check(txt == "Eru", f"texto del enlace: {txt!r}")


SUBMENUS = ["Ver y plegar", "Insertar", "Mover y ordenar", "Espejo", "Proteger y agrupar", "Más"]


async def menu_pick(t, label):
    """Hace clic en una opción del menú del ítem, aunque esté dentro de un submenú."""
    loc = t.p.locator(f".Menu-item >> text={label}")
    if not (await loc.count() and await loc.first.is_visible()):
        for sub in SUBMENUS:
            row = t.p.locator(".Menu-item", has=t.p.locator(".Menu-label", has_text=sub)).first
            if not await row.count():
                continue
            await row.hover()
            await t.wait(80)
            if await loc.count() and await loc.first.is_visible():
                break
    await loc.first.click()


async def open_item_menu(t, node_id):
    await t.p.hover(f'.Node[data-id="{node_id}"] > .Node-self')
    await t.p.click(f'.Node[data-id="{node_id}"] > .Node-self [data-action="menu"]', force=True)
    await t.wait(150)


@test
async def paleta_de_comandos(t):
    await t.open(simple_doc("uno"))
    await t.key("Control+Shift+P")
    await t.wait(150)
    check(await t.ev("() => !!document.querySelector('.Palette')"), "no se abrió la paleta")
    await t.type("tema")
    first = await t.ev("() => document.querySelector('.Palette .Finder-item.is-active .hit').textContent")
    check("tema" in first.lower(), f"primer resultado: {first!r}")
    await t.key("Enter")
    await t.wait(200)
    check(await t.ev("() => document.body.classList.contains('theme-dark')"), "el comando no cambió el tema")
    # Ctrl+K fuera del editor también la abre; dentro del editor sigue siendo "enlace"
    await t.key("Control+k")
    await t.wait(150)
    check(await t.ev("() => !!document.querySelector('.Palette')"), "Ctrl+K no abrió la paleta")
    await t.key("Escape")


@test
async def copias_de_seguridad(t):
    await t.open(simple_doc("uno"))
    await t.key("Control+Shift+P")
    await t.type("copia de seguridad ahora")
    await t.key("Enter")
    await t.wait(400)
    n = await t.ev("() => JSON.parse(localStorage.getItem('treedots-mock')).backups || 0")
    check(n == 1, f"no se hizo la copia: {n}")
    check(await t.ev("() => !!treedots.settings.lastBackup"), "no se anotó la fecha de la última copia")
    await t.key("Control+,")
    await t.wait(300)
    txt = await t.ev("() => document.querySelector('.SettingsPage').innerText")
    check("Copias automáticas" in txt and "Cuántas conservar" in txt, "faltan las opciones de copias en la configuración")


@test
async def historial_del_item(t):
    await t.open(simple_doc("versión uno", "otro"))
    await t.edit("versión uno")
    await t.key("Control+a")
    await t.type("versión dos")
    await t.edit("otro")          # pasar a otro ítem termina la edición
    await t.wait(100)
    await t.edit("versión dos")
    await t.key("Control+a")
    await t.type("versión tres")
    await t.exit(); await t.flush()
    await open_item_menu(t, "n0")
    await menu_pick(t, "Historial")
    await t.wait(300)
    got = await t.ev("() => [...document.querySelectorAll('.History-content')].map(e => e.textContent)")
    check(got == ["versión tres", "versión dos", "versión uno"], f"versiones: {got}")
    await t.p.click(".History-item:not(.is-current) >> nth=1 >> .Btn")
    await t.wait(200)
    check((await t.items())[0] == "versión uno", f"no restauró: {await t.items()}")


@test
async def ctrl_s_guarda_version(t):
    await t.open(simple_doc("antes", "otro"))
    await t.edit("antes")
    await t.key("Control+a")
    await t.type("a mano")
    await t.key("Control+s")
    await t.wait(300)
    await t.type(" y después")
    await t.exit(); await t.flush()
    await open_item_menu(t, "n0")
    await menu_pick(t, "Historial")
    await t.wait(300)
    got = await t.ev("() => [...document.querySelectorAll('.History-item')].map(e => [e.querySelector('.History-content').textContent, !!e.querySelector('.History-tag')])")
    check(got == [["a mano y después", False], ["a mano", True], ["antes", False]], f"versiones: {got}")


@test
async def fuentes_extra(t):
    await t.open(simple_doc("hola"))
    await t.key("Control+,")
    await t.wait(300)
    await t.p.select_option("select.Settings-font", "times")
    await t.wait(500)
    ok = await t.ev("async () => { await document.fonts.ready; return document.fonts.check('16px Tinos') && getComputedStyle(document.querySelector('.Node-content, .Node-self')).fontFamily.startsWith('Tinos') }")
    check(ok, "no se aplicó la fuente Tinos")
    opts = await t.ev("() => [...document.querySelectorAll('select.Settings-font option')].map(o => o.textContent)")
    check(len(opts) >= 13, f"faltan fuentes en la lista: {opts}")
    check(opts[0] == "Source Sans 3" and not any("Whitney" in o for o in opts), f"la fuente por defecto: {opts}")


def pdf_de_prueba():
    """PDF de 3 páginas con texto (hecho con reportlab y guardado en base64)."""
    import base64, io
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    for p in range(1, 4):
        c.setFont("Helvetica-Bold", 22); c.drawString(72, 770, f"Capitulo {p}")
        c.setFont("Times-Roman", 13)
        for i in range(18):
            c.drawString(72, 730 - i * 20, f"Linea {i + 1} de la pagina {p}. Las ideas se anidan como ramas.")
        c.setFillColorRGB(0.2, 0.5, 0.9); c.rect(72, 200, 200, 120, fill=1); c.setFillColorRGB(0, 0, 0)
        c.showPage()
    c.save()
    return "data:application/pdf;base64," + base64.b64encode(buf.getvalue()).decode()


@test
async def anotar_pdf(t):
    data = simple_doc("![libro.pdf](tdimg:pdf1)", title="Lecturas")
    data["images"] = {"pdf1": pdf_de_prueba()}
    data["settings"] = {"welcomed": True}
    await t.open(data)
    await t.p.click(".node-embed-caption")
    await t.p.click(".Menu-item >> text=Anotar")
    await t.p.wait_for_selector('.PdfPage[data-page="1"] .textLayer span', timeout=10000)
    await t.wait(300)
    check(await t.ev("() => window.treedots.store.id") == "d1", "cambió de documento")
    # resaltar texto
    await t.ev("""() => { const sp = [...document.querySelectorAll('.PdfPage[data-page="1"] .textLayer span')].find(s => s.textContent.includes('Linea 3 '));
        const r = document.createRange(); r.setStart(sp.firstChild, 0); r.setEnd(sp.firstChild, 7); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        document.querySelector('.PdfPanel-pages').dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); }""")
    await t.wait(150)
    await t.p.click(".PdfBar-color.c-yellow")
    await t.wait(300)
    items = await t.ev("() => { const s = window.treedots.store; return s.children('n0').map(id => [s.get(id).content, s.get(id).color, id]); }")
    check(len(items) == 1 and items[0][0].startswith("Linea 3 [p. 1](treedots://pdf/pdf1?ann=") and items[0][1] == 3, f"ítems: {items}")
    check(await t.ev("() => document.querySelectorAll('.PdfHl.is-text').length") >= 1, "no se dibujó el resaltado")
    hl_node = items[0][2]
    # recorte con Alt + arrastrar
    box = await t.p.locator('.PdfPage[data-page="1"]').bounding_box()
    await t.p.keyboard.down("Alt")
    await t.p.mouse.move(box["x"] + 60, box["y"] + box["height"] * 0.62); await t.p.mouse.down()
    await t.p.mouse.move(box["x"] + 250, box["y"] + box["height"] * 0.78, steps=4); await t.p.mouse.up()
    await t.p.keyboard.up("Alt")
    await t.p.wait_for_function("() => { const s = window.treedots.store; return s.children('n0').length === 2; }", timeout=5000)
    last = await t.ev("() => { const s = window.treedots.store; const k = s.children('n0'); return s.get(k[1]).content; }")
    check("![recorte-p1.png](tdimg:" in last and "treedots://pdf/pdf1?ann=" in last, f"recorte: {last}")
    # clic en el resaltado: va a su ítem
    await t.exit()
    hb = await t.p.locator(".PdfHl.is-text").first.bounding_box()
    await t.p.mouse.click(hb["x"] + 5, hb["y"] + hb["height"] / 2)
    await t.wait(300)
    ed = await t.ev("() => window.treedots.outline.editing && window.treedots.outline.editing.id")
    check(ed == hl_node, f"el clic en el resaltado no fue al ítem: {ed}")
    # borrar el ítem oculta el resaltado; Ctrl+Z lo trae de vuelta
    await t.exit()
    await t.ev(f"() => {{ const o = window.treedots.outline; o.op(() => o.store.remove('{hl_node}')); }}")
    await t.wait(200)
    check(await t.ev("() => document.querySelectorAll('.PdfHl.is-text').length") == 0, "el resaltado siguió después de borrar el ítem")
    await t.ev("() => window.treedots.outline.undo()")
    await t.wait(200)
    check(await t.ev("() => document.querySelectorAll('.PdfHl.is-text').length") >= 1, "Ctrl+Z no trajo el resaltado")
    # el enlace abre el PDF en ese lugar aunque esté cerrado
    await t.ev("() => window.treedots.pdfPanel.close()")
    await t.ev(f"() => window.treedots.openLink(window.treedots.store.get('{hl_node}').content.match(/\\((treedots:[^)]+)\\)/)[1])")
    await t.p.wait_for_selector(".PdfHl.is-flash", timeout=5000)
    check(await t.ev("() => !!window.treedots.pdfPanel && window.treedots.pdfPanel.fileId === 'pdf1'"), "el enlace no abrió el PDF")


@test
async def buscar_y_citas_pdf(t):
    data = simple_doc("![libro.pdf](tdimg:pdf1)", title="Lecturas")
    data["images"] = {"pdf1": pdf_de_prueba()}
    data["settings"] = {"welcomed": True}
    await t.open(data)
    await t.p.click(".node-embed-caption")
    await t.p.click(".Menu-item >> text=Anotar")
    await t.p.wait_for_selector('.PdfPage[data-page="1"] .textLayer span', timeout=10000)
    await t.wait(300)
    # Ctrl+F con el PDF enfocado abre la barra
    await t.p.click('.PdfPage[data-page="1"]', position={"x": 20, "y": 20})
    await t.key("Control+f")
    await t.wait(100)
    check(await t.ev("() => document.activeElement.classList.contains('FindBar-input')"), "Ctrl+F no abrió la búsqueda")
    async def count_is(txt):
        try:
            await t.p.wait_for_function(f"() => document.querySelector('.FindBar-count').textContent.endsWith({txt!r})", timeout=5000)
        except Exception:
            raise Fail("contador: " + await t.ev("() => document.querySelector('.FindBar-count').textContent") + f" (esperaba {txt})")
    await t.p.keyboard.type("PÁGINA 2")
    await count_is("de 18")
    await t.p.wait_for_selector('.PdfPage[data-page="2"] .PdfFind-hit.is-current', timeout=5000)
    await t.key("Enter"); await t.wait(100)
    check(await t.ev("() => document.querySelector('.FindBar-count').textContent") == "2 de 18", "Enter no fue a la siguiente")
    await t.key("Shift+Enter"); await t.key("Shift+Enter"); await t.wait(100)
    check(await t.ev("() => document.querySelector('.FindBar-count').textContent") == "18 de 18", "Shift+Enter no volvió")
    # palabra entera y mayúsculas
    await t.p.fill(".FindBar-input", "Linea 1")
    await count_is("de 30")
    await t.p.click(".FindBar-opt >> nth=1")
    await count_is(" de 3")
    await t.p.click(".FindBar-opt >> nth=0")
    await t.p.fill(".FindBar-input", "linea 1")
    await count_is("Sin resultados")
    await t.key("Escape"); await t.wait(100)
    check(await t.ev("() => document.querySelector('.FindBar').classList.contains('u-hidden') && !document.querySelector('.PdfFind')"), "Esc no cerró la búsqueda")
    # dos citas en páginas distintas -> pestaña Citas ordenada por página
    for page, line, color in ((2, "Linea 5 ", "green"), (1, "Linea 3 ", "yellow")):
        await t.ev(f"""async () => {{ const pp = window.treedots.pdfPanel; pp.goTo({{ page: {page} }}); }}""")
        await t.p.wait_for_selector(f'.PdfPage[data-page="{page}"] .textLayer span', timeout=5000)
        await t.ev(f"""() => {{ const sp = [...document.querySelectorAll('.PdfPage[data-page="{page}"] .textLayer span')].find(s => s.textContent.includes('{line}'));
            const r = document.createRange(); r.setStart(sp.firstChild, 0); r.setEnd(sp.firstChild, 7); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
            document.querySelector('.PdfPanel-pages').dispatchEvent(new MouseEvent('mouseup', {{ bubbles: true }})); }}""")
        await t.wait(150)
        await t.p.click(f".PdfBar-color.c-{color}")
        await t.wait(250)
    check(await t.ev("() => document.querySelector('.ReaderTabs-tab:nth-child(2)').textContent") == "Citas (2)", "el contador de citas no se actualizó")
    await t.p.click(".ReaderTabs-tab >> nth=1")
    await t.wait(150)
    rows = await t.ev("() => [...document.querySelectorAll('.Citas-group, .Citas-text > div')].map(e => e.textContent)")
    check(rows == ["Página 1", "Linea 3", "Página 2", "Linea 5"], f"citas: {rows}")
    # nota desde la cita
    await t.p.locator(".Citas-item").first.hover()
    await t.p.locator(".Citas-addNote").first.click()
    await t.p.keyboard.type("me gusta esta")
    await t.key("Enter")
    await t.p.wait_for_selector(".Citas-note", timeout=3000)
    check(await t.ev("() => document.querySelector('.Citas-note').textContent") == "me gusta esta", "no se ve la nota en la cita")
    kids = await t.ev("() => { const s = window.treedots.store; const c = s.children('n0').find(id => s.get(id).content.startsWith('Linea 3')); return s.children(c).map(k => s.get(k).content); }")
    check(kids == ["me gusta esta"], f"nota: {kids}")
    await t.p.click(".Citas-color.c-green"); await t.wait(100)
    check(await t.ev("() => document.querySelectorAll('.Citas-item').length") == 1, "el filtro de color no ocultó")
    await t.p.click(".Citas-item")
    await t.p.wait_for_selector(".PdfHl.is-flash", timeout=5000)
    check(await t.ev("() => !document.querySelector('.PdfPanel-pages').classList.contains('u-hidden')"), "no volvió a las páginas")


def epub_de_prueba():
    """EPUB 3 de 3 capítulos (con índice nav.xhtml y una imagen), como data URL."""
    import base64, io, zipfile
    from PIL import Image
    buf = io.BytesIO()
    z = zipfile.ZipFile(buf, "w")
    z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip")
    zf = lambda n, t: z.writestr(n, t, compress_type=zipfile.ZIP_DEFLATED)
    zf("META-INF/container.xml", '''<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>''')
    caps = ["Una fiesta muy esperada", "La sombra del pasado", "El Concilio de Elrond"]
    items = "".join(f'<item id="c{i}" href="text/cap{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(1, 4))
    spine = "".join(f'<itemref idref="c{i}"/>' for i in range(1, 4))
    zf("OEBPS/content.opf", f'''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>La Comunidad</dc:title></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>{items}<item id="img" href="img/mapa.png" media-type="image/png"/></manifest><spine>{spine}</spine></package>''')
    nav = "".join(f'<li><a href="text/cap{i}.xhtml">{c}</a></li>' for i, c in enumerate(caps, 1))
    zf("OEBPS/nav.xhtml", f'<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>{nav}</ol></nav></body></html>')
    for i, c in enumerate(caps, 1):
        ps = "".join(f"<p>Parrafo {j} del capitulo {i}. Gandalf llego a la Comarca con fuegos artificiales.</p>" for j in range(1, 25))
        img = '<img src="../img/mapa.png" alt="mapa"/>' if i == 2 else ""
        zf(f"OEBPS/text/cap{i}.xhtml", f'<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>{c}</title><style>p{{color:red}}</style><script>window.__mal=1</script></head><body><h1>{c}</h1>{img}{ps}<p onclick="window.__mal=2">fin</p></body></html>')
    ib = io.BytesIO(); Image.new("RGB", (40, 20), (200, 100, 50)).save(ib, "PNG")
    z.writestr("OEBPS/img/mapa.png", ib.getvalue())
    z.close()
    return "data:application/epub+zip;base64," + base64.b64encode(buf.getvalue()).decode()


@test
async def enlazar_pagina_y_capitulo(t):
    data = simple_doc("![libro.pdf](tdimg:pdf1)", "[comunidad.epub](tdimg:ep1)", title="Lecturas")
    data["images"] = {"pdf1": pdf_de_prueba(), "ep1": epub_de_prueba()}
    data["settings"] = {"welcomed": True}
    await t.open(data)
    await t.p.click(".node-embed-caption")
    await t.p.click(".Menu-item >> text=Anotar")
    await t.p.wait_for_selector('.PdfPage[data-page="1"] .textLayer span', timeout=10000)
    # botón de la barra: ítem con enlace a la página, en edición
    await t.p.click(".PdfPanel-btn:has-text('Enlazar página')")
    await t.wait(300)
    items = await t.ev("() => { const s = window.treedots.store; return s.children('n0').map(id => s.get(id).content); }")
    check(len(items) == 1 and items[0].startswith("[p. 1](treedots://pdf/pdf1?ann="), f"ítems: {items}")
    check(await t.ev("() => !!window.treedots.outline.editing"), "no quedó en edición")
    await t.type("capítulo de apertura")
    await t.key("Escape")
    check(await t.ev("() => !document.querySelector('.PdfHl')"), "dibujó un resaltado para la página")
    # clic derecho sobre la página: enlazar o copiar el enlace
    await t.p.click('.PdfPage[data-page="1"]', button="right")
    await t.p.wait_for_selector(".Menu-item >> text=Copiar enlace a la página", timeout=2000)
    await t.p.click(".Menu-item >> text=Enlazar esta página")
    await t.wait(300)
    check(await t.ev("() => window.treedots.store.children('n0').length") == 2, "el menú no creó el ítem")
    await t.key("Escape")
    # en Citas aparece como página
    await t.p.click(".PdfPanel .ReaderTabs-tab >> nth=1")
    await t.wait(200)
    txt = await t.ev("() => document.querySelector('.PdfPanel .Citas').innerText")
    check("Página 1 · capítulo de apertura" in txt, f"citas: {txt}")
    # con zoom en otra rama, la nota va ahí (si no, quedaría fuera de la vista)
    await t.ev("() => window.treedots.outline.zoom('n1')"); await t.wait(150)
    await t.ev("() => window.treedots.pdfPanel.linkPage(1)"); await t.wait(300)
    await t.key("Escape")
    check(await t.ev("() => window.treedots.store.children('n1').filter(id => window.treedots.store.get(id).content.startsWith('[p. 1]')).length") == 1, "la nota no quedó dentro del zoom")
    await t.ev("() => { const s = window.treedots.store; window.treedots.outline.op(() => s.children('n1').slice().forEach(id => s.remove(id))); }")
    await t.ev("() => window.treedots.outline.zoom(window.treedots.store.id)"); await t.wait(150)
    # con el cursor en un ítem vacío, la nota se escribe ahí
    await t.ev("() => { const s = window.treedots.store; const o = window.treedots.outline; const n = o.op(() => s.create(s.id, 0, { content: '' })); o.edit(n.id); window.__vacio = n.id; }")
    await t.wait(100)
    await t.ev("() => window.treedots.pdfPanel.linkPage(1)"); await t.wait(300)
    await t.key("Escape")
    c = await t.ev("() => window.treedots.store.get(window.__vacio).content")
    check(c.startswith("[p. 1](treedots://pdf/pdf1?ann="), f"no usó el ítem vacío: {c}")
    # EPUB: enlazar el capítulo
    await t.ev("() => window.treedots.pdfPanel.close()")
    await t.p.click(".node-file")
    await t.p.click(".Menu-item >> text=Leer y anotar")
    await t.p.wait_for_selector(".EpubPage h1", timeout=10000)
    await t.p.click(".EpubPanel .PdfPanel-btn:has-text('Enlazar capítulo')")
    await t.wait(300)
    kids = await t.ev("() => { const s = window.treedots.store; return s.children('n1').map(id => s.get(id).content); }")
    check(len(kids) == 1 and kids[0].startswith("[cap. 1](treedots://epub/ep1?ann="), f"capítulo: {kids}")


@test
async def leer_y_anotar_epub(t):
    data = simple_doc("[comunidad.epub](tdimg:ep1)", title="Lecturas")
    data["images"] = {"ep1": epub_de_prueba()}
    data["settings"] = {"welcomed": True}
    await t.open(data)
    await t.p.click(".node-file")
    await t.p.click(".Menu-item >> text=Leer y anotar")
    await t.p.wait_for_selector(".EpubPage h1", timeout=10000)
    check(await t.ev("() => document.querySelector('.EpubPanel .PdfPanel-title').textContent") == "La Comunidad", "título del libro")
    opts = await t.ev("() => [...document.querySelectorAll('.EpubChapters option')].map(o => o.textContent)")
    check(opts == ["Una fiesta muy esperada", "La sombra del pasado", "El Concilio de Elrond"], f"capítulos: {opts}")
    check(await t.ev("() => !window.__mal && !document.querySelector('.EpubPage script, .EpubPage style, .EpubPage [onclick]')"), "no limpió el HTML del libro")
    # capítulo 2: imagen del libro
    await t.p.select_option(".EpubChapters", "1")
    await t.p.wait_for_function("() => document.querySelector('.EpubPage h1').textContent === 'La sombra del pasado'", timeout=3000)
    check(await t.ev("() => { const i = document.querySelector('.EpubImg'); return !!i && i.src.startsWith('blob:') && i.naturalWidth === 40; }"), "imagen del EPUB")
    # resaltar en el capítulo 2
    await t.ev("""() => { const p = [...document.querySelectorAll('.EpubPage p')][2]; const tn = p.firstChild;
        const r = document.createRange(); r.setStart(tn, 0); r.setEnd(tn, 10); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        document.querySelector('.EpubBody').dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); }""")
    await t.wait(150)
    await t.p.click(".PdfBar-color.c-green")
    await t.wait(300)
    items = await t.ev("() => { const s = window.treedots.store; return s.children('n0').map(id => [s.get(id).content, s.get(id).color]); }")
    check(len(items) == 1 and items[0][0].startswith("Parrafo 3 [cap. 2](treedots://epub/ep1?ann=") and items[0][1] == 4, f"ítems: {items}")
    check(await t.ev("() => document.querySelector('.EpubHl.c-green').textContent") == "Parrafo 3 ", "no se dibujó el resaltado")
    # buscar en todo el libro
    await t.p.click(".EpubPage", position={"x": 5, "y": 5})
    await t.key("Control+f")
    await t.p.keyboard.type("fuegos")
    await t.p.wait_for_function("() => /de 72$/.test(document.querySelector('.FindBar-count').textContent)", timeout=5000)
    check(await t.ev("() => document.querySelectorAll('.EpubFind.is-current').length") == 1, "no marcó la coincidencia actual")
    await t.key("Escape")
    # al volver al capítulo 1 y abrir el enlace, va al resaltado
    await t.p.select_option(".EpubChapters", "0")
    await t.wait(100)
    await t.ev("() => window.treedots.openLink(window.treedots.store.get(window.treedots.store.children('n0')[0]).content.match(/\\((treedots:[^)]+)\\)/)[1])")
    await t.p.wait_for_selector(".EpubHl.is-flash", timeout=5000)
    check(await t.ev("() => document.querySelector('.EpubChapters').value") == "1", "el enlace no fue al capítulo")
    # citas por capítulo
    await t.p.click(".EpubPanel .ReaderTabs-tab >> nth=1")
    rows = await t.ev("() => [...document.querySelectorAll('.Citas-group, .Citas-text > div')].map(e => e.textContent)")
    check(rows == ["La sombra del pasado", "Parrafo 3"], f"citas: {rows}")
    # exportar las citas a Markdown y HTML
    for fmt, needle in (("Markdown", "## La sombra del pasado\n\n> Parrafo 3"), ("HTML", "<h2>La sombra del pasado</h2><blockquote")):
        await t.p.click(".Citas-export")
        async with t.p.expect_download() as dl:
            await t.p.click(f".Menu-item >> text={fmt}")
        d = await dl.value
        txt = open(await d.path(), encoding="utf-8").read()
        check(d.suggested_filename.startswith("Citas - La Comunidad") and needle in txt and "Citas de La Comunidad" in txt, f"exportación {fmt}: {d.suggested_filename} {txt[:300]!r}")
    # cerrar y reabrir: vuelve a donde se dejó
    await t.wait(900)
    await t.ev("() => window.treedots.pdfPanel.close()")
    await t.p.click(".node-file")
    await t.p.click(".Menu-item >> text=Leer y anotar")
    await t.p.wait_for_function("() => document.querySelector('.EpubPage h1') && document.querySelector('.EpubPage h1').textContent === 'La sombra del pasado'", timeout=5000)


@test
async def barra_de_formato(t):
    await t.open(simple_doc("hola mundo"))
    await t.edit("hola mundo")
    await t.key("End")
    for _ in range(5):
        await t.key("Shift+ArrowLeft")
    await t.wait(250)
    check(await t.ev("() => !document.querySelector('.FormatBar').classList.contains('u-hidden')"), "no apareció la barra al seleccionar")
    await t.p.click(".FormatBar-btn.is-bold")
    await t.wait(100)
    await t.p.click(".FormatBar-btn.is-mark")
    await t.exit(); await t.wait(100)
    c = await t.ev("() => window.treedots.store.get('n0').content")
    check(c == "hola **==mundo==**", f"contenido: {c}")
    check(await t.ev("() => document.querySelector('.FormatBar').classList.contains('u-hidden')"), "la barra quedó visible al salir")


@test
async def marcador_con_estrella(t):
    await t.open(simple_doc("uno", "dos"))
    await open_item_menu(t, "n1")
    await t.p.click(".Menu-item >> text=Agregar a marcadores")
    await t.wait(150)
    check(await t.ev("() => document.querySelector('.Node[data-id=\"n1\"] > .Node-self').classList.contains('is-bookmarked')"), "no se marcó el ítem")
    shape = await t.ev("() => getComputedStyle(document.querySelector('.Node[data-id=\"n1\"] > .Node-self > .Node-bullet'), '::before').clipPath")
    check(shape.startswith("polygon"), f"el punto no es una estrella: {shape}")
    check(await t.ev("() => !document.querySelector('.Node[data-id=\"n0\"] > .Node-self').classList.contains('is-bookmarked')"), "marcó otro ítem")
    await open_item_menu(t, "n1")
    await t.p.click(".Menu-item >> text=Quitar de marcadores")
    await t.wait(150)
    check(await t.ev("() => !document.querySelector('.Node[data-id=\"n1\"] > .Node-self').classList.contains('is-bookmarked')"), "no se quitó la estrella")


def mapa_de_prueba():
    """Imagen de 1200x800 con un "continente" (PIL), como data URL."""
    import base64, io
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (1200, 800), (120, 170, 220))
    d = ImageDraw.Draw(im)
    d.ellipse((200, 150, 1000, 650), fill=(200, 190, 140))
    d.ellipse((450, 300, 650, 450), fill=(90, 140, 80))
    buf = io.BytesIO(); im.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


@test
async def anotar_mapa(t):
    data = simple_doc("Mi mundo ![mapa.png](tdimg:map1)", "otro")
    data["images"] = {"map1": mapa_de_prueba()}
    await t.open(data)
    await open_item_menu(t, "n0")
    await t.p.click(".Menu-item >> text=Anotar imagen")
    await t.p.wait_for_selector(".MapView-img", timeout=5000)
    await t.wait(200)
    view = await t.p.locator(".MapView").bounding_box()
    cx, cy = view["x"] + view["width"] / 2, view["y"] + view["height"] / 2
    await t.p.mouse.dblclick(cx, cy)
    await t.p.wait_for_selector(".MapPin", timeout=3000)
    await t.wait(150)
    await t.p.keyboard.type("Ciudad del Sol")
    await t.exit(); await t.wait(150)
    kids = await t.ev("() => { const s = window.treedots.store; return s.children('n0').map(id => [id, s.get(id).content]); }")
    check(len(kids) == 1 and kids[0][1].startswith("[📍 Ciudad del Sol](treedots://map/map1?ann="), f"ítems: {kids}")
    check(await t.ev("() => document.querySelector('.MapPin-label').textContent") == "Ciudad del Sol", "la etiqueta no tomó el nombre")
    pin_node = kids[0][0]
    # el texto al lado del enlace no cambia el nombre del marcador
    await t.ev(f"() => {{ const o = window.treedots.outline; o.op(() => o.store.update('{pin_node}', {{ content: o.store.get('{pin_node}').content + ' capital del reino' }})); }}")
    await t.wait(150)
    check(await t.ev("() => document.querySelector('.MapPin-label').textContent") == "Ciudad del Sol", "el texto del ítem cambió el nombre")
    # renombrar desde el clic derecho
    await t.p.locator(".MapPin-icon").click(button="right")
    await t.p.click(".PdfBar >> text=Renombrar")
    await t.p.fill(".Finder-input", "Ciudad de la Luna"); await t.key("Enter"); await t.wait(150)
    check(await t.ev("() => document.querySelector('.MapPin-label').textContent") == "Ciudad de la Luna", "no renombró")
    check((await t.ev(f"() => window.treedots.store.get('{pin_node}').content")).startswith("[📍 Ciudad de la Luna](treedots://map/map1?ann="), "el enlace no tomó el nombre nuevo")
    # clic derecho: color (el mismo que los resaltados de PDF, guardado como color del ítem)
    await t.p.locator(".MapPin-icon").click(button="right")
    await t.p.click(".PdfBar-color.c-blue")
    await t.wait(150)
    check(await t.ev(f"() => window.treedots.store.get('{pin_node}').color") == 5, "no cambió el color del ítem")
    pin = await t.ev("() => getComputedStyle(document.querySelector('.MapPin')).getPropertyValue('--pin').trim()")
    check(pin == "#4696ff", f"color del pin: {pin}")
    # la posición es relativa a la imagen (el centro)
    pos = await t.ev("() => JSON.parse(window.treedots.pdfPanel.anns[0].rects)[0]")
    check(abs(pos[0] - 0.5) < 0.03 and abs(pos[1] - 0.5) < 0.03, f"posición: {pos}")
    # zoom con la rueda: el marcador sigue en el mismo punto de la imagen
    before = await t.p.locator(".MapPin-icon").bounding_box()
    await t.p.mouse.move(cx + 50, cy + 30)
    await t.p.mouse.wheel(0, -400)
    await t.wait(150)
    s = await t.ev("() => window.treedots.pdfPanel.s")
    check(s > 0.5, f"no hizo zoom: {s}")
    # clic en el marcador: su ficha; "Ir al ítem" va a su ítem
    await t.p.locator(".MapPin-icon").click()
    await t.p.wait_for_selector(".PinCard", timeout=2000)
    check(await t.ev("() => document.querySelector('.PinCard-title').textContent.startsWith('📍')"), "ficha sin título")
    await t.p.click(".PinCard .PdfBar-btn:has-text('Ir al ítem')")
    await t.wait(200)
    check(await t.ev("() => window.treedots.outline.editing && window.treedots.outline.editing.id") == pin_node, "el clic en el marcador no fue al ítem")
    await t.exit()
    # el enlace 📍 centra el mapa en el marcador aunque esté cerrado
    await t.ev("() => window.treedots.pdfPanel.close()")
    await t.ev(f"() => window.treedots.openLink(window.treedots.store.get('{pin_node}').content.match(/\\((treedots:[^)]+)\\)/)[1])")
    await t.p.wait_for_selector(".MapPin.is-flash", timeout=5000)
    # borrar el ítem saca el marcador; Ctrl+Z lo trae
    await t.ev(f"() => {{ const o = window.treedots.outline; o.op(() => o.store.remove('{pin_node}')); }}")
    await t.wait(150)
    check(await t.ev("() => document.querySelectorAll('.MapPin').length") == 0, "el marcador siguió después de borrar el ítem")
    await t.ev("() => window.treedots.outline.undo()")
    await t.wait(150)
    check(await t.ev("() => document.querySelectorAll('.MapPin').length") == 1, "Ctrl+Z no trajo el marcador")


@test
async def anotaciones_sobre_la_imagen_del_item(t):
    import json as _json
    nodes = {
        "m": node("m", "d1", "d1", 1, "Mundo ![mapa.png](tdimg:map1)"),
        "p1": node("p1", "d1", "m", 1, "Ciudad [📍](treedots://map/map1?ann=a1)", color=5),
    }
    anns = [{"id": "a1", "file_id": "map1", "page": 0, "kind": "pin", "rects": _json.dumps([[0.3, 0.5, 0, 0]]), "text": "", "color": "", "node_id": "p1", "doc_id": "d1", "created": 1},
            {"id": "s1", "file_id": "map1", "page": 0, "kind": "shape", "rects": _json.dumps({"t": "rect", "pts": [[0.1, 0.1], [0.4, 0.4]], "color": "#c0392b", "w": 2}), "text": "", "color": "#c0392b", "node_id": "m", "doc_id": "d1", "created": 1}]
    data = {"docs": [doc("d1", "Campaña")], "nodes": nodes, "images": {"map1": mapa_de_prueba()}, "settings": {}, "pdfAnn": anns}
    await t.open(data)
    await t.p.wait_for_selector(".Node[data-id='m'] svg.node-ann", timeout=4000)
    n = await t.ev("() => { const s = document.querySelector('.Node[data-id=\"m\"] svg.node-ann'); return [s.querySelectorAll('.DrawShape').length, s.querySelectorAll('circle').length]; }")
    check(n[0] == 1 and n[1] >= 1, f"dibujos y pines en la imagen: {n}")
    # al borrar el dibujo desde el anotador, la imagen del ítem se actualiza
    await t.ev("async () => { const { api } = await import('./js/api.js'); await api.deletePdfAnnotation('s1'); }")
    await t.wait(400)
    check(await t.ev("() => document.querySelectorAll('.Node[data-id=\"m\"] svg.node-ann .DrawShape').length") == 0, "no se actualizó al borrar el dibujo")


@test
async def ficha_del_marcador_con_enlaces(t):
    import json as _json
    nodes = {
        "m": node("m", "d1", "d1", 1, "Mundo ![mapa.png](tdimg:map1)"),
        "p1": node("p1", "d1", "m", 1, "[📍 Faro](treedots://map/map1?ann=a1) ver [Historia](treedots://doc/d2)"),
        "p1a": node("p1a", "d1", "p1", 1, "lo encendió @Varek"),
    }
    anns = [{"id": "a1", "file_id": "map1", "page": 0, "kind": "pin", "rects": _json.dumps([[0.3, 0.5, 0, 0]]), "text": "", "color": "", "node_id": "p1", "doc_id": "d1", "created": 1}]
    data = {"docs": [doc("d1", "Campaña"), doc("d2", "La profecía", 2)], "nodes": nodes, "images": {"map1": mapa_de_prueba()}, "settings": {}, "pdfAnn": anns}
    await t.open(data)
    await open_item_menu(t, "m")
    await t.p.click(".Menu-item >> text=Anotar imagen")
    await t.p.wait_for_selector(".MapPin", timeout=5000)
    await t.p.locator(".MapPin-icon").click()
    await t.p.wait_for_selector(".PinCard", timeout=2000)
    txt = await t.ev("() => document.querySelector('.PinCard-body').innerText")
    check("Historia" in txt and "@Varek" in txt and "Faro" not in txt, f"ficha: {txt!r}")
    await t.p.click(".PinCard .node-link")
    await t.wait(300)
    check(await t.ev("() => window.treedots.store.id") == "d2", "el enlace de la ficha no abrió el documento")


@test
async def marcador_que_lleva_a_otro_mapa(t):
    import json as _json
    nodes = {
        "m": node("m", "d1", "d1", 1, "Gondor ![mapa.png](tdimg:map1)"),
        "p1": node("p1", "d1", "m", 1, "[📍 Minas Tirith](treedots://map/map1?ann=a1)", note="plano: [📍 Ciudadela](treedots://map/map2?ann=b1)"),
        "m2": node("m2", "d1", "d1", 2, "Minas Tirith ![plano.png](tdimg:map2)"),
        "p2": node("p2", "d1", "m2", 1, "[📍 Ciudadela](treedots://map/map2?ann=b1)"),
    }
    anns = [{"id": "a1", "file_id": "map1", "page": 0, "kind": "pin", "rects": _json.dumps([[0.4, 0.5, 0, 0]]), "text": "", "color": "", "node_id": "p1", "doc_id": "d1", "created": 1},
            {"id": "b1", "file_id": "map2", "page": 0, "kind": "pin", "rects": _json.dumps([[0.6, 0.3, 0, 0]]), "text": "", "color": "", "node_id": "p2", "doc_id": "d1", "created": 2}]
    data = {"docs": [doc("d1", "Campaña")], "nodes": nodes, "images": {"map1": mapa_de_prueba(), "map2": mapa_de_prueba()}, "settings": {}, "pdfAnn": anns}
    await t.open(data)
    await open_item_menu(t, "m")
    await t.p.click(".Menu-item >> text=Anotar imagen")
    await t.p.wait_for_selector(".MapPin.has-jump", timeout=5000)
    check("↗" in await t.ev("() => document.querySelector('.MapPin-label').textContent"), "falta la flechita")
    await t.p.locator(".MapPin-icon").click()
    await t.p.wait_for_selector(".PinCard-jump", timeout=2000)
    check("Ciudadela" in await t.ev("() => document.querySelector('.PinCard-jump').textContent"), "botón Ir")
    await t.p.click(".PinCard-jump"); await t.wait(800)
    check(await t.ev("() => window.treedots.pdfPanel && window.treedots.pdfPanel.fileId") == "map2", "Ir no abrió el otro mapa")
    # doble clic también lleva (desde el plano no hay salto: no tiene enlace a otro)
    check(not await t.ev("() => !!document.querySelector('.MapPin.has-jump')"), "el plano no debería tener salto")


@test
async def mapa_filtros_y_capas(t):
    import json as _json
    nodes = {
        "m": node("m", "d1", "d1", 1, "Mundo ![mapa.png](tdimg:map1)"),
        "L1": node("L1", "d1", "m", 1, "Ciudades"),
        "p1": node("p1", "d1", "L1", 1, "Ciudad del Sol [📍](treedots://map/map1?ann=a1)"),
        "p2": node("p2", "d1", "L1", 2, "Puerto Viejo [📍](treedots://map/map1?ann=a2)"),
        "p3": node("p3", "d1", "m", 2, "Cueva [📍](treedots://map/map1?ann=a3)"),
        "p3n": node("p3n", "d1", "p3", 1, "hay un dragón"),
    }
    nodes["p1"]["color"] = 3
    nodes["p3"]["color"] = 5
    ann = lambda i, n, x: {"id": i, "file_id": "map1", "page": 0, "kind": "pin", "rects": _json.dumps([[x, 0.5, 0, 0]]), "text": "", "color": "", "node_id": n, "doc_id": "d1", "created": 1}
    data = {"docs": [doc("d1", "Campaña")], "nodes": nodes, "images": {"map1": mapa_de_prueba()}, "settings": {},
            "pdfAnn": [ann("a1", "p1", 0.3), ann("a2", "p2", 0.5), ann("a3", "p3", 0.7)]}
    await t.open(data)
    await open_item_menu(t, "m")
    await t.p.click(".Menu-item >> text=Anotar imagen")
    await t.p.wait_for_selector(".MapPin", timeout=5000)
    pins = "() => [...document.querySelectorAll('.MapPin-label')].map(e => e.textContent).sort().join('|')"
    check(await t.ev("() => document.querySelector('.MapBar-count').textContent") == "3 marcadores", "contador")
    # buscar: también en los hijos del marcador
    await t.p.click(".MapBar-searchBtn")
    await t.p.fill(".MapBar-search", "dragón"); await t.wait(250)
    check(await t.ev(pins) == "Cueva", f"búsqueda: {await t.ev(pins)}")
    check(await t.ev("() => document.querySelector('.MapBar-count').textContent") == "1 de 3", "contador filtrado")
    await t.p.fill(".MapBar-search", ""); await t.wait(250)
    await t.p.press(".MapBar-search", "Escape"); await t.wait(100)
    check(await t.ev("() => !document.querySelector('.MapBar-search').classList.contains('is-open')"), "la búsqueda vacía no se cerró")
    await t.ev("() => document.querySelector('.MapView').focus()"); await t.key("Control+f"); await t.wait(100)
    check(await t.ev("() => document.activeElement === document.querySelector('.MapBar-search')"), "Ctrl+F no abrió la búsqueda del mapa")
    await t.key("Escape")
    # colores: apagar amarillo (en el menú "Ver")
    await t.p.click(".MapBar-view")
    await t.p.click(".MapBar-color.c-yellow"); await t.wait(100)
    check(await t.ev(pins) == "Cueva|Puerto Viejo", f"color: {await t.ev(pins)}")
    check(await t.ev("() => document.querySelector('.MapBar-view').classList.contains('is-active')"), "Ver no marca el filtro")
    await t.p.click(".MapBar-color.c-yellow"); await t.wait(100)
    await t.key("Escape")
    # capas: ocultar Ciudades
    await t.p.click(".MapBar-layers")
    await t.p.locator(".MapLayers-row", has_text="Ciudades").locator("input[type=checkbox]").uncheck()
    await t.wait(100)
    check(await t.ev(pins) == "Cueva", f"capa oculta: {await t.ev(pins)}")
    # la capa vieja (ítem padre) pasó al enlace: mover el ítem no la cambia
    check("capa=Ciudades" in await t.ev("() => window.treedots.store.get('p1').content"), "no pasó la capa al enlace")
    await t.ev("() => window.treedots.outline.op(() => window.treedots.store.move('p1', 'd1', -1))")
    await t.ev("() => window.treedots.pdfPanel.refresh()"); await t.wait(100)
    check(await t.ev(pins) == "Cueva", f"al mover el ítem cambió de capa: {await t.ev(pins)}")
    # capa activa: los pines nuevos van ahí (y la capa vuelve a verse)
    await t.p.locator(".MapLayers-row", has_text="Ciudades").locator("input[type=radio]").check()
    await t.p.mouse.click(5, 5); await t.wait(100)
    view = await t.p.locator(".MapView").bounding_box()
    await t.p.mouse.dblclick(view["x"] + view["width"] / 2, view["y"] + view["height"] * 0.3)
    await t.wait(300)
    await t.exit()
    newp = await t.ev("() => { const s = window.treedots.store; return s.children('m').map(id => s.get(id).content).filter(c => c.includes('Nuevo lugar') || c.includes('capa=')); }")
    check(len(newp) == 1 and "capa=Ciudades" in newp[0], f"el pin nuevo no fue a la capa activa: {newp}")
    check(await t.ev("() => document.querySelectorAll('.MapPin').length") == 4, "la capa no volvió a mostrarse")
    # renombrar la capa cambia todos sus enlaces
    await t.ev("() => window.treedots.pdfPanel.renameLayer('Ciudades', 'Pueblos (norte)')")
    check(await t.ev("() => window.treedots.pdfPanel.layers().map(l => l.name).join('|')") == "Pueblos (norte)", "renombrar capa")
    check("capa=Pueblos%20%28norte%29" in await t.ev("() => window.treedots.store.get('p2').content"), "enlace de la capa renombrada")
    # nombres y lista
    await t.p.click(".MapBar-view")
    await t.p.click(".MapView-check >> text=Nombres"); await t.wait(100)
    check(await t.ev("() => document.querySelector('.MapView').classList.contains('hide-labels')"), "no ocultó los nombres")
    await t.p.click(".MapView-check >> text=Lista"); await t.wait(100)
    await t.key("Escape")
    check(await t.ev("() => document.querySelectorAll('.MapList-item').length") == 4, "lista")
    await t.p.click(".MapList-item >> text=Cueva"); await t.wait(100)
    check(await t.ev("() => !!document.querySelector('.MapPin.is-flash')"), "clic en la lista no fue al marcador")
    # queda guardado por mapa
    v = await t.ev("() => window.treedots.settings.mapView.map1")
    check(v.get("hideLabels") and v.get("showList") and v.get("activeLayer") == "Pueblos (norte)", f"configuración: {v}")


@test
async def dibujar_en_imagen(t):
    data = simple_doc("Plano ![mapa.png](tdimg:map1)", "otro")
    data["images"] = {"map1": mapa_de_prueba()}
    await t.open(data)
    await open_item_menu(t, "n0")
    await t.p.click(".Menu-item >> text=Anotar imagen")
    await t.p.wait_for_selector(".MapTools", timeout=5000)
    await t.p.wait_for_selector(".MapView-img", timeout=5000)
    await t.wait(200)
    v = await t.p.locator(".MapView").bounding_box()
    X = lambda f: v["x"] + v["width"] * f
    Y = lambda f: v["y"] + v["height"] * f
    shapes = "() => window.treedots.pdfPanel.shapes.map(a => JSON.parse(a.rects).t).join(',')"
    async def drag(x1, y1, x2, y2):
        await t.p.mouse.move(x1, y1); await t.p.mouse.down()
        for i in range(1, 6): await t.p.mouse.move(x1 + (x2 - x1) * i / 5, y1 + (y2 - y1) * i / 5)
        await t.p.mouse.up(); await t.wait(120)
    # flecha y rectángulo
    await t.p.click(".MapTools-btn[data-tool=arrow]")
    await drag(X(0.3), Y(0.4), X(0.6), Y(0.6))
    await t.p.click(".MapTools-brush")
    await t.p.click(".MapTools-color[title=Azul]")
    check(await t.ev("() => document.querySelector('.MapTools-brushDot').style.background") != "", "pincel sin color")
    await t.key("Escape")
    await t.p.click(".MapTools-btn[data-tool=rect]")
    await drag(X(0.2), Y(0.2), X(0.4), Y(0.35))
    check(await t.ev(shapes) == "arrow,rect", f"dibujos: {await t.ev(shapes)}")
    check(await t.ev("() => JSON.parse(window.treedots.pdfPanel.shapes[1].rects).color") == "#2f7ff0", "color del rectángulo")
    check(await t.ev("() => document.querySelectorAll('.MapView-draw .DrawShape').length") == 2, "no se ven los dibujos")
    # texto
    await t.p.click(".MapTools-btn[data-tool=text]")
    await t.p.mouse.click(X(0.5), Y(0.8)); await t.wait(150)
    await t.p.keyboard.type("Entrada"); await t.p.keyboard.press("Enter"); await t.wait(200)
    check(await t.ev("() => document.querySelector('.MapView-draw text')?.textContent") == "Entrada", "texto")
    # doble clic edita el texto en el lugar
    await t.p.click(".MapTools-btn[data-tool=move]")
    tb = await t.ev("() => { const r = document.querySelector('.MapView-draw text').getBoundingClientRect(); return [r.x + 5, r.y + r.height / 2]; }")
    await t.p.mouse.dblclick(tb[0], tb[1]); await t.wait(150)
    check(await t.ev("() => document.querySelector('.DrawTextBox')?.value") == "Entrada", "no abrió el texto para editar: " + str(await t.ev("() => [document.querySelectorAll('.DrawTextBox').length, document.elementFromPoint(" + str(tb[0]) + "," + str(tb[1]) + ")?.outerHTML.slice(0,120)]")))
    await t.p.keyboard.press("End"); await t.p.keyboard.type(" norte"); await t.p.keyboard.press("Enter"); await t.wait(150)
    check(await t.ev("() => document.querySelector('.MapView-draw text')?.textContent") == "Entrada norte", "no editó el texto")
    # no crea ítems
    check(await t.ev("() => window.treedots.store.children('n0').length") == 0, "los dibujos no deben crear ítems")
    # seleccionar la flecha con Mover y borrarla
    await t.p.click(".MapTools-btn[data-tool=move]")
    await t.p.mouse.click(X(0.45), Y(0.5)); await t.wait(100)
    check(await t.ev("() => !!window.treedots.pdfPanel.selected"), "no seleccionó la flecha")
    await t.key("Delete"); await t.wait(150)
    check(await t.ev(shapes) == "rect,text", f"después de borrar: {await t.ev(shapes)}")
    await t.key("Control+z"); await t.wait(150)
    check(sorted((await t.ev(shapes)).split(",")) == ["arrow", "rect", "text"], f"Ctrl+Z: {await t.ev(shapes)}")
    # curvar la flecha arrastrando el puntito del medio
    await t.p.mouse.click(X(0.45), Y(0.5)); await t.wait(100)
    check(await t.ev("() => !!document.querySelector('.DrawHandle')"), "no aparece el puntito para curvar")
    await drag(X(0.45), Y(0.5), X(0.42), Y(0.3))
    arrow = "() => JSON.parse(window.treedots.pdfPanel.shapes.find(a => JSON.parse(a.rects).t === 'arrow').rects)"
    check(bool((await t.ev(arrow)).get("c")), "la flecha no se curvó")
    check(await t.ev("() => !!document.querySelector('.MapView-draw path[d*=Q]')"), "no se dibuja la curva")
    await drag(X(0.42), Y(0.3), X(0.45), Y(0.5))
    check(not (await t.ev(arrow)).get("c"), "no volvió a quedar recta")
    # estirar la flecha desde su punta y agrandar el rectángulo desde una esquina
    await drag(X(0.6), Y(0.6), X(0.7), Y(0.7))
    tip = (await t.ev(arrow))["pts"][1]
    check(tip[0] > 0.6 and tip[1] > 0.6, f"no estiró la flecha: {tip}")
    rect = "() => JSON.parse(window.treedots.pdfPanel.shapes.find(a => JSON.parse(a.rects).t === 'rect').rects).pts"
    before = await t.ev(rect)
    await t.p.mouse.click(X(0.3), Y(0.275)); await t.wait(100)
    corner = await t.ev("() => { const r = document.querySelector('.DrawHandle[data-kind=\"1,1\"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }")
    await drag(corner[0], corner[1], corner[0] + 40, corner[1] + 30)
    after = await t.ev(rect)
    check(after[1][0] > before[1][0] and after[1][1] > before[1][1] and after[0] == before[0], f"no cambió el tamaño: {before} → {after}")
    # dibujo en una capa: clic derecho → Capa → Nueva; ocultar la capa oculta el dibujo
    await t.p.click(".MapTools-btn[data-tool=move]")
    await t.p.mouse.click(X(0.3), Y(0.275)); await t.wait(100)
    await t.p.mouse.click(X(0.3), Y(0.275), button="right"); await t.wait(100)
    await t.p.click(".PdfBar >> text=+ Nueva"); await t.wait(150)
    await t.p.keyboard.type("Rutas"); await t.p.keyboard.press("Enter"); await t.wait(150)
    check(await t.ev("() => window.treedots.pdfPanel.layers().map(l => l.name).join('|')") == "Rutas", "capa del dibujo")
    await t.ev("() => window.treedots.pdfPanel.setView({ hiddenLayers: ['Rutas'] })"); await t.wait(100)
    check(await t.ev("() => document.querySelectorAll('.MapView-draw .DrawShape').length") == 2, "no ocultó el dibujo de la capa")
    await t.ev("() => window.treedots.pdfPanel.setView({ hiddenLayers: [] })"); await t.wait(100)
    # escala: dibujar una línea, decir cuánto mide, y las líneas muestran su largo
    await t.p.click(".MapTools-btn[data-tool=line]")
    await drag(X(0.1), Y(0.9), X(0.3), Y(0.9))
    await t.p.click(".MapTools-btn[data-tool=move]")
    await t.p.mouse.click(X(0.2), Y(0.9), button="right"); await t.wait(100)
    await t.p.click(".PdfBar >> text=Usar como escala"); await t.wait(150)
    await t.p.keyboard.type("10 km"); await t.p.keyboard.press("Enter"); await t.wait(150)
    check(await t.ev("() => document.querySelector('.DrawMeasure')?.textContent") == "10 km", f"medida: {await t.ev('() => document.querySelector(\'.DrawMeasure\')?.textContent')}")
    await t.key("Delete"); await t.wait(100)
    # ocultar dibujos
    await t.p.click(".MapBar-view")
    await t.p.click(".MapView-check >> text=Dibujos"); await t.wait(100)
    check(await t.ev("() => getComputedStyle(document.querySelector('.MapView-draw')).display") == "none", "no ocultó los dibujos")
    await t.p.click(".MapView-check >> text=Dibujos"); await t.wait(100)
    await t.key("Escape")
    # copia con los dibujos como hijo
    # un marcador, para que pregunte si va en la copia
    await t.p.click(".MapTools-btn[data-tool=pin]")
    await t.p.mouse.click(X(0.1), Y(0.5)); await t.wait(200)
    await t.exit(); await t.wait(100)
    await t.p.click(".PdfPanel-header button:has-text('PNG')")
    check(await t.ev("() => [...document.querySelectorAll('.Menu-item')].some(e => e.textContent.includes('Guardar en la PC'))"), "falta Guardar en la PC")
    await t.p.click(".Menu-item >> text=Agregar al documento")
    await t.p.click("button >> text=Con marcadores")
    await t.p.wait_for_function("() => window.treedots.store.children('n0').length > 1", timeout=10000)
    kids = await t.ev("() => { const s = window.treedots.store; return s.children('n0').map(id => s.get(id).content).filter(c => c.startsWith('![')); }")
    check(len(kids) == 1 and kids[0].startswith("![mapa-anotada.png](tdimg:"), f"copia: {kids}")
    # al reabrir, los dibujos siguen
    await t.key("Escape"); await t.wait(150)
    await open_item_menu(t, "n0")
    await t.p.click(".Menu-item >> text=Anotar imagen")
    await t.p.wait_for_selector(".MapView-draw .DrawShape", timeout=5000)
    check(await t.ev("() => document.querySelectorAll('.MapView-draw .DrawShape').length") == 3, "no se guardaron los dibujos")


@test
async def anotador_del_documento(t):
    data = simple_doc("uno", "dos")
    data["docs"].append(doc("d2", "Otro", pos=2))
    data["nodes"]["x"] = node("x", "d2", "d2", 1, "algo")
    await t.open(data)
    check(await t.ev("() => document.querySelector('.Scratch').classList.contains('u-hidden')"), "arrancó abierto")
    await t.key("Control+Shift+N"); await t.wait(250)
    check(await t.ev("() => !document.querySelector('.Scratch').classList.contains('u-hidden')"), "Ctrl+Shift+N no lo abrió")
    check(await t.ev("() => document.activeElement.classList.contains('Scratch-text')"), "no quedó para escribir")
    # queda encima de los ítems, abajo
    box = await t.ev("() => { const s = document.querySelector('.Scratch').getBoundingClientRect(), m = document.getElementById('main').getBoundingClientRect(); return [Math.round(s.left - m.left), Math.round(s.width - m.width), Math.round(s.bottom - m.bottom), s.height > 100]; }")
    check(box[:3] == [0, 0, 0] and box[3], f"posición: {box}")
    await t.type("Idea: el capítulo 3 va antes")
    await t.key("Shift+Enter")
    await t.wait(900)
    saved = await t.ev("() => JSON.parse(localStorage.getItem('treedots-mock')).scratch")
    check(saved.get("d1", "").startswith("Idea: el capítulo 3 va antes"), f"no se guardó: {saved}")
    # cada documento tiene el suyo
    await t.ev("() => window.treedots.openDoc('d2')"); await t.wait(250)
    check(await t.ev("() => document.querySelector('.Scratch-text').value") == "", "el otro documento muestra las notas del primero")
    check(await t.ev("() => document.querySelector('.Scratch-title').textContent") == "Anotador · Otro", "título")
    await t.ev("() => window.treedots.openDoc('d1')"); await t.wait(250)
    check((await t.ev("() => document.querySelector('.Scratch-text').value")).startswith("Idea:"), "no volvió el texto")
    # Esc cierra; el indicador de la barra muestra que tiene notas
    await t.p.click(".Scratch-text"); await t.key("Escape"); await t.wait(150)
    check(await t.ev("() => document.querySelector('.Scratch').classList.contains('u-hidden')"), "Esc no lo cerró")
    check(await t.ev("() => document.querySelector('.st-scratch').classList.contains('has-text')"), "el indicador no marca que hay notas")
    await t.p.click(".st-scratch"); await t.wait(200)
    check(await t.ev("() => !document.querySelector('.Scratch').classList.contains('u-hidden')"), "el botón de la barra no lo abrió")
    # al reabrir la app sigue ahí (y abierto)
    await t.p.reload(); await t.p.wait_for_function("window.treedots && window.treedots.outline && window.treedots.outline.store"); await t.wait(400)
    check(await t.ev("() => !document.querySelector('.Scratch').classList.contains('u-hidden') && document.querySelector('.Scratch-text').value.startsWith('Idea:')"), "no se conservó al reabrir")
    # despegar como ventanita flotante, moverla, y que lo recuerde
    await t.p.click(".Scratch-btn"); await t.wait(200)
    b = await t.ev("() => { const r = document.querySelector('.Scratch').getBoundingClientRect(); return [r.x, r.y, r.width, r.height, document.querySelector('.Scratch').classList.contains('is-floating')]; }")
    check(b[4] and b[2] < 600 and b[3] < 500, f"no quedó flotante: {b}")
    await t.p.mouse.move(b[0] + 60, b[1] + 15); await t.p.mouse.down()
    await t.p.mouse.move(b[0] - 100, b[1] + 100, steps=5); await t.p.mouse.up(); await t.wait(150)
    r = await t.ev("() => window.treedots.settings.scratchRect")
    check(r and abs(r["x"] - (b[0] - 160)) < 3 and abs(r["y"] - (b[1] + 85)) < 3, f"no se movió: {b} → {r}")
    await t.p.reload(); await t.p.wait_for_function("window.treedots && window.treedots.outline && window.treedots.outline.store"); await t.wait(400)
    b2 = await t.ev("() => { const r = document.querySelector('.Scratch').getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), document.querySelector('.Scratch').classList.contains('is-floating')]; }")
    check(b2[2] and abs(b2[0] - r["x"]) < 2 and abs(b2[1] - r["y"]) < 2, f"no recordó la ventanita: {b2} vs {r}")
    # acoplar de nuevo abajo
    await t.p.click(".Scratch-btn"); await t.wait(200)
    check(await t.ev("() => { const s = document.querySelector('.Scratch').getBoundingClientRect(), m = document.getElementById('main').getBoundingClientRect(); return !document.querySelector('.Scratch').classList.contains('is-floating') && Math.abs(s.bottom - m.bottom) < 2 && Math.abs(s.width - m.width) < 2; }"), "no volvió a acoplarse")


@test
async def barra_de_estado_util(t):
    data = tree_doc()
    data["nodes"]["h1"]["checkbox"] = True
    data["nodes"]["h1"]["checked"] = True
    data["nodes"]["h2"]["checkbox"] = True
    await t.open(data)
    check("1 de 2 tareas" in (await t.ev("() => document.querySelector('.StatusBar').textContent")), "tareas")
    check("Copia: nunca" in await t.ev("() => document.querySelector('.StatusBar').textContent"), "última copia")
    # ruta del zoom, con clic para volver
    await t.ev("() => window.treedots.outline.zoom('n')"); await t.wait(150)
    path = await t.ev("() => [...document.querySelectorAll('.st-path a')].map(a => a.textContent).join('/')")
    check(path == "Árbol/padre/hijo 2/nieto", f"ruta: {path}")
    await t.p.click(".st-path a >> text=padre"); await t.wait(150)
    check(await t.ev("() => window.treedots.outline.zoomId") == "p", "clic en la ruta no fue al ítem")
    await t.ev("() => window.treedots.outline.zoom(null)"); await t.wait(150)
    # selección de varios ítems
    await t.edit("hijo 1")
    await t.key("Shift+ArrowDown"); await t.wait(100)
    await t.key("Shift+ArrowDown"); await t.wait(200)
    sel = await t.ev("() => document.querySelector('.st-sel').textContent")
    check(sel.startswith("Selección: ") and "ítems" in sel, f"selección: {sel}")
    # clic derecho: ocultar partes
    await t.p.click(".StatusBar", button="right"); await t.wait(100)
    await t.p.click(".Menu-item >> text=Tareas"); await t.wait(100)
    check(await t.ev("() => document.querySelector('.StatusBar > span[title^=Tareas]').classList.contains('u-hidden')"), "no ocultó las tareas")


@test
async def busqueda_con_filtros(t):
    import datetime
    hoy = datetime.date.today().isoformat()
    nodes = {
        "a": node("a", "d1", "d1", 1, f"Llamar a Ana !({hoy}) #trabajo", checkbox=True),
        "b": node("b", "d1", "d1", 2, "Llamar al banco !(2020-01-10)", checkbox=True),
        "c": node("c", "d1", "d1", 3, "Comprar pan #casa", checkbox=True, checked=True),
        "d": node("d", "d1", "d1", 4, "Idea azul para la novela", color=5),
        "e": node("e", "d2", "d2", 1, "Llamar a la editorial"),
    }
    data = {"docs": [doc("d1", "Tareas"), doc("d2", "Novela", pos=2)], "nodes": nodes, "images": {}, "settings": {}}
    await t.open(data)
    async def q(text):
        await t.ev("() => window.treedots.itemFinder('')"); await t.wait(100)
        await t.p.fill(".Finder-input", text); await t.wait(400)
        r = await t.ev("() => [...document.querySelectorAll('.Finder-item .hit')].map(e => e.textContent.split(' ').slice(0, 3).join(' ')).sort().join('|')")
        await t.key("Escape"); await t.wait(80)
        return r
    check((await q("llamar pendiente")) == "Llamar a Ana|Llamar al banco", f"pendiente: {await q('llamar pendiente')}")
    check((await q("hecho")).startswith("Comprar pan"), "hecho")
    check((await q("fecha:hoy")).startswith("Llamar a Ana"), f"fecha:hoy: {await q('fecha:hoy')}")
    check((await q("fecha:vencidas")).startswith("Llamar al banco"), "vencidas")
    check((await q("color:azul")) == "Idea azul para", "color")
    check((await q("llamar -banco doc:novela")) == "Llamar a la", f"doc y excluir: {await q('llamar -banco doc:novela')}")
    check((await q('"a la editorial"')) == "Llamar a la", "frase")
    # guardar la búsqueda: aparece en el panel de marcadores
    await t.ev("() => window.treedots.itemFinder('pendiente')"); await t.wait(200)
    await t.p.click(".Finder-save"); await t.wait(150)
    await t.p.fill(".Modal:last-of-type .Finder-input, .Finder-input >> nth=-1", "Mis pendientes"); await t.key("Enter"); await t.wait(150)
    await t.key("Escape"); await t.wait(100)
    check(await t.ev("() => (window.treedots.settings.savedSearches || []).map(s => s.name + '=' + s.q).join()") == "Mis pendientes=pendiente", "no guardó la búsqueda")
    await t.ev("() => window.treedots.togglePane('bookmarks')"); await t.wait(150)
    await t.p.click(".SavedSearch"); await t.wait(400)
    check(await t.ev("() => document.querySelectorAll('.Finder-item').length") == 2, "la búsqueda guardada no trae los pendientes")


@test
async def busqueda_filtros_nuevos(t):
    nodes = {
        "a": node("a", "d1", "d1", 1, "TODO revisar la genealogía"),
        "b": node("b", "d1", "d1", 2, "IDEA una partida nueva"),
        "c": node("c", "d1", "d1", 3, "tarea pendiente común", checkbox=True),
        "d": node("d", "d1", "d1", 4, "dicen que [@Aldric hijo de/padre de @Bran]"),
        "e": node("e", "d1", "d1", 5, "la caída !!(Primera Edad 455)"),
        "f": node("f", "d1", "d1", 6, "cita [p. 3](treedots://pdf/x?ann=1&page=3)"),
    }
    await t.open({"docs": [doc("d1", "Prueba")], "nodes": nodes, "images": {}, "settings": {}})
    async def q(text):
        await t.ev("() => window.treedots.itemFinder('')"); await t.wait(100)
        await t.p.fill(".Finder-input", text); await t.wait(400)
        r = await t.ev("() => [...document.querySelectorAll('.Finder-item .hit')].map(e => e.textContent.split(' ')[0]).sort().join('|')")
        await t.key("Escape"); await t.wait(80)
        return r
    r = await q("TODO"); check(r == "TODO", f"TODO: {r}")
    r = await q("parahacer"); check(r == "IDEA|TODO", f"parahacer: {r}")
    r = await q("pendiente"); check(r == "tarea", f"pendiente (minúscula) sigue siendo tareas: {r}")
    r = await q("relaciones"); check(r == "dicen", f"relaciones: {r}")
    r = await q("rel:padre"); check(r == "dicen", f"rel:padre (al revés): {r}")
    r = await q("rel:casado"); check(r == "", f"rel:casado: {r}")
    r = await q("crono:primera"); check(r == "la", f"crono: {r}")
    r = await q("citas"); check(r == "cita", f"citas: {r}")
    r = await q("cita"); check(r == "cita", f"cita como palabra: {r}")


@test
async def grupos_de_items(t):
    nodes = {"a": node("a", "d1", "d1", 1, "Fingolfin"), "b": node("b", "d1", "d1", 2, "Fëanor"),
             "b1": node("b1", "d1", "b", 1, "Maedhros"), "c": node("c", "d1", "d1", 3, "Finarfin"),
             "d": node("d", "d1", "d1", 4, "Thingol")}
    await t.open({"docs": [doc("d1", "Noldor")], "nodes": nodes, "images": {}, "settings": {}})
    ex = "id => JSON.parse(window.treedots.store.get(id).extra || '{}')"
    order = "() => window.treedots.store.children('d1')"
    # Ctrl+G con b y c seleccionados
    await t.ev("() => window.treedots.outline.setSelection('b', 'c')")
    await t.key("Control+g")
    await t.wait(120)
    gb, gc = (await t.ev(ex, "b")).get("g"), (await t.ev(ex, "c")).get("g")
    check(gb and gb == gc, f"no agrupó: {gb} {gc}")
    check(not (await t.ev(ex, "b1")).get("g"), "el hijo no debe llevar la marca del grupo")
    check(await t.ev("() => document.querySelectorAll('.GroupBracket').length") == 1, "no dibujó el corchete")
    lab = await t.ev("() => document.querySelector('.GroupBracket-label').textContent")
    check(lab == "GRUPO", f"nombre por defecto: {lab}")
    # el corchete va al borde derecho del documento, no donde termina el texto
    pos = await t.ev("() => { const b = document.querySelector('.GroupBracket').getBoundingClientRect(); const d = document.querySelector('.Document').getBoundingClientRect(); return [b.left, b.right, d.right]; }")
    check(pos[2] - 60 <= pos[0] and pos[1] <= pos[2], f"el corchete no está al borde derecho dentro del documento: {pos}")
    # nombre y color desde el menú del nombre
    await t.p.click(".GroupBracket-label")
    await t.p.click(".Menu-item >> text=Cambiar nombre…")
    await t.p.fill(".Modal input", "Casa de Fëanor")
    await t.key("Enter")
    await t.wait(120)
    check(await t.ev("() => document.querySelector('.GroupBracket-label').textContent") == "Casa de Fëanor", "no cambió el nombre")
    await t.p.click(".GroupBracket-label")
    await t.p.click(".Menu-colors .Menu-color >> nth=1")
    await t.wait(120)
    check((await t.ev(ex, "b")).get("gc") == 2 and (await t.ev(ex, "c")).get("gc") == 2, "el color no es de todo el grupo")
    # clic en el corchete: selecciona el grupo entero
    await t.p.click(".GroupBracket", position={"x": 5, "y": 20})
    sel = await t.ev("() => window.treedots.outline.topLevel(window.treedots.outline.selection)")
    check(sel == ["b", "c"], f"el clic en el corchete no seleccionó el grupo: {sel}")
    # mover un ítem vecino salta el grupo entero; mover un miembro mueve el grupo
    await t.edit("Fingolfin")
    await t.key("Control+ArrowDown")
    await t.wait(100)
    check(await t.ev(order) == ["b", "c", "a", "d"], f"no saltó el grupo: {await t.ev(order)}")
    await t.edit("Finarfin")
    await t.key("Control+ArrowDown")
    await t.wait(100)
    o = await t.ev(order)
    check(o.index("b") + 1 == o.index("c"), f"el grupo se separó al moverlo: {o}")
    # duplicar: la copia es un grupo nuevo
    await t.ev("() => window.treedots.outline.duplicate(['b'])")
    await t.wait(120)
    gs = await t.ev("() => [...window.treedots.store.nodes.values()].map(n => JSON.parse(n.extra || '{}').g).filter(Boolean)")
    check(len(gs) == 4 and len(set(gs)) == 2, f"la copia no es un grupo aparte: {gs}")
    check(await t.ev("() => document.querySelectorAll('.GroupBracket').length") == 2, "no dibujó el corchete de la copia")
    await t.ev("() => window.treedots.undo ? window.treedots.outline.undo() : window.treedots.outline.undo()")
    await t.wait(120)
    # enlace al grupo: abre el documento y selecciona el grupo
    link = await t.ev("async () => (await import('./js/protect.js')).groupLink(window.treedots.outline, 'b')")
    check("group=1" in link and "Casa de Fëanor" in link, f"enlace: {link}")
    await t.ev("() => window.treedots.outline.clearSelection()")
    await t.ev("h => window.treedots.openLink(h.match(/\\((.*)\\)/)[1])", link)
    await t.wait(200)
    sel = await t.ev("() => window.treedots.outline.topLevel(window.treedots.outline.selection)")
    check(sel == ["b", "c"], f"el enlace no seleccionó el grupo: {sel}")
    # [[ ofrece el grupo por su nombre
    await t.edit("Thingol")
    await t.key("End")
    await t.type(" [[casa")
    await t.wait(300)
    ac = await t.ev("() => [...document.querySelectorAll('.Autocomplete-item')].map(e => e.textContent)")
    check(any("Casa de Fëanor" in x for x in ac), f"[[ no ofrece el grupo: {ac}")
    await t.key("Escape")
    await t.exit()
    # filtros de búsqueda
    r = await t.ev("""async () => { const m = await import('./js/search.js');
        const hit = { content: 'Fëanor', note: '', extra: JSON.stringify({ g: 'x', gn: 'Casa de Fëanor', lock: 1 }) };
        const no = { content: 'Fëanor', note: '', extra: '' };
        return [m.matches(hit, m.parseQuery('grupos')), m.matches(hit, m.parseQuery('grupo:casa')), m.matches(hit, m.parseQuery('grupo:otra')),
                m.matches(no, m.parseQuery('grupos')), m.matches(hit, m.parseQuery('bloqueados')), m.matches(no, m.parseQuery('grupo'))]; }""")
    check(r == [True, True, False, False, True, False], f"filtros grupo/bloqueados: {r}")
    # marcador del grupo
    await t.ev("() => window.treedots.addBookmark('d1', 'b', { group: true })")
    bm = await t.ev("() => window.treedots.settings.bookmarks.at(-1)")
    check(bm.get("group") and bm.get("title") == "Casa de Fëanor", f"marcador del grupo: {bm}")
    # bloquear el grupo y borrar: no se borra; desagrupar
    await t.ev("async () => { const p = await import('./js/protect.js'); const o = window.treedots.outline; o.op(() => ['b', 'c'].forEach(id => o.store.update(id, { extra: p.withEx(o.store.get(id), { lock: 1 }) }))); }")
    await t.ev("() => window.treedots.outline.deleteItems(['b'])")
    check("b" in await t.ev(order), "borró un grupo bloqueado")
    await t.ev("async () => { const p = await import('./js/protect.js'); const o = window.treedots.outline; o.op(() => ['b', 'c'].forEach(id => o.store.update(id, { extra: p.withEx(o.store.get(id), { lock: null }) }))); }")
    # borrar un miembro borra el grupo entero
    await t.ev("() => window.treedots.outline.deleteItems(['c'])")
    await t.wait(100)
    o = await t.ev(order)
    check("b" not in o and "c" not in o, f"no borró el grupo entero: {o}")
    await t.ev("() => window.treedots.outline.undo()")
    await t.wait(100)
    await t.ev("() => window.treedots.outline.setSelection('b', 'b')")
    await t.key("Control+Shift+g")
    await t.wait(120)
    check(not (await t.ev(ex, "b")).get("g") and not (await t.ev(ex, "c")).get("g"), "no desagrupó")
    check(await t.ev("() => document.querySelectorAll('.GroupBracket').length") == 0, "quedó el corchete")


@test
async def bloqueo_spoiler_y_contrasena(t):
    nodes = {"a": node("a", "d1", "d1", 1, "Silmarils"), "b": node("b", "d1", "d1", 2, "Final: ||Eärendil|| lleva el Silmaril"),
             "s": node("s", "d1", "d1", 3, "Secreto de Ulmo", "nota secreta"), "s1": node("s1", "d1", "s", 1, "detalle escondido"),
             "e": node("e", "d2", "d2", 1, "Otro documento")}
    await t.open({"docs": [doc("d1", "Notas"), doc("d2", "Otro", 2)], "nodes": nodes, "images": {}, "settings": {}})
    P = "async (f) => { const p = await import('./js/protect.js'); return f; }"
    # bloquear: no se edita ni se borra
    await open_item_menu(t, "a")
    await menu_pick(t, "Bloquear")
    await t.wait(100)
    check(await t.ev("() => document.querySelector('.Node[data-id=a] > .Node-self').classList.contains('is-locked')"), "no marca el bloqueo")
    await t.p.click(".Node[data-id=a] .Node-renderedContent")
    check(not await t.ev("() => !!window.treedots.outline.editing"), "se pudo editar un ítem bloqueado")
    await t.ev("() => window.treedots.outline.deleteItems(['a'])")
    check(await t.ev("() => !!window.treedots.store.get('a')"), "se borró un ítem bloqueado")
    # spoiler de ítem: tapado con un recuadro hasta hacer clic
    await open_item_menu(t, "a")
    await menu_pick(t, "Desbloquear")
    await open_item_menu(t, "a")
    await menu_pick(t, "Spoiler (ocultar hasta hacer clic)")
    await t.wait(100)
    col = await t.ev("() => getComputedStyle(document.querySelector('.Node[data-id=a] .Node-renderedContent')).color")
    check(col == "rgba(0, 0, 0, 0)", f"el spoiler no está tapado: {col}")
    await t.p.click(".Node[data-id=a] .Node-renderedContent")
    check(not await t.ev("() => !!window.treedots.outline.editing"), "el primer clic en el spoiler entró a editar")
    check(await t.ev("() => document.querySelector('.Node[data-id=a] > .Node-self').classList.contains('is-revealed')"), "el clic no mostró el spoiler")
    # spoiler en el texto
    check(await t.ev("() => document.querySelector('.Node[data-id=b] .node-spoiler').textContent") == "Eärendil", "no dibujó ||spoiler||")
    await t.p.click(".Node[data-id=b] .node-spoiler")
    check(await t.ev("() => document.querySelector('.Node[data-id=b] .node-spoiler').classList.contains('is-shown')"), "no se mostró el spoiler del texto")
    # contraseña en un ítem
    await open_item_menu(t, "s")
    await menu_pick(t, "Proteger con contraseña…")
    await t.p.fill(".Modal input >> nth=0", "ulmo1")
    await t.p.fill(".Modal input >> nth=1", "ulmo1")
    await t.key("Enter")
    await t.wait(1500)
    st = await t.ev("() => { const n = window.treedots.store.get('s'); return [n.content, n.note, window.treedots.store.children('s').length, !!JSON.parse(n.extra).sec]; }")
    check(st == ["", "", 0, True], f"no quedó cifrado: {st}")
    await t.ev("() => window.treedots.store.flush()")
    raw = await t.ev("() => localStorage.getItem('treedots-mock')")
    check("detalle escondido" not in raw and "nota secreta" not in raw and "Secreto de Ulmo" not in raw, "el texto en claro sigue en la base")
    check("Protegido con contraseña" in await t.ev("() => document.querySelector('.Node[data-id=s] .Node-renderedContent').textContent"), "no muestra el aviso")
    # contraseña equivocada y luego la correcta
    await t.p.click(".Node[data-id=s] .node-sealed")
    await t.p.fill(".Modal input", "mal")
    await t.key("Enter")
    await t.wait(1500)
    check(await t.ev("() => window.treedots.store.get('s').content") == "", "abrió con la contraseña equivocada")
    await t.p.click(".Node[data-id=s] .node-sealed")
    await t.p.fill(".Modal input", "ulmo1")
    await t.key("Enter")
    await t.wait(1500)
    st = await t.ev("() => [window.treedots.store.get('s').content, window.treedots.store.get('s').note, window.treedots.store.children('s')]")
    check(st == ["Secreto de Ulmo", "nota secreta", ["s1"]], f"no se abrió bien (mismos ids): {st}")
    # al cambiar de documento se vuelve a cerrar solo
    await t.ev("() => window.treedots.openDoc('d2')")
    await t.wait(1500)
    await t.ev("() => window.treedots.openDoc('d1')")
    await t.wait(200)
    check(await t.ev("() => window.treedots.store.get('s').content") == "", "no se volvió a cerrar al salir del documento")
    # documento en solo lectura
    await t.ev("async () => { const p = await import('./js/protect.js'); await p.setDocLock(window.treedots, window.treedots.store.doc, true); p.showDocBanner(window.treedots); }")
    check(await t.ev("() => !!document.querySelector('.DocBanner')"), "no muestra el aviso de solo lectura")
    await t.p.click(".Node[data-id=b] .Node-renderedContent", position={"x": 2, "y": 5})
    check(not await t.ev("() => !!window.treedots.outline.editing"), "se pudo editar un documento en solo lectura")
    await t.p.click(".DocBanner .Btn")
    await t.wait(150)
    check(not await t.ev("() => !!document.querySelector('.DocBanner')"), "Desbloquear no quitó el aviso")
    # documento con contraseña
    await t.ev("async () => { const p = await import('./js/protect.js'); const a = window.treedots; p.protectDoc(a, a.docs.find(d => d.id === 'd2')); }")
    await t.wait(150)
    await t.p.fill(".Modal input >> nth=0", "doc2")
    await t.p.fill(".Modal input >> nth=1", "doc2")
    await t.key("Enter")
    await t.wait(1500)
    raw = await t.ev("() => localStorage.getItem('treedots-mock')")
    check("Otro documento" not in raw, "el documento sigue en claro en la base")
    await t.ev("() => { window.treedots.openDoc('d2'); }")
    await t.wait(300)
    check(await t.ev("() => !!document.querySelector('.DocGate')"), "no pide la contraseña del documento")
    await t.p.fill(".DocGate-input", "doc2")
    await t.key("Enter")
    await t.wait(1500)
    check(await t.ev("() => window.treedots.store && window.treedots.store.id === 'd2' && window.treedots.store.get('e').content") == "Otro documento", "no abrió el documento")
    check(await t.ev("() => !!document.querySelector('.DocBanner')"), "no avisa que está abierto con contraseña")
    await t.ev("() => window.treedots.openDoc('d1')")
    await t.wait(1500)
    raw = await t.ev("() => localStorage.getItem('treedots-mock')")
    check("Otro documento" not in raw, "no se volvió a cifrar al salir")


@test
async def exportar_grupos_y_contrasena(t):
    import json as _j, tempfile, os
    g = _j.dumps({"g": "g1", "gn": "Casa de Fëanor", "gc": 5})
    nodes = {"a": node("a", "d1", "d1", 1, "Noldor"), "b": node("b", "d1", "d1", 2, "Fëanor", extra=g),
             "c": node("c", "d1", "d1", 3, "Juramento", extra=g), "d": node("d", "d1", "d1", 4, "Final ||Eärendil||", extra=_j.dumps({"sp": 1})),
             "e": node("e", "d1", "d1", 5, "Abierto ahora con su clave", extra=_j.dumps({"open": 1})),
             "f": node("f", "d1", "d1", 6, "Cita fija", extra=_j.dumps({"lock": 1}))}
    await t.open({"docs": [doc("d1", "Silmarillion")], "nodes": nodes, "images": {}, "settings": {}})
    html = await t.ev("async () => { const m = await import('./js/features.js'); return m.buildExportHtml(window.treedots); }")
    check('class="it grp g-first"' in html.replace(' has-kids', '') or 'grp g-first' in html, "el HTML no marca el grupo")
    check("g-last" in html and "Casa de Fëanor" in html, "el HTML no cierra el grupo o no lleva el nombre")
    check("spoiler" in html and 'class="node-spoiler"' in html, "el HTML no lleva los spoilers")
    check("Abierto ahora con su clave" not in html, "el HTML exportó un ítem con contraseña")
    check('class="lock"' in html, "el HTML no marca el bloqueo")
    locked = await t.ev("async (h) => { const m = await import('./js/features.js'); return m.lockExportHtml(h, 'abc'); }", html)
    check("Juramento" not in locked and "gatebox" in locked, "el HTML con contraseña quedó en claro")
    path = os.path.join(tempfile.mkdtemp(), "x.html")
    open(path, "w", encoding="utf-8").write(locked)
    pg = await t.p.context.new_page()
    await pg.goto("file://" + path)
    await pg.fill("#gate input", "mala")
    await pg.click("#gate button")
    await pg.wait_for_timeout(1500)
    check("incorrecta" in await pg.text_content("#gate .err"), "no avisó la contraseña incorrecta")
    await pg.fill("#gate input", "abc")
    await pg.click("#gate button")
    await pg.wait_for_timeout(1500)
    check("Juramento" in await pg.text_content("body") and await pg.locator(".bar").count() == 1, "no abrió el HTML con la contraseña")
    await pg.click("li[data-id=d] .c")
    check(await pg.evaluate("() => document.querySelector('li[data-id=d]').classList.contains('shown')"), "el spoiler no se muestra con un clic")
    await pg.close()


@test
async def idiomas(t):
    # sin elección: toma el idioma del sistema (el Chromium de pruebas está en inglés)
    await t.open({"docs": [doc("d1", "Notes")], "nodes": {"a": node("a", "d1", "d1", 1, "Call Ana", checkbox=True), "b": node("b", "d1", "d1", 2, "Call bank", checkbox=True, checked=True)}, "images": {}, "settings": {}}, lang=None)
    await t.ev("() => { window.__tdMissing = []; }")
    check(await t.ev("() => document.documentElement.lang") == "en", "automático = idioma del sistema (en)")
    check(await t.ev("() => document.querySelector('.StatusBar').innerText.includes('tasks')"), "barra de estado en inglés")
    await t.key("Control+,"); await t.wait(200)
    txt = await t.ev("() => document.querySelector('.SettingsPage').innerText")
    check("Settings" in txt and "Language" in txt and "APPEARANCE" in txt.upper(), "configuración en inglés: " + txt[:80])
    await t.key("Escape")
    await t.key("Control+/"); await t.wait(200)
    check("Shortcuts" in await t.ev("() => document.body.innerText"), "ayuda de atajos en inglés")
    await t.key("Escape")
    # filtros con palabras en inglés
    await t.ev("() => window.treedots.itemFinder('')"); await t.wait(100)
    await t.p.fill(".Finder-input", "call pending"); await t.wait(400)
    r = await t.ev("() => [...document.querySelectorAll('.Finder-item .hit')].map(e => e.textContent).join('|')")
    check("Ana" in r and "bank" not in r, "filtro 'pending': " + r)
    await t.key("Escape")
    miss = await t.ev("() => window.__tdMissing")
    check(not miss, "textos sin traducir: " + str(miss))
    # elegido a mano: alemán, y la guía de bienvenida se crea traducida
    await t.open(lang="de")
    check(await t.ev("() => document.documentElement.lang") == "de", "alemán elegido")
    title = await t.ev("() => window.treedots.docs.map(d => d.title).join('|')")
    check("Willkommen bei treedots" in title, "guía en alemán: " + title)
    # todos los idiomas tienen las mismas claves
    n = await t.ev("""async () => { const out = {}; for (const l of ['en','pt','de','fr','it']) out[l] = Object.keys((await import('./js/locales/' + l + '.js')).default).length; return out; }""")
    check(len(set(n.values())) == 1, "mismas claves en todos: " + str(n))


@test
async def borrar_todos_los_datos(t):
    data = simple_doc("uno", "dos")
    data["docs"].append(doc("d2", "Otro", 2))
    data["settings"] = {"welcomed": "true"}
    await t.open(data)
    await t.key("Control+,"); await t.wait(200)
    await t.p.click(".SettingsPage button:has-text('Opciones…')"); await t.wait(150)
    # el menú tiene que quedar encima del modal (antes quedaba detrás)
    top = await t.ev("""() => { const it = [...document.querySelectorAll('.Menu-item')].find(e => e.textContent.includes('Borrar todos los datos'));
        const r = it.getBoundingClientRect(); const el = document.elementFromPoint(r.x + 10, r.y + r.height / 2); return !!el && it.contains(el); }""")
    check(top, "el menú de datos quedó detrás de Configuración")
    await t.p.click(".Menu-item >> text=Borrar todos los datos"); await t.wait(150)
    # sin escribir la palabra no borra
    await t.p.click(".Modal .Btn.is-danger"); await t.wait(150)
    check(await t.ev("() => window.treedots.docs.length") == 2, "borró sin confirmar")
    await t.p.fill(".Modal .Finder-input", "borrar")
    await t.p.click(".Modal .Btn.is-danger"); await t.wait(600)
    titles = await t.ev("() => window.treedots.docs.map(d => d.title)")
    check(titles == ["Bienvenida a treedots"], f"no quedó como recién instalado: {titles}")
    check(await t.ev("() => document.querySelectorAll('.Modal-backdrop').length") == 0, "quedó un modal abierto")


@test
async def cifrado_opcional(t):
    await t.open(simple_doc("secreto"))
    await t.ev("() => sessionStorage.clear()")
    await t.key("Control+,"); await t.wait(300)
    await t.p.click(".Settings-row >> text=Cifrar…"); await t.wait(150)
    inputs = t.p.locator(".Cipher-dialog input[type=password]")
    await inputs.nth(0).fill("clave1234"); await inputs.nth(1).fill("clave1234")
    await t.p.click(".Modal-footer >> text=Cifrar"); await t.wait(150)
    msg = await t.ev("() => document.querySelector('.Cipher-dialog .Unlock-msg').textContent")
    check("casilla" in msg, f"no pidió confirmar el aviso: {msg}")
    await t.p.click(".Cipher-agree input"); await t.p.click(".Modal-footer >> text=Cifrar"); await t.wait(400)
    check(await t.ev("() => !!document.querySelector('.Cipher-on')"), "no quedó cifrada")
    # bloquear: al volver pide la contraseña
    await t.p.click(".Settings-row button:text-is(\"Bloquear\")"); await t.wait(600)
    await t.p.wait_for_selector(".Unlock-input", timeout=5000)
    await t.p.fill(".Unlock-input", "otra"); await t.key("Enter"); await t.wait(200)
    check("no es correcta" in await t.ev("() => document.querySelector('.Unlock-msg').textContent"), "aceptó una contraseña mala")
    await t.p.fill(".Unlock-input", "clave1234"); await t.key("Enter")
    await t.p.wait_for_function("window.treedots && window.treedots.outline && window.treedots.outline.store", timeout=5000)
    check(await t.ev("() => !document.querySelector('.Unlock')"), "no se fue la pantalla de bloqueo")
    check(await t.ev("() => window.treedots.store.get('n0').content") == "secreto", "no abrió los datos")
    # quitar el cifrado
    await t.key("Control+,"); await t.wait(300)
    await t.p.click(".Settings-row >> text=Quitar…"); await t.wait(150)
    await t.p.fill(".Cipher-dialog input[type=password]", "clave1234")
    await t.p.click(".Modal-footer >> text=Quitar cifrado"); await t.wait(400)
    check(await t.ev("() => !!document.querySelector('.Settings-row button') && !document.querySelector('.Cipher-on')"), "no quitó el cifrado")
    await t.ev("() => sessionStorage.clear()")


@test
async def boton_mas_desaparece(t):
    # zoom en un ítem sin hijos: se crea el primer hijo y el + no tiene que quedar
    await t.open(simple_doc("padre"))
    await t.ev("() => window.treedots.outline.zoom('n0')")
    await t.wait(150)
    check(await t.ev("() => window.treedots.store.children('n0').length") == 1, "no creó el primer hijo")
    check(await t.ev("() => !document.querySelector('.Document-addButton')"), "el + quedó después de crear el primer ítem")


@test
async def modo_foco(t):
    await t.open(tree_doc())
    await t.key("F11")
    await t.wait(150)
    hidden = await t.ev("() => ['#ribbon', '#pane', '.StatusBar'].every(q => getComputedStyle(document.querySelector(q)).display === 'none')")
    check(hidden, "el modo foco no ocultó la interfaz")
    await t.edit("nieto")
    await t.wait(150)
    op = await t.ev("() => [getComputedStyle(document.querySelector('.Node[data-id=\"o\"] > .Node-self')).opacity, getComputedStyle(document.querySelector('.Node[data-id=\"n\"] > .Node-self')).opacity]")
    check(float(op[0]) < 0.5 and float(op[1]) == 1, f"no atenuó los otros ítems: {op}")
    await t.exit()
    await t.key("Escape")
    await t.wait(100)
    check(await t.ev("() => !document.body.classList.contains('is-focus')"), "Esc no salió del modo foco")


@test
async def plantillas(t):
    nodes = {
        "tp": node("tp", "d1", "d1", 1, "Reunión"),
        "t1": node("t1", "d1", "tp", 1, "Asistentes"),
        "t2": node("t2", "d1", "tp", 2, "Temas"),
        "t3": node("t3", "d1", "t2", 1, "primer tema"),
        "x": node("x", "d1", "d1", 2, "otro"),
    }
    await t.open({"docs": [doc("d1", "Doc")], "nodes": nodes, "images": {}, "settings": {}})
    await open_item_menu(t, "tp")
    await menu_pick(t, "Guardar como plantilla")
    await t.wait(150)
    await open_item_menu(t, "tp")
    await t.p.hover(".Menu-item:has-text('Más')")
    await t.wait(100)
    labels = await t.ev("() => [...document.querySelectorAll('.Menu-item')].map(e => e.textContent)")
    check(any("Quitar de plantillas" in l for l in labels), f"el menú no ofrece quitar la plantilla: {labels}")
    await t.key("Escape")
    await t.key("Escape")
    await t.edit("otro")
    await t.key("End", "Enter")
    await t.type("/reu")
    await t.wait(200)
    ac = await t.ev("() => [...document.querySelectorAll('.Autocomplete-item')].map(e => e.textContent)")
    check(ac and ac[0].startswith("Reunión"), f"autocompletado de plantillas: {ac}")
    await t.key("Enter")
    await t.wait(300)
    s = await t.store()
    got = [(x["content"], x["depth"]) for x in s]
    check(got[-3:] == [("Asistentes", 0), ("Temas", 0), ("primer tema", 1)] and not any(c.startswith("/") for c, _ in got), f"tras usar la plantilla: {got}")
    # quitarla desde Configuración
    await t.exit()
    await t.key("Control+,")
    await t.wait(300)
    await t.p.get_by_role("button", name="Quitar", exact=True).first.click()
    await t.wait(200)
    check(await t.ev("() => (treedots.settings.templates || []).length") == 0, "no se pudo quitar la plantilla desde Configuración")


@test
async def panel_de_plantillas(t):
    nodes = {
        "tp": node("tp", "d1", "d1", 1, "Reunión"),
        "t1": node("t1", "d1", "tp", 1, "Asistentes"),
        "x": node("x", "d1", "d1", 2, "otro"),
    }
    data = {"docs": [doc("d1", "Doc")], "nodes": nodes, "images": {},
            "settings": {"templates": json.dumps([{"doc": "d1", "node": "tp", "name": "Reunión"}])}}
    await t.open(data)
    check(await t.ev("() => document.querySelector('.Node[data-id=tp] > .Node-self').classList.contains('is-template')"), "el ítem plantilla no tiene marca")
    await t.ev("() => treedots.togglePane('templates')")
    await t.wait(150)
    check(await t.ev("() => document.querySelector('.TemplateItem .DocumentItem-title').textContent") == "Reunión", "el panel no lista la plantilla")
    await t.edit("otro")
    await t.p.click(".TemplateItem")
    await t.wait(300)
    got = [(x["content"], x["depth"]) for x in await t.store()]
    check(got[-2:] == [("otro", 0), ("Asistentes", 0)], f"no insertó la plantilla debajo del ítem: {got}")
    # quitar desde la paleta
    await t.exit()
    await t.key("Control+Shift+P")
    await t.type("quitar plantilla: reu")
    await t.key("Enter")
    await t.wait(200)
    check(await t.ev("() => (treedots.settings.templates || []).length") == 0, "la paleta no quitó la plantilla")
    check(await t.ev("() => !!document.querySelector('.PaneEmpty')"), "el panel no se actualizó")
    check(await t.ev("() => !document.querySelector('.Node[data-id=tp] > .Node-self').classList.contains('is-template')"), "quedó la marca de plantilla")


@test
async def aviso_de_version_nueva(t):
    await t.open(simple_doc("uno"))
    shown = await t.ev("""async () => {
        const { api } = await import('./js/api.js'); const f = await import('./js/features.js');
        api.getInfo = async () => ({ version: '1.0.0' });
        const realFetch = window.fetch;
        window.fetch = async (u) => String(u).includes('api.github.com') ? new Response(JSON.stringify({ tag_name: 'v1.2.0', html_url: 'https://github.com/benabhi/treedots/releases/tag/v1.2.0' })) : realFetch(u);
        await f.checkForUpdates(window.treedots, true);
        const m = document.querySelector('.Modal'); const txt = m ? m.textContent : '';
        document.querySelectorAll('.Modal-backdrop').forEach(e => e.remove());
        window.fetch = async (u) => new Response(JSON.stringify({ tag_name: 'v1.0.0', html_url: 'x' }));
        await f.checkForUpdates(window.treedots, true);
        const again = !!document.querySelector('.Modal');
        window.fetch = realFetch;
        return [txt, again]; }""")
    check("1.2.0" in shown[0], f"no avisó de la versión nueva: {shown}")
    check(not shown[1], "avisó aunque ya está en la última versión")


@test
async def actualizar_desde_la_app(t):
    await t.open(simple_doc("uno"))
    await t.ev("""async () => {
        const { api } = await import('./js/api.js'); const f = await import('./js/features.js');
        api.getInfo = async () => ({ version: '1.0.0' });
        Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
        window.fetch = async (u) => new Response(JSON.stringify({ tag_name: 'v1.2.0', html_url: 'https://github.com/benabhi/treedots/releases/tag/v1.2.0',
          assets: [{ name: 'treedots_1.2.0_amd64.deb', browser_download_url: 'https://github.com/benabhi/treedots/releases/download/v1.2.0/treedots_1.2.0_amd64.deb' },
                   { name: 'treedots_1.2.0_x64-setup.exe', browser_download_url: 'https://github.com/benabhi/treedots/releases/download/v1.2.0/treedots_1.2.0_x64-setup.exe' }] }));
        f.checkForUpdates(window.treedots, true); }""")
    await t.p.wait_for_selector(".Modal .Btn.is-primary", timeout=3000)
    await t.p.click(".Modal .Btn >> text=Actualizar ahora")
    await t.wait(300)
    got = await t.ev("() => window.__tdInstall")
    check(got == {"url": "https://github.com/benabhi/treedots/releases/download/v1.2.0/treedots_1.2.0_x64-setup.exe", "name": "treedots_1.2.0_x64-setup.exe"}, f"instalador: {got}")


@test
async def atajos_configurables(t):
    await t.open(simple_doc("uno"))
    await t.key("Control+,")
    await t.p.wait_for_selector('.KeyBtn[data-id="chrono"]', timeout=3000)
    await t.p.click('.KeyBtn[data-id="chrono"]')
    # uno fijo del editor: avisa y no lo toma
    await t.key("Control+b")
    await t.wait(100)
    check("Negrita" in await t.ev("() => document.querySelector('.Toast') ? document.querySelector('.Toast').textContent : ''"), "no avisó del choque con Negrita")
    # uno de otra acción: también avisa
    await t.key("Control+Shift+j")
    await t.wait(100)
    check("Diario" in await t.ev("() => document.querySelector('.Toast').textContent"), "no avisó del choque con el diario")
    await t.key("Control+Alt+k")
    await t.wait(100)
    check(await t.ev("() => document.querySelector('.KeyBtn[data-id=chrono]').textContent") == "Ctrl+Alt+K", "no tomó el atajo nuevo")
    check(await t.ev("() => window.treedots.settings.shortcuts.chrono") == "Ctrl+Alt+K", "no se guardó")
    await t.key("Escape")
    await t.p.wait_for_function("() => !document.querySelector('.Modal-backdrop')", timeout=2000)
    # el viejo ya no hace nada y el nuevo sí
    await t.key("Control+Shift+t"); await t.wait(150)
    check(await t.ev("() => !document.querySelector('.Chrono')"), "el atajo viejo sigue andando")
    await t.key("Control+Alt+k")
    await t.p.wait_for_selector(".Chrono", timeout=3000)
    await t.key("Escape")
    # la ayuda y la paleta muestran el atajo nuevo
    await t.ev("() => window.treedots.toggleHelp()")
    check(await t.ev("() => [...document.querySelectorAll('.HelpPane-row')].some(r => r.textContent.includes('Cronología') && r.querySelector('kbd').textContent === 'Ctrl+Alt+K')"), "la ayuda muestra el atajo viejo")
    # Ctrl+/ con el carácter "/" (teclado español: Shift+7) sigue abriendo la ayuda
    await t.ev("() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Digit7', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))")
    await t.wait(100)
    check(await t.ev("() => document.querySelector('#help').classList.contains('u-hidden')"), "Ctrl+/ por carácter no cerró la ayuda")
    # volver al de fábrica
    await t.key("Control+,")
    await t.p.wait_for_selector('.KeyBtn[data-id="chrono"]', timeout=3000)
    await t.p.click('.KeyBtn[data-id="chrono"] + .KeyReset')
    check(await t.ev("() => !(window.treedots.settings.shortcuts || {}).chrono"), "no volvió al de fábrica")


@test
async def aviso_base_abierta_en_otra_pc(t):
    await t.open(simple_doc("uno"))
    check(await t.ev("() => !document.querySelector('.Modal')"), "avisó sin que haya otra PC")
    await t.ev("() => localStorage.setItem('treedots-mock-elsewhere', JSON.stringify({ host: 'NOTEBOOK-LIVING', minutes: 1 }))")
    await t.p.reload()
    await t.p.wait_for_selector(".Modal", timeout=5000)
    txt = await t.ev("() => document.querySelector('.Modal').textContent")
    check("NOTEBOOK-LIVING" in txt and "otra PC" in txt, f"aviso: {txt}")
    await t.p.click(".Modal .Btn >> text=Cerrar treedots")
    await t.wait(200)
    check(await t.ev("() => window.__tdQuit === true"), "no cerró la app")
    await t.ev("() => localStorage.removeItem('treedots-mock-elsewhere')")


@test
async def configuracion_como_pagina(t):
    await t.open(simple_doc("uno"))
    await t.key("Control+,")
    await t.p.wait_for_selector(".SettingsPage", timeout=3000)
    check(await t.ev("() => !document.querySelector('.Modal') && getComputedStyle(document.querySelector('.Document')).display === 'none'"), "no es una página")
    nav = await t.ev("() => [...document.querySelectorAll('.SettingsNav-item')].map(e => e.textContent)")
    check(nav[:3] == ["Apariencia", "Edición", "Atajos"] and "Acerca de" in nav, f"secciones: {nav}")
    # clic en una sección: salta y queda marcada
    await t.p.click('.SettingsNav-item[data-sec="security"]')
    await t.wait(200)
    check(await t.ev("() => document.querySelector('.SettingsNav-item.is-active').dataset.sec") == "security", "no marcó la sección")
    top = await t.ev("() => document.querySelector('.SettingsSection[data-sec=security]').getBoundingClientRect().top - document.getElementById('main').getBoundingClientRect().top")
    check(top < 80, f"no saltó a la sección: {top}")
    # buscador
    await t.p.fill(".SettingsSearch", "copias")
    await t.wait(100)
    vis = await t.ev("() => [...document.querySelectorAll('.SettingsSection')].filter(e => !e.classList.contains('u-hidden')).map(e => e.dataset.sec)")
    check(vis == ["backups"], f"buscar 'copias': {vis}")
    await t.p.fill(".SettingsSearch", "idioma")
    await t.wait(100)
    rows = await t.ev("() => [...document.querySelectorAll('.Settings-row')].filter(e => !e.classList.contains('u-hidden') && e.offsetParent).length")
    check(rows == 1, f"buscar 'idioma': {rows} filas")
    await t.p.fill(".SettingsSearch", "zzzz")
    check(await t.ev("() => !document.querySelector('.SettingsPage .Page-empty').classList.contains('u-hidden')"), "no avisó que no hay resultados")
    # cambiar una opción sigue andando
    await t.p.fill(".SettingsSearch", "")
    await t.p.select_option(".Settings-row select:has(option[value=dark])", "dark")
    check(await t.ev("() => document.body.classList.contains('theme-dark')"), "no cambió el tema")
    # Esc (fuera del buscador) vuelve al documento
    await t.ev("() => document.activeElement.blur()")
    await t.key("Escape")
    await t.wait(100)
    check(await t.ev("() => !document.querySelector('.SettingsPage') && getComputedStyle(document.querySelector('.Document')).display !== 'none'"), "Esc no volvió al documento")


@test
async def errores_quedan_en_el_registro(t):
    await t.open(simple_doc("uno"))
    await t.ev("() => { setTimeout(() => { throw new Error('falla de prueba'); }, 0); Promise.reject(new Error('promesa de prueba')); }")
    await t.wait(200)
    errs = await t.ev("() => window.__tdErrors || []")
    check(any("falla de prueba" in e for e in errs) and any("promesa de prueba" in e for e in errs), f"no se registraron los errores: {errs}")


@test
async def diario(t):
    await t.open(simple_doc("uno"))
    await t.key("Control+Shift+J")
    await t.wait(500)
    title = await t.ev("() => treedots.store.doc.title")
    check(title == "Diario", f"no abrió el Diario: {title}")
    await t.type("algo de hoy")
    await t.exit(); await t.flush()
    info = await t.ev("""() => { const s = treedots.store, o = treedots.outline; const day = s.get(o.rootId);
        const month = s.get(s.parentOf(o.rootId)); const year = s.get(s.parentOf(month.id));
        return [year.content, month.content, day.content, s.children(day.id).map(k => s.get(k).content)]; }""")
    import datetime
    today = datetime.date.today()
    check(info[0] == f"## {today.year}" and info[2] == f"!({today.isoformat()})" and info[3] == ["algo de hoy"], f"estructura del diario: {info}")
    # la segunda vez reutiliza el mismo día
    await t.ev("() => treedots.openDoc(treedots.docs.find(d => d.title !== 'Diario').id)")
    await t.wait(300)
    await t.key("Control+Shift+J")
    await t.wait(500)
    n = await t.ev("() => treedots.store.children(treedots.outline.rootId).length")
    check(n == 1, f"se duplicó el día: {n} hijos")


@test
async def captura_rapida(t):
    await t.open(simple_doc("uno"))
    await t.key("Control+Alt+Space")
    await t.wait(200)
    check(await t.ev("() => !!document.querySelector('.QuickCapture textarea')"), "no se abrió la captura rápida")
    await t.type("comprar pan")
    await t.key("Enter")
    await t.wait(500)
    titles = await t.ev("() => treedots.docs.map(d => d.title)")
    check("Bandeja de entrada" in titles, f"no se creó la bandeja: {titles}")
    await t.ev("() => treedots.openDoc(treedots.docs.find(d => d.title === 'Bandeja de entrada').id)")
    await t.wait(300)
    check(await t.items() == ["comprar pan"], f"bandeja: {await t.items()}")
    check(await t.items() != [], "")


@test
async def exportar_html(t):
    await t.open(simple_doc("# Capítulo", "con **negrita**", "```mermaid\ngraph LR\n A --> B\n```", title="Libro"))
    async with t.p.expect_download() as dl:
        await t.key("Control+Shift+P")
        await t.type("exportar documento a html")
        await t.key("Enter")
    d = await dl.value
    html = open(await d.path(), encoding="utf-8").read()
    check("<h1 class=\"title\">Libro</h1>" in html and "<b>negrita</b>" in html, "faltan el título o el formato")
    check("<svg" in html, "el diagrama no se exportó como imagen")
    if os.environ.get("TD_SHOTS"):
        open("/tmp/export.html", "w", encoding="utf-8").write(html)


PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="


@test
async def exportar_html_interactivo(t):
    nodes = {
        "a": node("a", "d1", "d1", 1, "Padre", note="nota del padre"),
        "b": node("b", "d1", "a", 1, "Hijo con [foto.png](tdimg:IMG1)"),
        "c": node("c", "d1", "b", 1, "Nieto"),
        "e": node("e", "d1", "d1", 2, "Otro [enlace](treedots://node/c)"),
    }
    await t.open({"docs": [doc("d1", "Libro")], "nodes": nodes, "images": {"IMG1": PNG}, "settings": {}})
    html = await t.ev("async () => { const m = await import('./js/features.js'); return m.buildExportHtml(window.treedots); }")
    page = await t.p.context.new_page()
    try:
        await page.set_content(html)
        ev = page.evaluate
        check(await ev("() => document.querySelectorAll('li.has-kids').length") == 2, "no marca los ítems con hijos")
        # colapsar con la flecha
        await page.hover("li[data-id=a] > .row")
        await page.click("li[data-id=a] > .row .tog")
        check(await ev("() => document.querySelector('li[data-id=a]').classList.contains('is-collapsed') && !document.querySelector('li[data-id=b]').offsetParent"), "la flecha no colapsa")
        await page.click("button[data-act=expand]")
        check(await ev("() => !!document.querySelector('li[data-id=c]').offsetParent"), "expandir todo no muestra los nietos")
        # entrar en un punto
        await page.click("li[data-id=b] > .row .bul")
        await page.wait_for_timeout(100)
        check(await ev("() => document.body.classList.contains('zoomed') && document.querySelector('h1.title').textContent.includes('Hijo')"), "clic en el punto no hace zoom")
        check(await ev("() => !document.querySelector('li[data-id=e]').offsetParent && !!document.querySelector('li[data-id=c]').offsetParent"), "el zoom no muestra solo la rama")
        check(await ev("() => document.querySelector('.crumbs').textContent.includes('Libro') && document.querySelector('.crumbs').textContent.includes('Padre')"), "faltan las migas de pan")
        await page.click(".crumbs a >> nth=0")
        await page.wait_for_timeout(100)
        check(await ev("() => !document.body.classList.contains('zoomed')"), "no vuelve a la raíz")
        # enlace interno lleva al ítem
        check(await ev("() => document.querySelector('li[data-id=e] .node-link').getAttribute('href') === '#c'"), "el enlace interno no apunta al ítem")
        # adjunto: vista previa y descarga
        check(await ev("() => { const a = document.querySelector('a.node-file'); return a && a.getAttribute('download') === 'foto.png' && a.href.startsWith('blob:'); }"), "el adjunto no se puede descargar")
        await page.click("a.node-file")
        check(await ev("() => document.querySelector('.lb').classList.contains('open') && !!document.querySelector('.lb-body img') && document.querySelector('.lb-dl').getAttribute('download') === 'foto.png'"), "no abre la vista previa del adjunto")
        await page.keyboard.press("Escape")
        check(await ev("() => !document.querySelector('.lb').classList.contains('open')"), "Esc no cierra la vista previa")
        check(await ev("() => !document.querySelector('[contenteditable]')"), "el export no es de solo lectura")
    finally:
        await page.close()


@test
async def bienvenida_al_primer_inicio(t):
    await t.open()
    title = await t.ev("() => window.treedots.store.doc.title")
    check(title == "Bienvenida a treedots", f"no abrió la guía: {title}")
    n = len(await t.store())
    check(n > 20, f"la guía quedó corta: {n} ítems")
    await t.p.reload()
    await t.p.wait_for_function("window.treedots && window.treedots.outline && window.treedots.outline.store")
    await t.wait(200)
    check(await t.ev("() => window.treedots.docs.filter(d => d.title === 'Bienvenida a treedots').length") == 1, "la guía se duplicó al reabrir")
    # sin logo en la barra lateral (ya está en la ventana); borrar la guía no la vuelve a crear
    check(await t.ev("() => !document.querySelector('.RibbonBrand')"), "sigue el logo en la barra lateral")


@test
async def imprimir_pdf(t):
    await t.open(simple_doc("uno", title="Libro"))
    await t.ev("() => { window.__printed = 0; }")
    await t.key("Control+Shift+P")
    await t.type("pdf")
    await t.key("Enter")
    await t.wait(800)
    check(await t.ev("() => { const f = document.querySelector('.PrintFrame'); return !!f && f.contentDocument.body.innerText.includes('Libro'); }"), "no se preparó la página para imprimir")


@test
async def indice_de_cabeceras(t):
    nodes = {
        "a": node("a", "d1", "d1", 1, "# Capítulo uno"),
        "b": node("b", "d1", "a", 1, "## Sección **1.1**"),
        "c": node("c", "d1", "b", 1, "### Detalle"),
        "x": node("x", "d1", "b", 2, "texto común"),
        "e": node("e", "d1", "d1", 2, "otro con formato de cabecera", heading=2),
    }
    await t.open({"docs": [doc("d1", "Libro")], "nodes": nodes, "images": {}, "settings": {}})
    await t.key("Control+Shift+I")
    await t.wait(200)
    rows = await t.ev("() => [...document.querySelectorAll('.IndexItem')].map(e => [e.textContent, e.className.match(/level(\\d)/)[1]])")
    check(rows == [["Capítulo uno", "1"], ["Sección 1.1", "2"], ["Detalle", "3"], ["otro con formato de cabecera", "2"]], f"índice: {rows}")
    if os.environ.get("TD_SHOTS"): await t.p.screenshot(path="/tmp/shot_indice.png")
    await t.p.click(".IndexItem >> text=Detalle")
    await t.wait(150)
    check(await t.ev("() => document.activeElement.closest('.Node')?.dataset.id") == "c", "el clic en el índice no fue al ítem")
    # se actualiza al escribir una cabecera nueva
    await t.edit("texto común")
    await t.key("Home")
    await t.type("### ")
    await t.wait(500)
    n = await t.ev("() => document.querySelectorAll('.IndexItem').length")
    check(n == 5, f"el índice no se actualizó: {n}")


@test
async def vista_rapida_con_ctrl_clic(t):
    nodes = {
        "a": node("a", "d1", "d1", 1, "en el primero"),
        "b": node("b", "d2", "d2", 1, "contenido del segundo"),
        "c": node("c", "d2", "b", 1, "hijo del segundo"),
    }
    await t.open({"docs": [doc("d1", "Primero"), doc("d2", "Segundo", 2)], "nodes": nodes, "images": {}, "settings": {}})
    await t.p.click('.DocumentItem-header[data-id="d2"]', modifiers=["Control"])
    await t.wait(400)
    txt = await t.ev("() => document.querySelector('.Peek')?.innerText || ''")
    check("Segundo" in txt and "hijo del segundo" in txt, f"vista rápida: {txt!r}")
    check(await t.items() == ["en el primero"], "cambió el documento abierto")
    if os.environ.get("TD_SHOTS"): await t.p.screenshot(path="/tmp/shot_peek.png")
    await t.key("Escape")
    await t.wait(300)
    check(await t.ev("() => !document.querySelector('.Peek')"), "Esc no cerró la vista rápida")
    await t.p.click('.DocumentItem-header[data-id="d2"]', modifiers=["Control"])
    await t.wait(300)
    await t.p.click(".Peek .Btn")
    await t.wait(400)
    check(await t.items() == ["contenido del segundo", "hijo del segundo"], f"Abrir no abrió: {await t.items()}")


@test
async def pasar_item_a_documento_nuevo(t):
    await t.open(tree_doc())
    await t.p.hover('.Node[data-id="h2"] > .Node-self')
    await t.p.click('.Node[data-id="h2"] > .Node-self [data-action="menu"]', force=True)
    await t.wait(150)
    await menu_pick(t, "Pasar a documento nuevo")
    await t.wait(600)
    s = await t.store()
    got = [x["content"] for x in s]
    check(len(got) == 4 and got[2].startswith("[hijo 2](treedots://doc/"), f"documento original: {got}")
    titles = await t.ev("() => [...document.querySelectorAll('.DocumentItem-title')].map(e => e.textContent)")
    check("hijo 2" in titles, f"no apareció el documento nuevo: {titles}")
    await t.p.click(".node-link >> text=hijo 2")
    await t.wait(500)
    check(await t.items() == ["nieto"], f"el documento nuevo no tiene los hijos: {await t.items()}")


@test
async def corrector_ortografico_se_puede_apagar(t):
    await t.open(simple_doc("hola"))
    await t.edit("hola")
    check(await t.ev("() => document.activeElement.spellcheck") is True, "el corrector no está activo por defecto")
    await t.exit()
    await t.ev("() => { treedots.settings.spellcheck = false; }")
    await t.edit("hola")
    check(await t.ev("() => document.activeElement.spellcheck") is False, "el corrector sigue activo")


@test
async def clic_en_punto_de_padre_colapsa(t):
    await t.open(tree_doc())
    await t.p.locator('.Node[data-id="p"] > .Node-self .Node-bullet').click()
    await t.wait(150)
    check(await t.items() == ["padre", "otro"], f"no colapsó: {await t.items()}")
    await t.p.locator('.Node[data-id="p"] > .Node-self .Node-bullet').click()
    await t.wait(150)
    check(len(await t.items()) == 5, "no se expandió")


@test
async def clic_en_punto_de_hoja_hace_zoom(t):
    await t.open(tree_doc())
    await t.p.locator('.Node[data-id="h1"] > .Node-self .Node-bullet').click()
    await t.wait(200)
    title = await t.ev("() => document.querySelector('.Document-title, .Document-titleSelf').innerText")
    check("hijo 1" in title, f"no hizo zoom: {title}")
    crumbs = await t.ev("() => document.querySelector('.DocumentBreadcrumb').innerText")
    check("Árbol" in crumbs and "padre" in crumbs, f"breadcrumb: {crumbs}")


@test
async def zoom_con_teclado_y_volver(t):
    await t.open(tree_doc())
    await t.edit("hijo 2")
    await t.key("Control+BracketRight")
    await t.wait(150)
    check(await t.items() == ["nieto"], f"zoom: {await t.items()}")
    await t.key("Control+BracketLeft")
    await t.wait(150)
    check(await t.items() == ["hijo 1", "hijo 2", "nieto"], f"Ctrl+[ debe subir un nivel: {await t.items()}")
    await t.key("Control+BracketLeft")
    await t.wait(150)
    check(len(await t.items()) == 5, f"no volvió al documento: {await t.items()}")


@test
async def anidado_muy_profundo(t):
    nodes = {}
    parent = "d1"
    for i in range(60):
        nodes[f"z{i}"] = node(f"z{i}", "d1", parent, 1, f"nivel {i}")
        parent = f"z{i}"
    await t.open({"docs": [doc("d1", "Profundo")], "nodes": nodes, "images": {}, "settings": {}})
    check(len(await t.items()) == 60, "no se dibujaron los 60 niveles")
    # a 60 niveles el texto no entra: tiene que haber scroll horizontal para llegar (no quedar cortado)
    r = await t.ev("""() => { const c = document.querySelector('.DocumentContainer'); c.scrollLeft = 1e9;
        const last = [...document.querySelectorAll('.Node-renderedContent')].pop().getBoundingClientRect(), cr = c.getBoundingClientRect();
        return [getComputedStyle(c).overflowX, last.left >= cr.left - 1 && last.left < cr.right, last.width]; }""")
    check(r[0] == "auto" and r[1], f"el texto del nivel 60 queda fuera de la vista: {r}")
    check(r[2] >= 100, f"el texto del nivel 60 quedó demasiado angosto: {r[2]}px")
    await t.edit("nivel 59")
    await t.key("Control+BracketRight")
    await t.wait(200)
    crumbs = await t.ev("() => document.querySelector('.DocumentBreadcrumb').scrollWidth <= document.querySelector('.DocumentBreadcrumb').clientWidth + 1")
    check(crumbs, "el breadcrumb se desborda")


@test
async def seleccion_arrastrando_el_mouse(t):
    await t.open(simple_doc("uno", "dos", "tres", "cuatro"))
    a = await t.p.locator(".Document-children .Node-renderedContent").nth(0).bounding_box()
    c = await t.p.locator(".Document-children .Node-renderedContent").nth(2).bounding_box()
    await t.p.mouse.move(a["x"] + 10, a["y"] + 8)
    await t.p.mouse.down()
    for k in range(1, 11):
        await t.p.mouse.move(a["x"] + 10, a["y"] + 8 + (c["y"] - a["y"]) * k / 10)
    await t.p.mouse.up()
    sel = await t.ev("() => window.treedots.outline.selection.length")
    check(sel == 3, f"seleccionó {sel} ítems")


@test
async def ctrl_a_selecciona_texto_item_y_todo(t):
    await t.open(simple_doc("uno", "dos", "tres"))
    await t.edit("dos")
    await t.key("Control+a")
    check(await t.ev("() => window.treedots.outline.selection.length") == 0, "la primera Ctrl+A debe seleccionar texto")
    await t.key("Control+a")
    check(await t.ev("() => window.treedots.outline.selection.length") == 1, "la segunda Ctrl+A debe seleccionar el ítem")
    await t.key("Control+a")
    check(await t.ev("() => window.treedots.outline.selection.length") == 3, "la tercera Ctrl+A debe seleccionar todo")


@test
async def borrar_y_mover_una_seleccion(t):
    await t.open(simple_doc("a", "b", "c", "d"))
    await t.edit("b")
    await t.key("Shift+ArrowDown")
    check(await t.ev("() => window.treedots.outline.selection.length") == 2, "Shift+↓ no seleccionó 2")
    await t.key("Tab")
    s = await t.store()
    check([x["depth"] for x in s] == [0, 1, 1, 0], f"Tab sobre la selección: {[x['depth'] for x in s]}")
    await t.key("Delete")
    s = await t.store()
    check([x["content"] for x in s] == ["a", "d"], f"borrar selección: {[x['content'] for x in s]}")


@test
async def copiar_y_pegar_items(t):
    await t.open(tree_doc())
    await t.edit("padre")
    await t.key("Escape")
    await t.key("Control+c")
    await t.edit("otro")
    await t.key("End", "Enter")
    # el portapapeles interno guarda el árbol: pegamos con el mismo texto
    await t.ev("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'padre\\n    hijo 1\\n    hijo 2\\n        nieto');
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    await t.wait(150)
    s = await t.store()
    check(len(s) == 9, f"no se pegó el árbol completo ({len(s)} ítems)")


@test
async def menu_del_item_color_y_titulo(t):
    await t.open(simple_doc("algo"))
    await t.p.locator(".Document-children .Node-self").first.hover()
    await t.p.locator('.Document-children .Node-self [data-action="menu"]').first.click()
    await t.wait(150)
    check(await t.ev("() => !!document.querySelector('.Menu')"), "no se abrió el menú")
    await t.p.locator(".Menu-color").nth(2).click()
    await t.wait(100)
    s = await t.store()
    check(s[0]["color"] == 3, f"color: {s[0]['color']}")
    await t.p.locator(".Document-children .Node-self").first.hover()
    await t.p.locator('.Document-children .Node-self [data-action="menu"]').first.click()
    await t.p.locator(".Menu-heading").nth(0).click()
    s = await t.store()
    check(s[0]["heading"] == 1, f"título: {s[0]['heading']}")


@test
async def menu_del_item_entra_en_la_ventana(t):
    await t.open(simple_doc(*[f"ítem {i}" for i in range(30)]), height=600)
    last = t.p.locator(".Document-children .Node-self").nth(29)
    await last.scroll_into_view_if_needed()
    await last.hover()
    await t.p.locator('.Document-children .Node-self [data-action="menu"]').nth(29).click()
    await t.wait(150)
    r = await t.ev("() => { const m = document.querySelector('.Menu').getBoundingClientRect(); return [m.top, m.bottom, innerHeight, document.querySelector('.Menu').scrollHeight > document.querySelector('.Menu').clientHeight]; }")
    check(r[0] >= 0 and r[1] <= r[2], f"el menú se sale de la ventana: {r}")


@test
async def ordenar_hijos(t):
    nodes = {"p": node("p", "d1", "d1", 1, "lista")}
    for i, w in enumerate(["pera", "Ánana", "banana", "zapallo", "ajo"]):
        nodes[f"k{i}"] = node(f"k{i}", "d1", "p", i + 1, w)
    await t.open({"docs": [doc("d1", "Orden")], "nodes": nodes, "images": {}, "settings": {}})
    await t.ev("() => window.treedots.outline.sortChildren('p', 'az')")
    s = await t.store()
    check([x["content"] for x in s[1:]] == ["ajo", "Ánana", "banana", "pera", "zapallo"], f"orden: {[x['content'] for x in s[1:]]}")


@test
async def filtro_ctrl_f(t):
    await t.open(simple_doc("manzana roja", "pera", "manzana verde"))
    await t.key("Control+f")
    await t.type("manzana")
    await t.wait(300)
    check(await t.items() == ["manzana roja", "manzana verde"], f"filtro: {await t.items()}")
    check(await t.ev("() => document.querySelectorAll('mark, .hit, .node-hit').length") >= 2, "no resaltó las coincidencias")
    await t.key("Escape")
    await t.wait(200)
    check(len(await t.items()) == 3, "al cerrar el filtro no volvieron todos")


@test
async def busqueda_en_todos_los_documentos(t):
    data = simple_doc("aguja en el primero", "nada")
    data["docs"].append(doc("d2", "Segundo", 2))
    data["nodes"]["x"] = node("x", "d2", "d2", 1, "otra aguja acá")
    await t.open(data)
    await t.key("Control+Shift+o")
    await t.type("aguja")
    await t.wait(400)
    n = await t.ev("() => document.querySelectorAll('.Finder-item').length")
    check(n == 2, f"resultados: {n}")
    await t.p.locator(".Finder-item").nth(1).click()
    await t.wait(300)
    check(await t.ev("() => window.treedots.outline.store.id") == "d2", "no abrió el otro documento")


# ================================================================ DOCUMENTOS Y BARRA LATERAL


@test
async def crear_documento_y_renombrar(t):
    await t.open(simple_doc("x"))
    await t.ev("() => window.treedots.newDoc('doc')")
    await t.wait(200)
    await t.type("Mi documento nuevo")
    await t.key("Enter")
    await t.wait(300)
    names = await t.ev("() => [...document.querySelectorAll('.DocumentItem-title')].map(e => e.innerText)")
    check("Mi documento nuevo" in names, f"sidebar: {names}")


@test
async def muchisimos_documentos_en_la_barra_lateral(t):
    data = simple_doc("x")
    for i in range(400):
        data["docs"].append(doc(f"m{i}", f"Documento número {i:03d}", i + 2))
    await t.open(data, height=700)
    r = await t.ev("""() => { const c = document.querySelector('.Pane-content');
        return { sh: c.scrollHeight, ch: c.clientHeight, oy: getComputedStyle(c).overflowY, rows: c.querySelectorAll('.DocumentItem-header').length,
                 pageScroll: document.documentElement.scrollHeight > innerHeight + 1 }; }""")
    check(r["rows"] == 401, f"filas: {r['rows']}")
    check(r["sh"] > r["ch"] and r["oy"] in ("auto", "scroll"), f"la barra lateral no tiene scroll: {r}")
    check(not r["pageScroll"], "la ventana entera se desborda")
    await t.ev("() => document.querySelector('.Pane-content').scrollTop = 1e9")
    await t.wait(100)
    last = await t.ev("""() => { const rows = document.querySelectorAll('.DocumentItem-header'); const l = rows[rows.length - 1].getBoundingClientRect();
        const c = document.querySelector('.Pane-content').getBoundingClientRect(); return l.bottom <= c.bottom + 1 && l.top >= c.top; }""")
    check(last, "el último documento no se llega a ver con scroll")


@test
async def titulo_de_documento_larguisimo(t):
    data = simple_doc("x", title="Un título larguísimo " * 20)
    await t.open(data)
    r = await t.ev("""() => { const e = document.querySelector('.DocumentItem-title'); const p = document.querySelector('.Pane');
        return [e.scrollWidth > e.clientWidth, getComputedStyle(e).textOverflow, p.scrollWidth <= p.clientWidth + 1]; }""")
    check(r[1] == "ellipsis", f"sin puntos suspensivos: {r}")
    check(r[2], "el panel lateral se desborda a lo ancho")
    ox = await t.visible_overflow_x(".DocumentContainer")
    check(ox <= 0, f"el título del documento genera scroll horizontal ({ox}px)")


@test
async def carpetas_anidadas(t):
    data = simple_doc("x")
    data["docs"].append(doc("f1", "Carpeta", 2, kind="folder"))
    data["docs"].append(doc("f2", "Subcarpeta", 1, parent="f1", kind="folder"))
    data["docs"].append(doc("d3", "Adentro", 1, parent="f2"))
    await t.open(data)
    names = await t.ev("() => [...document.querySelectorAll('.DocumentItem-title')].filter(e => e.offsetParent).map(e => e.innerText)")
    check(names == ["Prueba", "Carpeta", "Subcarpeta", "Adentro"], f"árbol de archivos: {names}")
    await t.p.locator('.DocumentItem-header[data-id="f1"]').click()
    await t.wait(150)
    names = await t.ev("() => [...document.querySelectorAll('.DocumentItem-title')].filter(e => e.offsetParent).map(e => e.innerText)")
    check(names == ["Prueba", "Carpeta"], f"no colapsó la carpeta: {names}")


@test
async def borrar_documento(t):
    data = simple_doc("x")
    data["docs"].append(doc("d2", "Borrame", 2))
    await t.open(data)
    await t.p.locator('.DocumentItem-header[data-id="d2"]').click(button="right")
    await t.wait(150)
    await t.p.locator(".Menu-item", has_text="Eliminar").first.click()
    await t.wait(150)
    btn = t.p.locator(".Modal .Btn.is-danger, .Modal .Btn.is-primary").first
    if await btn.count():
        await btn.click()
    await t.wait(300)
    names = await t.ev("() => [...document.querySelectorAll('.DocumentItem-title')].map(e => e.innerText)")
    check("Borrame" not in names, f"no se borró: {names}")


@test
async def marcadores(t):
    await t.open(tree_doc())
    await t.ev("() => window.treedots.addBookmark('d1', 'n')")
    await t.ev("() => window.treedots.togglePane('bookmarks')")
    await t.wait(150)
    rows = t.p.locator(".Pane-content .DocumentItem-header, .Pane-content [class*=Bookmark]")
    check(await rows.count() >= 1, "no aparece el marcador")
    await rows.first.click()
    await t.wait(250)
    check(await t.ev("() => window.treedots.outline.zoomId") == "n", "el marcador no lleva al ítem")


@test
async def muchisimos_tags_en_el_panel(t):
    await t.open(simple_doc(*[f"ítem #etiqueta{i:03d}" for i in range(300)]), height=650)
    await t.ev("() => window.treedots.togglePane('tags')")
    await t.wait(300)
    r = await t.ev("""() => { const c = document.querySelector('.Pane-content');
        return [c.querySelectorAll('.TagItem').length, c.scrollHeight > c.clientHeight, getComputedStyle(c).overflowY]; }""")
    check(r[0] == 300 and r[1] and r[2] in ("auto", "scroll"), f"panel de tags: {r}")


@test
async def ayuda_con_ventana_baja(t):
    await t.open(simple_doc("x"), height=480)
    await t.key("Control+Slash")
    await t.wait(150)
    r = await t.ev("""() => { const h = document.querySelector('.HelpPane'); const s = getComputedStyle(h);
        const inner = [h, ...h.querySelectorAll('*')].find(e => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight);
        return [h.getBoundingClientRect().bottom <= innerHeight + 1, !!inner]; }""")
    check(r[0] and r[1], f"la ayuda no entra o no tiene scroll: {r}")


@test
async def configuracion_con_ventana_baja(t):
    await t.open(simple_doc("x"), width=900, height=420)
    await t.key("Control+Comma")
    await t.wait(150)
    # es una página del área principal: se recorre con el scroll de esa área, y la barra de secciones queda a la vista
    r = await t.ev("""() => { const main = document.getElementById('main'); const nav = document.querySelector('.SettingsNav').getBoundingClientRect();
        const before = main.scrollTop; main.scrollTop = 400; const moved = main.scrollTop > before;
        const nav2 = document.querySelector('.SettingsNav').getBoundingClientRect();
        return [nav.top >= 0, moved, nav2.top >= main.getBoundingClientRect().top - 1]; }""")
    check(all(r), f"la configuración no se puede recorrer con la ventana baja: {r}")


@test
async def buscador_con_muchos_resultados(t):
    await t.open(simple_doc(*[f"resultado número {i}" for i in range(400)]), height=600)
    await t.key("Control+Shift+o")
    await t.type("resultado")
    await t.wait(400)
    r = await t.ev("""() => { const m = document.querySelector('.Modal').getBoundingClientRect();
        const list = [...document.querySelectorAll('.Modal *')].find(e => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight);
        return [document.querySelectorAll('.Finder-item').length, m.bottom <= innerHeight + 1, !!list]; }""")
    check(r[0] >= 50 and r[1] and r[2], f"buscador con muchos resultados: {r}")


# ================================================================ VOLUMEN Y TEXTOS EXTREMOS


@test
async def documento_con_5000_items(t):
    nodes = {}
    for i in range(500):
        nodes[f"g{i}"] = node(f"g{i}", "d1", "d1", i + 1, f"grupo {i} con algo de **texto** #tag{i % 7}")
        for j in range(9):
            nodes[f"g{i}_{j}"] = node(f"g{i}_{j}", "d1", f"g{i}", j + 1, f"hijo {j} del grupo {i}")
    t0 = time.time()
    await t.open({"docs": [doc("d1", "Grande")], "nodes": nodes, "images": {}, "settings": {}})
    took = time.time() - t0
    # lo que no entra en pantalla se dibuja en tandas, enseguida
    try:
        await t.p.wait_for_function("() => document.querySelectorAll('.Document-children .Node').length === 5000", timeout=8000)
    except Exception:
        pass
    n = await t.ev("() => document.querySelectorAll('.Document-children .Node').length")
    check(n == 5000, f"se dibujaron {n} ítems")
    check(took < 8, f"tardó {took:.1f} s en abrir")
    t0 = time.time()
    await t.edit("hijo 4 del grupo 250")
    await t.key("End", "Enter")
    await t.type("nuevo")
    took = time.time() - t0
    check(took < 2, f"escribir en un documento grande tardó {took:.1f} s")
    sh = await t.ev("() => { const c = document.querySelector('.DocumentContainer'); return c.scrollHeight > c.clientHeight; }")
    check(sh, "el documento grande no tiene scroll")


@test
async def texto_enorme_en_un_item(t):
    big = ("palabra " * 4000).strip()
    await t.open(simple_doc(big, "siguiente"))
    ox = await t.visible_overflow_x(".DocumentContainer")
    check(ox <= 0, f"texto largo genera scroll horizontal ({ox}px)")
    await t.edit(0, "end")
    await t.type(" fin")
    await t.exit()
    s = await t.store()
    check(s[0]["content"].endswith("fin"), "no se pudo editar el final del texto largo")


@test
async def cadena_larguisima_sin_espacios(t):
    await t.open(simple_doc("https://ejemplo.com/" + "x" * 600, "a" * 800))
    ox = await t.visible_overflow_x(".DocumentContainer")
    check(ox <= 0, f"una palabra/URL larguísima genera scroll horizontal ({ox}px)")


@test
async def unicode_emojis_y_acentos(t):
    await t.open(simple_doc("ñandú 🎉 café — “comillas” 日本語 #añoNuevo"))
    await t.edit(0)
    await t.type(" ✓")
    await t.exit()
    s = await t.store()
    check(s[0]["content"] == "ñandú 🎉 café — “comillas” 日本語 #añoNuevo ✓", f"texto: {s[0]['content']!r}")
    check(await t.ev("() => document.querySelector('.node-tag').dataset.tag") == "#añonuevo", "tag con ñ")


@test
async def documento_vacio(t):
    await t.open({"docs": [doc("d1", "Vacío")], "nodes": {}, "images": {}, "settings": {}})
    n = await t.ev("() => document.querySelectorAll('.Document-children .Node').length")
    check(n == 1, f"un documento vacío debe mostrar un ítem vacío para escribir (hay {n})")
    await t.p.locator(".Document-children .Node-self").first.click()
    await t.type("primero")
    await t.exit()
    s = await t.store()
    check(any(x["content"] == "primero" for x in s), f"no se pudo escribir en un documento vacío: {s}")


@test
async def sin_documentos(t):
    await t.open({"docs": [], "nodes": {}, "images": {}, "settings": {"welcomed": "true"}}, wait_store=False)
    await t.wait(300)
    check(await t.ev("() => !document.querySelector('.EmptyState').classList.contains('u-hidden')"), "no muestra el aviso de 'sin documentos'")
    await t.p.get_by_text("Nuevo documento").last.click()
    await t.wait(300)
    check(await t.ev("() => !!(window.treedots.outline.store)"), "el botón no creó un documento")


# ================================================================ ARCHIVOS


async def insert_files(t, files, choice):
    await t.edit(0)
    async with t.p.expect_file_chooser() as fc:
        await t.ev("() => window.treedots.outline.pickFiles()")
    await (await fc.value).set_files([str(MEDIA / f) for f in files])
    await t.wait(300)
    if choice:
        await t.p.get_by_text(choice).click()
    await t.wait(300)
    await t.exit()
    await t.wait(300)


@test
async def archivos_en_la_app(t):
    await t.open(simple_doc("archivos:"))
    await insert_files(t, ["tono.wav", "clip.mp4", "manual.pdf", "datos.zip"], "en la app")
    kinds = await t.ev("() => [...document.querySelectorAll('.node-image,.node-embed,.node-file')].map(e => e.className.split(' ').pop() + ':' + e.dataset.name)")
    check(kinds == ["node-audio:tono.wav", "node-video:clip.mp4", "node-pdf:manual.pdf", "node-file:datos.zip"], f"tipos: {kinds}")
    await t.p.wait_for_function("document.querySelector('.node-embed video').readyState >= 1", timeout=5000)


@test
async def archivos_como_adjunto_y_cambiar(t):
    await t.open(simple_doc("archivos:"))
    await insert_files(t, ["tono.wav"], "Adjuntar")
    check(await t.ev("() => !!document.querySelector('.node-file')"), "no quedó como adjunto")
    await t.p.locator(".node-file").click()
    await t.p.get_by_text("Mostrar en la app").click()
    await t.wait(200)
    check(await t.ev("() => !!document.querySelector('.node-audio audio')"), "no cambió a reproductor")
    await t.p.locator(".node-embed-caption").click()
    await t.p.get_by_text("Quitar del ítem").click()
    await t.wait(200)
    s = await t.store()
    check("tdimg" not in s[0]["content"], f"no se quitó: {s[0]['content']!r}")


@test
async def imagen_pegada(t):
    await t.open(simple_doc("foto:"))
    await t.edit(0)
    await t.ev("""async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 40, 30);
        const blob = await new Promise(r => c.toBlob(r, 'image/png'));
        const dt = new DataTransfer(); dt.items.add(new File([blob], 'captura.png', { type: 'image/png' }));
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    await t.wait(400)
    await t.exit()
    check(await t.ev("() => { const i = document.querySelector('.node-image'); return i && i.naturalWidth; }") == 40, "la imagen pegada no se ve")


@test
async def video_desde_enlace_de_youtube(t):
    await t.open(simple_doc("![YouTube](https://www.youtube.com/watch?v=dQw4w9WgXcQ) y ![x](https://e.com/a.mp3)"))
    src = await t.ev("() => [...document.querySelectorAll('.node-embed iframe, .node-embed audio')].map(e => e.getAttribute('src'))")
    check(src == ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "https://e.com/a.mp3"], f"embeds: {src}")


# ================================================================ INTERFAZ


@test
async def tema_oscuro_persiste(t):
    await t.open(simple_doc("x"))
    await t.ev("() => window.treedots.toggleTheme()")
    await t.wait(300)
    await t.p.reload()
    await t.p.wait_for_function("window.treedots && window.treedots.outline.store")
    check(await t.ev("() => document.body.classList.contains('theme-dark')"), "el tema oscuro no persiste")
    bg = await t.ev("() => getComputedStyle(document.body).backgroundColor")
    check(bg != "rgb(255, 255, 255)", f"fondo: {bg}")


@test
async def zoom_de_la_interfaz(t):
    await t.open(simple_doc("x"))
    await t.key("Control+Equal")
    check(await t.ev("() => document.documentElement.style.zoom") == "1.1", "Ctrl+= no acercó")
    await t.key("Control+Minus", "Control+Minus")
    check(await t.ev("() => document.documentElement.style.zoom") == "0.9", "Ctrl+- no alejó")
    await t.key("Control+0")
    check(await t.ev("() => document.documentElement.style.zoom") in ("1", ""), "Ctrl+0 no volvió al 100%")


@test
async def ayuda_y_configuracion(t):
    await t.open(simple_doc("x"))
    await t.key("Control+Slash")
    await t.wait(150)
    check(await t.ev("() => !document.querySelector('.HelpPane').classList.contains('u-hidden')"), "Ctrl+/ no abrió la ayuda")
    await t.key("Control+Comma")
    await t.wait(150)
    check(await t.ev("() => !!document.querySelector('.SettingsPage')"), "Ctrl+, no abrió la configuración")


@test
async def documento_corto_sin_scroll(t):
    await t.open(simple_doc("a", "b"))
    r = await t.ev("() => { const c = document.querySelector('.DocumentContainer'); return [c.scrollHeight, c.clientHeight]; }")
    check(r[0] <= r[1], f"hay scroll sin necesidad: {r}")


@test
async def ventana_angosta(t):
    await t.open(tree_doc(), width=660, height=500)
    pw = await t.ev("() => document.documentElement.scrollWidth <= innerWidth + 1")
    check(pw, "la ventana angosta se desborda a lo ancho")
    ox = await t.visible_overflow_x(".DocumentContainer")
    check(ox <= 0, f"el documento tiene scroll horizontal en ventana angosta ({ox}px)")


@test
async def exportar_markdown_y_opml(t):
    await t.open(tree_doc())
    md = await t.ev("() => window.treedots && import('./js/api.js').then(m => m.api.exportDoc('d1', 'd1', 'Árbol', 'markdown'))")
    check("padre" in md and "nieto" in md, f"markdown: {md[:200]}")
    opml = await t.ev("() => import('./js/api.js').then(m => m.api.exportDoc('d1', 'd1', 'Árbol', 'opml'))")
    check('text="nieto"' in opml, f"opml: {opml[:200]}")


# ---------------------------------------------------------------- ejecución


def make_media():
    """Archivos de prueba chicos (se generan una vez)."""
    MEDIA.mkdir(exist_ok=True)
    import struct, math, wave, zipfile
    if not (MEDIA / "tono.wav").exists():
        w = wave.open(str(MEDIA / "tono.wav"), "w")
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
        w.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / 8000))) for i in range(8000)))
        w.close()
    if not (MEDIA / "datos.zip").exists():
        with zipfile.ZipFile(MEDIA / "datos.zip", "w") as z:
            z.writestr("hola.txt", "hola")
    if not (MEDIA / "manual.pdf").exists():
        pdf = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF"
        (MEDIA / "manual.pdf").write_bytes(pdf)
    check(MEDIA.joinpath("clip.mp4").exists(), "falta tests/e2e/media/clip.mp4")


async def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    headed = "--headed" in sys.argv
    make_media()
    httpd, url = serve()
    if OUT.exists():
        shutil.rmtree(OUT)
    selected = [f for f in TESTS if not args or any(a.lower() in f.__name__ for a in args)]
    results = []
    async with async_playwright() as pw:
        browser = None
        for opts in ({"channel": "chrome"}, {"channel": "msedge"}, {"executable_path": "/usr/bin/google-chrome"}, {}):
            try:
                browser = await pw.chromium.launch(headless=not headed, args=["--autoplay-policy=no-user-gesture-required"], **opts)
                break
            except Exception:
                continue
        if not browser:
            print("No encontré Chrome/Edge ni Chromium de Playwright")
            return 2
        for fn in selected:
            ctx = await browser.new_context()
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
            t = T(page, url)
            start = time.time()
            try:
                await asyncio.wait_for(fn(t), timeout=60)
                errors = [e for e in errors if "de prueba" not in e]  # errores provocados a propósito
                check(not errors, "errores de JavaScript: " + " | ".join(errors[:3]))
                results.append((fn.__name__, True, "", time.time() - start))
                print(f"  OK    {fn.__name__}  ({time.time() - start:.1f}s)")
            except Exception as e:
                msg = str(e) if isinstance(e, Fail) else traceback.format_exception_only(type(e), e)[-1].strip() + ("\n" + "".join(traceback.format_tb(e.__traceback__)[-2:]) if os.environ.get("TD_TB") else "")
                if errors:
                    msg += "  [JS: " + " | ".join(errors[:2]) + "]"
                results.append((fn.__name__, False, msg, time.time() - start))
                print(f"  FALLA {fn.__name__}: {msg[:300]}")
                OUT.mkdir(exist_ok=True)
                try:
                    await page.screenshot(path=str(OUT / f"{fn.__name__}.png"))
                except Exception:
                    pass
            await ctx.close()
        await browser.close()
    httpd.shutdown()
    ok = sum(1 for r in results if r[1])
    print(f"\n{ok}/{len(results)} pruebas OK")
    (Path(__file__).resolve().parent / "resultado.json").write_text(
        json.dumps([{"prueba": n, "ok": o, "detalle": m, "segundos": round(s, 2)} for n, o, m, s in results], ensure_ascii=False, indent=1),
        encoding="utf-8")
    return 0 if ok == len(results) else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
