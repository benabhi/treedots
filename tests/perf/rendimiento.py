"""
Prueba de rendimiento de treedots con documentos grandes.

Genera un documento de N ítems (por defecto 10.000, en 3 niveles, con formato, tags,
fechas, notas y cabeceras) y mide en el navegador las operaciones más comunes.

Uso:
    python tests/perf/rendimiento.py            # 10.000 ítems
    python tests/perf/rendimiento.py 20000      # otro tamaño
"""

import asyncio
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "e2e"))
import run  # noqa: E402  (servidor, utilidades y backend simulado de las pruebas e2e)
from playwright.async_api import async_playwright  # noqa: E402

N = int(next((a for a in sys.argv[1:] if a.isdigit()), 10000))

# límites en milisegundos: por encima de esto la operación se nota lenta
LIMITS = {
    "abrir documento": 4000,
    "tecla (promedio)": 50,
    "Enter (ítem nuevo)": 120,
    "Tab (indentar)": 120,
    "zoom a un ítem": 300,
    "salir del zoom": 4000,
    "colapsar todo": 1500,
    "expandir todo": 4000,
    "buscar en el documento": 1500,
    "abrir panel del índice": 3000,
    "guardar cambios": 1000,
}


def make_doc(n):
    nodes = {}
    per_group = 20
    groups = max(1, n // (1 + per_group))
    count = 0
    for g in range(groups):
        gid = f"g{g}"
        head = f"## Sección {g}" if g % 25 == 0 else f"Grupo {g} con **negrita**, #tag{g % 9} y !(2026-12-{g % 28 + 1:02d})"
        nodes[gid] = run.node(gid, "d1", "d1", g + 1, head, note="nota del grupo" if g % 10 == 0 else "")
        count += 1
        for i in range(per_group):
            if count >= n:
                break
            iid = f"{gid}_{i}"
            nodes[iid] = run.node(iid, "d1", gid, i + 1, f"ítem {i} del grupo {g} con `código` y ==resaltado== @persona", checkbox=(i % 5 == 0), checked=(i % 10 == 0))
            count += 1
            if i % 4 == 0 and count < n:
                kid = f"{iid}_k"
                nodes[kid] = run.node(kid, "d1", iid, 1, f"detalle del ítem {i}")
                count += 1
        if count >= n:
            break
    return {"docs": [run.doc("d1", "Grande")], "nodes": nodes, "images": {}, "settings": {"welcomed": "true"}}


async def main():
    httpd, url = run.serve()
    data = make_doc(N)
    results = []
    async with async_playwright() as pw:
        browser = None
        for opts in ({"channel": "chrome"}, {"channel": "msedge"}, {}):
            try:
                browser = await pw.chromium.launch(**opts)
                break
            except Exception:
                continue
        page = await browser.new_page(viewport={"width": 1400, "height": 900})
        t = run.T(page, url)
        await page.goto(url)
        await page.evaluate("localStorage.clear()")
        await page.evaluate("d => localStorage.setItem('treedots-mock', JSON.stringify(d))", data)
        t0 = time.time()
        await page.reload()
        await page.wait_for_function("window.treedots && window.treedots.outline && window.treedots.outline.store && document.querySelectorAll('.Node').length > 100", timeout=60000)
        results.append(("abrir documento", (time.time() - t0) * 1000))
        n = await t.ev("() => Object.keys(window.treedots.store.nodes || {}).length || document.querySelectorAll('.Node').length")

        async def measure(name, js):
            ms = await t.ev("async () => { const t0 = performance.now(); await (" + js + ")(); "
                            "await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - t0; }")
            results.append((name, ms))

        await t.edit("ítem 7 del grupo 300")
        t0 = time.time()
        for ch in "rendimiento":
            await page.keyboard.press(ch)
        per_key = await t.ev("""async () => { const o = window.treedots.outline, el = o.editing.el; const times = [];
            for (const ch of 'abcdefghij') { const t0 = performance.now();
              document.execCommand('insertText', false, ch);
              await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); times.push(performance.now() - t0); }
            return times.reduce((a, b) => a + b, 0) / times.length; }""")
        results.append(("tecla (promedio)", per_key))
        await measure("Enter (ítem nuevo)", "async () => { const o = window.treedots.outline; document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }")
        await measure("Tab (indentar)", "async () => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); }")
        await t.exit()
        await measure("zoom a un ítem", "async () => window.treedots.outline.zoom('g150')")
        await measure("salir del zoom", "async () => window.treedots.outline.zoom(null)")
        await measure("colapsar todo", "async () => window.treedots.outline.setCollapsedDeep(window.treedots.outline.rootId, true)")
        await measure("expandir todo", "async () => window.treedots.outline.setCollapsedDeep(window.treedots.outline.rootId, false)")
        await page.keyboard.press("Control+f")
        await t.wait(100)
        t0 = time.time()
        await page.keyboard.type("grupo 4321", delay=0)
        await page.wait_for_timeout(50)
        await t.ev("() => new Promise(r => setTimeout(r, 0))")
        results.append(("buscar en el documento", (time.time() - t0) * 1000))
        await page.keyboard.press("Escape")
        await measure("abrir panel del índice", "async () => { window.treedots.togglePane('index'); }")
        await measure("guardar cambios", "async () => window.treedots.store.flush()")
        await browser.close()
    httpd.shutdown()

    print(f"\nDocumento de {n:,} ítems".replace(",", "."))
    print(f"{'Operación':28} {'Tiempo':>10}   Límite")
    bad = 0
    for name, ms in results:
        lim = LIMITS.get(name)
        ok = lim is None or ms <= lim
        bad += not ok
        print(f"{name:28} {ms:8.0f} ms   {lim or '-':>5} {'OK' if ok else 'LENTO'}")
    print()
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    asyncio.run(main())
