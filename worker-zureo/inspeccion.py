# -*- coding: utf-8 -*-
"""Corrida de inspección: lista los candidatos al icono de descarga del diario."""
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

from captura import abrir_diario_ventas, consultar_periodo, leer_credenciales, login

directorio = Path("/trabajo/lote-1")
rut, usuario, password = leer_credenciales(directorio)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context(viewport={"width": 1440, "height": 1000})
    page = context.new_page()
    login(page, rut, usuario, password)
    abrir_diario_ventas(page)
    consultar_periodo(page, "2026-11-30", "2026-11-30")
    page.wait_for_timeout(1200)

    def describir(locator, etiqueta):
        print(f"\n=== {etiqueta} ({locator.count()}) ===")
        for i in range(min(locator.count(), 25)):
            el = locator.nth(i)
            try:
                if not el.is_visible():
                    continue
                info = el.evaluate(
                    """(el) => ({
                        tag: el.tagName,
                        cls: el.className && el.className.toString ? el.className.toString() : '',
                        aria: el.getAttribute('aria-label') || '',
                        title: el.getAttribute('title') || '',
                        id: el.id || '',
                        texto: (el.innerText || '').trim().slice(0, 40)
                    })"""
                )
                print(json.dumps(info, ensure_ascii=False))
            except Exception as e:
                print("  (error)", e)

    describir(page.locator('[class*="export" i]'), "class contiene export")
    describir(page.locator('[class*="download" i], [class*="descarga" i]'), "class contiene download/descarga")
    describir(page.locator('[aria-label*="xport" i], [title*="xport" i], [aria-label*="escarg" i], [title*="escarg" i]'), "aria/title export/descarga")
    describir(page.locator('.dx-toolbar-item, .dx-toolbar button, .dx-button'), "toolbar/dx-button")

    # Volcado del HTML de la barra de herramientas para inspección manual.
    try:
        html = page.locator(".dx-toolbar").first.evaluate("(el) => el.outerHTML")
        Path("/trabajo/lote-1/toolbar.html").write_text(html, encoding="utf-8")
        print("\nHTML del toolbar guardado en /trabajo/lote-1/toolbar.html")
    except Exception as e:
        print("No se pudo volcar el toolbar:", e)

    context.close()
    browser.close()
