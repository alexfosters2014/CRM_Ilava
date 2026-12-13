# -*- coding: utf-8 -*-
"""
Worker Zureo — captura de emisión (Fase 2).

Adaptación headless del script probado `zureo_descargar_facturas_v18_visual.py`:
sin Tkinter, manejado por línea de comandos y por archivos de trabajo.

Modo `capturar-lote` (el que usa el CRM):
  1. Fase DIARIO: login → Diario de ventas → fechas → Consultar → clic en el
     icono de descarga → guarda `diario.xlsx` vía expect_download.
  2. ESPERA el archivo `numeros.json` que escribe el backend DESPUÉS de
     matchear (la sesión del navegador queda ABIERTA en el medio).
  3. Fase PDFS: con los números recibidos, en la MISMA sesión, busca cada
     comprobante, pulsa Reimprimir, genera el PDF fiscal (page.pdf + pypdf)
     y lo guarda como `{cliente} - {tipo} - {serie-numero}.pdf`.
  4. Escribe `resultado.json` con el resumen por factura.

Credenciales: variables de entorno ZUREO_URL, ZUREO_RUT, ZUREO_USUARIO y
ZUREO_PASSWORD (nunca en claro en disco). Si ZUREO_PASSWORD no está definida
y existe `credenciales.json`, se lee de ahí (archivo con permisos 0600).

Uso:
  python captura.py capturar-lote --directorio <dir> [--tiempo-espera 300]

Salida (en el directorio de trabajo):
  - diario.xlsx            planilla descargada de Zureo
  - numeros.json           LO ESCRIBE EL BACKEND: {"numeros": ["41136", ...]}
  - resultado.json         resumen final: {"facturas": [{numero, estado, archivo, detalle}]}
  - fase1.json             marca de que el diario quedó descargado (o error)
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeoutError
from pypdf import PdfReader

try:
    from openpyxl import load_workbook
except ImportError:  # pragma: no cover
    load_workbook = None

URL_LOGIN = os.environ.get("ZUREO_URL", "https://go.zureo.com")
URL_LOGIN = URL_LOGIN.rstrip("/") + "/#/login"
HEADLESS = True
TIMEOUT = 20000

# Ruta del log del lote (la fija capturar_lote al arrancar). Si es None, solo
# se escribe en stdout.
_LOG_PATH: Path | None = None


def _escribir_progreso(directorio: Path, numero: str, estado: str, detalle: str = "", archivo: str = "") -> None:
    """Estado por comprobante para la tabla de la cola (progreso.json)."""
    ruta = directorio / "progreso.json"
    try:
        datos = json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else {}
    except (OSError, ValueError):
        datos = {}
    datos[str(numero)] = {"estado": estado, "detalle": detalle, "archivo": archivo}
    try:
        ruta.write_text(json.dumps(datos, ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass


def log(mensaje: str) -> None:
    """Escribe en stdout y, si hay lote, en su log.txt (para la consola del CRM)."""
    print(mensaje, flush=True)
    if _LOG_PATH is not None:
        try:
            with _LOG_PATH.open("a", encoding="utf-8") as archivo:
                archivo.write(f"{datetime.now():%H:%M:%S} {mensaje}\n")
        except OSError:
            pass


# ---------------------------------------------------------------- utilidades

@dataclass
class Resultado:
    numero: str
    estado: str
    detalle: str = ""
    archivo: str = ""


def validar_fecha(s: str) -> str:
    """dd/mm/yyyy → yyyy-mm-dd (lo que esperan los input type=date)."""
    return datetime.strptime(s.strip(), "%d/%m/%Y").strftime("%Y-%m-%d")


def primer_visible(locator):
    for i in range(locator.count()):
        c = locator.nth(i)
        try:
            if c.is_visible():
                return c
        except Exception:
            pass
    return None


def por_texto(page, texto: str):
    for loc in (
        page.get_by_role("button", name=texto, exact=True),
        page.get_by_role("link", name=texto, exact=True),
        page.get_by_text(texto, exact=True),
    ):
        c = primer_visible(loc)
        if c:
            return c
    return None


def limpiar_nombre_archivo(valor: str) -> str:
    valor = (valor or "").strip()
    valor = re.sub(r'[<>:"/\\|?*]', " ", valor)
    valor = re.sub(r"\s+", " ", valor).strip(" .")
    return valor or "SIN NOMBRE"


# -------------------------------------------------------------------- login

def login(page, rut: str, usuario: str, password: str) -> None:
    page.goto(URL_LOGIN, wait_until="domcontentloaded", timeout=TIMEOUT)
    page.wait_for_timeout(1000)

    inputs = page.locator("input:visible")
    if inputs.count() < 3:
        raise RuntimeError("No encuentro los 3 campos de login.")

    inputs.nth(0).fill(rut)
    inputs.nth(1).fill(usuario)
    inputs.nth(2).fill(password)

    btn = (
        primer_visible(page.get_by_role("button", name=re.compile("login", re.I)))
        or primer_visible(page.locator("button[type=submit]"))
        or primer_visible(page.locator("input[type=submit]"))
    )
    if not btn:
        raise RuntimeError("No encuentro el botón Login.")

    log("  ✓ Botón Login encontrado")
    btn.click()
    log("  → Login enviado; esperando respuesta de Zureo...")

    limite = time.time() + 10
    login_confirmado = False

    while time.time() < limite:
        page.wait_for_timeout(750)
        if (
            por_texto(page, "Facturación") is not None
            or por_texto(page, "Facturador") is not None
            or por_texto(page, "Favoritos") is not None
        ):
            login_confirmado = True
            break

        try:
            texto_body = page.locator("body").inner_text(timeout=2000)
        except Exception:
            texto_body = ""

        if (
            "Su sesión se encuentra activa en otro dispositivo/navegador." in texto_body
            or "Si continúa se cerrará automáticamente dicha sesión" in texto_body
        ):
            continuar = por_texto(page, "Continuar")
            if continuar is not None:
                log("  → Sesión activa en otro dispositivo detectada")
                continuar.click()
                page.wait_for_timeout(800)
                continue

        aceptar = por_texto(page, "Aceptar")
        if aceptar is not None and "Nueva versión" in texto_body:
            aceptar.click()
            continue

        try:
            body = page.locator("body").inner_text(timeout=2000)
        except Exception:
            body = ""

        if "Acceso denegado" in body or "Acceso no habilitado" in body:
            break

    if not login_confirmado:
        raise RuntimeError("No pude confirmar el inicio de sesión. URL actual: " + page.url)

    log("  ✓ Sesión confirmada")


# --------------------------------------------------------------------- tour

def cerrar_tour_si_existe(page) -> bool:
    try:
        backdrop = page.locator(".tour-backdrop")
        if backdrop.count() == 0:
            return False

        visible = False
        for i in range(backdrop.count()):
            try:
                if backdrop.nth(i).is_visible():
                    visible = True
                    break
            except Exception:
                pass
        if not visible:
            return False

        for texto in ("Cerrar", "Salir", "Finalizar", "Terminar", "Omitir", "Saltar", "Entendido"):
            for loc in (
                page.get_by_role("button", name=re.compile(rf"^{re.escape(texto)}$", re.I)),
                page.get_by_text(re.compile(rf"^{re.escape(texto)}$", re.I)),
            ):
                c = primer_visible(loc)
                if c is not None:
                    try:
                        c.click(timeout=2500)
                        page.wait_for_timeout(300)
                        return True
                    except Exception:
                        pass

        try:
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            if not any(backdrop.nth(i).is_visible() for i in range(backdrop.count())):
                return True
        except Exception:
            pass

        page.evaluate("""
            () => {
                const selectors = ['.tour-backdrop', '.tour-step-background', '.tour-tour',
                    '.tour-overlay', '[class*="tour-backdrop"]', '[class*="tour-overlay"]'];
                for (const sel of selectors) {
                    document.querySelectorAll(sel).forEach(el => {
                        el.style.setProperty('pointer-events', 'none', 'important');
                        el.style.setProperty('display', 'none', 'important');
                        el.style.setProperty('visibility', 'hidden', 'important');
                    });
                }
            }
        """)
        page.wait_for_timeout(200)
        return True
    except Exception as e:
        log(f"  ! No se pudo cerrar el tour automáticamente: {e}")
        return False


# ------------------------------------------------------- diario de ventas

def abrir_diario_ventas(page) -> None:
    cerrar_tour_si_existe(page)
    fact = por_texto(page, "Facturación")
    if not fact:
        raise RuntimeError("No encuentro Facturación.")
    try:
        fact.click(timeout=5000)
    except Exception:
        cerrar_tour_si_existe(page)
        fact.click(timeout=5000, force=True)
    page.wait_for_timeout(700)
    cerrar_tour_si_existe(page)

    diario = por_texto(page, "Diario de ventas") or por_texto(page, "Diario de Ventas")
    if not diario:
        raise RuntimeError("No encuentro Diario de ventas.")
    try:
        diario.click(timeout=5000)
    except Exception:
        cerrar_tour_si_existe(page)
        diario.click(timeout=5000, force=True)
    page.wait_for_timeout(1500)

    url_actual = (page.url or "").lower()
    if "diarioventas" in url_actual or "diarios/ventas" in url_actual:
        log("  ✓ Diario de ventas abierto")
    elif por_texto(page, "Consultar") is not None:
        log("  ✓ Diario de ventas abierto")
    else:
        raise RuntimeError(f"No pude confirmar la pantalla del Diario. URL: {page.url}")


def consultar_periodo(page, desde: str, hasta: str) -> None:
    for etiqueta, nombre, valor in (("Desde", "desde", desde), ("Hasta", "hasta", hasta)):
        loc = page.locator(f'input[type="date"][name="{nombre}"]:visible')
        c = primer_visible(loc)
        if not c:
            raise RuntimeError(f"No encuentro el campo {etiqueta} (input[type=date][name={nombre}]).")
        c.fill(valor)
        log(f"  → Fecha {etiqueta}: {valor}")

    btn = por_texto(page, "Consultar")
    if not btn:
        raise RuntimeError("No encuentro Consultar.")
    cerrar_tour_si_existe(page)
    try:
        btn.click(timeout=5000)
    except Exception:
        cerrar_tour_si_existe(page)
        btn = page.locator("button#consultar:visible")
        if btn.count() == 0:
            raise RuntimeError("No encuentro button#consultar para reintentar.")
        btn.first.click(timeout=5000, force=True)

    log("  → Consultando Diario de ventas...")
    try:
        page.locator("div.dx-datagrid:visible").first.wait_for(state="visible", timeout=TIMEOUT)
        log("  ✓ Grilla de Diario de ventas visible")
    except Exception as e:
        raise RuntimeError("Se hizo click en Consultar pero no apareció la grilla .dx-datagrid.") from e
    page.wait_for_timeout(700)


def descargar_diario(page, destino: Path) -> Path:
    """
    Clic en el icono de descarga de la planilla y captura del .xlsx.

    Zureo usa un elemento custom `<export-button>` (Angular) que contiene un
    botón con tooltip "Exportar a Excel"; la exportación dispara una descarga
    del navegador (expect_download). Se dejan fallbacks por si cambia el DOM.
    """
    candidatos = [
        page.locator('export-button button:visible'),
        page.locator('button[uib-tooltip="Exportar a Excel"]:visible'),
        page.locator('button[ng-click="$ctrl.export()"]:visible'),
        page.locator('[aria-label*="Descargar" i]:visible'),
        page.locator('[title*="Descargar" i]:visible'),
        page.locator('[aria-label*="Exportar" i]:visible'),
        page.locator('[title*="Exportar" i]:visible'),
        page.locator('.dx-icon-export:visible'),
        page.locator('span[class*="download" i]:visible'),
    ]

    icono = None
    for loc in candidatos:
        c = primer_visible(loc)
        if c is not None:
            icono = c
            break

    if icono is None:
        # Último recurso: el texto "Excel" junto a la grilla.
        icono = por_texto(page, "Excel")

    if icono is None:
        raise RuntimeError(
            "No encontré el icono de descarga de la planilla. "
            "Revisá los selectores de descargar_diario() con una corrida de inspección."
        )

    log("  → Clic en el icono de descarga (expect_download)...")
    with page.expect_download(timeout=30000) as info_descarga:
        icono.click()
    descarga = info_descarga.value

    nombre = descarga.suggested_filename or f"diario-{datetime.now():%Y%m%d-%H%M%S}.xlsx"
    if not nombre.lower().endswith(".xlsx"):
        nombre += ".xlsx"
    ruta = destino / nombre
    descarga.save_as(str(ruta))
    log(f"  ✓ Planilla descargada: {ruta.name}")
    return ruta


# ------------------------------------------------------- búsqueda y PDFs

def localizar_filtro_grilla(page):
    loc = page.locator('input[placeholder="Filtrar..."]:visible')
    c = primer_visible(loc)
    if not c:
        raise RuntimeError("No encuentro el filtro de la grilla (input[placeholder='Filtrar...']).")
    return c


def buscar_factura(page, numero: str):
    filtro = localizar_filtro_grilla(page)
    filtro.fill("")
    filtro.fill(numero)
    page.wait_for_timeout(1200)

    celdas = page.locator('td[role="gridcell"][aria-label^="Columna Comprobante, Valor"]:visible')
    patron = re.compile(rf"(?<!\d){re.escape(numero)}(?!\d)")

    for i in range(celdas.count()):
        celda = celdas.nth(i)
        try:
            aria = celda.get_attribute("aria-label") or ""
            texto = celda.inner_text().strip()
            if patron.search(aria) or patron.search(texto):
                link = primer_visible(celda.locator("a.z-link"))
                if link:
                    return link
        except Exception:
            continue
    return None


def interceptar_print(context) -> None:
    context.add_init_script("""
        (() => {
            try {
                window.__pw_print_called = false;
                window.print = () => { window.__pw_print_called = true; };
            } catch (_) {}
        })();
    """)


def reforzar_print(page) -> None:
    try:
        page.evaluate("""
            () => {
                window.__pw_print_called = false;
                window.print = () => { window.__pw_print_called = true; };
            }
        """)
    except Exception:
        pass


def print_fue_llamado(page) -> bool:
    try:
        return bool(page.evaluate("() => !!window.__pw_print_called"))
    except Exception:
        return False


def texto_body_objeto(obj) -> str:
    try:
        return obj.locator("body").inner_text(timeout=2000)
    except Exception:
        return ""


def parece_comprobante_fiscal(texto: str, numero: str) -> bool:
    if not texto:
        return False
    numero_ok = numero in texto
    marcadores = [
        "Código de Seguridad",
        "Nro CAE",
        "Fecha de vencimiento CAE",
        "RUT COMPRADOR",
        "e-Factura",
        "Puede verificar el comprobante",
    ]
    encontrados = sum(1 for m in marcadores if m.lower() in texto.lower())
    return numero_ok and encontrados >= 2


def obtener_html_frame(frame) -> str:
    try:
        return frame.locator("html").evaluate("(el) => el.outerHTML")
    except Exception:
        return ""


def crear_pagina_desde_frame(context, frame):
    html = obtener_html_frame(frame)
    if not html:
        return None
    url_base = frame.url or "https://go.zureo.com/"
    if "<head" in html.lower():
        idx = html.lower().find(">")
        if idx >= 0:
            html = html[: idx + 1] + f'<base href="{url_base}">' + html[idx + 1 :]
    else:
        html = f'<base href="{url_base}">' + html
    pagina = context.new_page()
    pagina.set_content(html, wait_until="domcontentloaded")
    pagina.wait_for_timeout(700)
    return pagina


def validar_pdf_fiscal(ruta: Path, numero: str) -> tuple[bool, str]:
    try:
        reader = PdfReader(str(ruta))
        texto = "\n".join((p.extract_text() or "") for p in reader.pages)

        if "Visualizador de comprobantes" in texto and "Código de Seguridad" not in texto:
            return False, "El PDF contiene el Visualizador de comprobantes, no la factura fiscal."
        if numero not in texto:
            return False, f"El PDF no contiene el número de factura {numero}."

        marcadores = [
            "Código de Seguridad",
            "Nro CAE",
            "RUT COMPRADOR",
            "e-Factura",
            "Puede verificar el comprobante",
        ]
        cantidad = sum(1 for m in marcadores if m.lower() in texto.lower())
        if cantidad < 2:
            return False, "El PDF no contiene suficientes datos fiscales (CAE/QR/e-Factura/etc.)."
        return True, "PDF fiscal validado."
    except Exception as e:
        return False, f"No se pudo validar el PDF generado: {e}"


def obtener_datos_nombre_pdf(ruta_pdf: Path, numero: str) -> tuple[str, str, str]:
    cliente, tipo, serie_numero = "CLIENTE", "Factura", f"A-{numero}"
    try:
        reader = PdfReader(str(ruta_pdf))
        texto = "\n".join((p.extract_text() or "") for p in reader.pages)

        m_cliente = re.search(r"Cliente:\s*([^\r\n]+)", texto, flags=re.IGNORECASE)
        if m_cliente:
            cliente = m_cliente.group(1).strip()

        tipos_conocidos = [
            "e-Factura", "e-Ticket", "e-Nota de Crédito", "e-Nota de Credito",
            "e-Nota de Débito", "e-Nota de Debito", "Factura Crédito",
            "Factura Credito", "Factura Contado",
        ]
        texto_lower = texto.lower()
        for candidato in tipos_conocidos:
            if candidato.lower() in texto_lower:
                tipo = candidato
                break

        coincidencias = re.findall(r"\b([A-Z]{1,4}-\d{1,12})\b", texto)
        if coincidencias:
            serie_numero = next((x for x in coincidencias if x.endswith(f"-{numero}")), coincidencias[0])
    except Exception:
        pass
    return (
        limpiar_nombre_archivo(cliente),
        limpiar_nombre_archivo(tipo),
        limpiar_nombre_archivo(serie_numero),
    )


def renombrar_pdf_con_datos(ruta_pdf: Path, numero: str) -> Path:
    cliente, tipo, serie_numero = obtener_datos_nombre_pdf(ruta_pdf, numero)
    nombre = f"{cliente} - {tipo} - {serie_numero}.pdf"
    destino_final = ruta_pdf.parent / nombre
    if destino_final.exists():
        ts = datetime.now().strftime("%Y%m%d-%H%M%S")
        destino_final = ruta_pdf.parent / f"{cliente} - {tipo} - {serie_numero} - {ts}.pdf"
    ruta_pdf.replace(destino_final)
    return destino_final


def descargar_pdf(context, page, numero: str, destino: Path) -> Path:
    reforzar_print(page)
    paginas_antes = list(context.pages)
    frames_antes = list(page.frames)

    reimprimir = por_texto(page, "Reimprimir")
    if not reimprimir:
        raise RuntimeError("No encuentro Reimprimir.")
    reimprimir.click()

    limite = time.time() + 7
    while time.time() < limite:
        if print_fue_llamado(page):
            break
        if len(context.pages) > len(paginas_antes):
            break
        if len(page.frames) > len(frames_antes):
            break
        page.wait_for_timeout(200)
    page.wait_for_timeout(900)

    candidato_page = None
    candidato_frame = None

    nuevas_paginas = [p for p in context.pages if p not in paginas_antes]
    for p in nuevas_paginas:
        try:
            p.wait_for_load_state("domcontentloaded", timeout=3000)
        except Exception:
            pass
        if parece_comprobante_fiscal(texto_body_objeto(p), numero):
            candidato_page = p
            break

    if candidato_page is None:
        for frame in page.frames:
            if frame == page.main_frame:
                continue
            if parece_comprobante_fiscal(texto_body_objeto(frame), numero):
                candidato_frame = frame
                break

    if candidato_page is None and candidato_frame is None:
        try:
            page.emulate_media(media="print")
            page.wait_for_timeout(500)
        except Exception:
            pass
        if parece_comprobante_fiscal(texto_body_objeto(page), numero):
            candidato_page = page

    ts_tmp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    archivo = destino / f"__zureo_tmp_{numero}_{ts_tmp}.pdf"
    pagina_temporal = None

    try:
        if candidato_frame is not None:
            pagina_temporal = crear_pagina_desde_frame(context, candidato_frame)
            if pagina_temporal is None:
                raise RuntimeError("No se pudo clonar el iframe de impresión.")
            origen_pdf = pagina_temporal
        elif candidato_page is not None:
            origen_pdf = candidato_page
        else:
            raise RuntimeError("Zureo ejecutó Reimprimir, pero no pude localizar la vista fiscal del comprobante.")

        try:
            origen_pdf.emulate_media(media="print")
        except Exception:
            pass
        origen_pdf.wait_for_timeout(500)

        origen_pdf.pdf(
            path=str(archivo),
            format="A4",
            print_background=True,
            prefer_css_page_size=True,
            margin={"top": "8mm", "right": "8mm", "bottom": "8mm", "left": "8mm"},
        )

        valido, detalle = validar_pdf_fiscal(archivo, numero)
        if not valido:
            try:
                archivo.unlink(missing_ok=True)
            except Exception:
                pass
            raise RuntimeError("Se generó un PDF pero fue rechazado por validación: " + detalle)

        return renombrar_pdf_con_datos(archivo, numero)
    finally:
        try:
            page.emulate_media(media="screen")
        except Exception:
            pass
        if pagina_temporal is not None:
            try:
                pagina_temporal.close()
            except Exception:
                pass
        for p in nuevas_paginas:
            if p is not page:
                try:
                    p.close()
                except Exception:
                    pass


def cerrar_modal_comprobante(page) -> None:
    modal = page.locator(
        'div[role="dialog"].vCompCustomModal:visible, '
        'div[role="dialog"].z-modal:visible'
    )
    try:
        if modal.count() == 0:
            return
    except Exception:
        return

    for _ in range(2):
        try:
            page.keyboard.press("Escape")
            page.wait_for_timeout(350)
            if modal.count() == 0:
                return
        except Exception:
            pass

    try:
        modal_actual = modal.first
        for loc in (
            modal_actual.locator("button.close:visible"),
            modal_actual.locator('[aria-label="Close"]:visible'),
            modal_actual.locator('[aria-label="Cerrar"]:visible'),
            modal_actual.locator(".modal-header button:visible"),
        ):
            c = primer_visible(loc)
            if c is None:
                continue
            try:
                c.click(timeout=3000, force=True)
                page.wait_for_timeout(350)
                if modal.count() == 0:
                    return
            except Exception:
                pass
    except Exception:
        pass

    try:
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)
    except Exception:
        pass

    if modal.count() > 0:
        raise RuntimeError("El visualizador del comprobante sigue abierto.")


# ------------------------------------------------------- parseo del diario

def parsear_diario_json(ruta_xlsx: Path, destino: Path) -> Path:
    """
    Convierte la planilla del diario en `diario.json` para que el backend
    matchee sin depender de una librería xlsx en Node.
    Layout real: 4 filas de cabecera, encabezados en la fila 5, datos desde
    la fila 6, 13 columnas.
    """
    if load_workbook is None:
        raise RuntimeError("Falta openpyxl para parsear la planilla del diario.")

    wb = load_workbook(str(ruta_xlsx), data_only=True, read_only=True)
    ws = wb.active

    def texto(valor):
        if valor is None:
            return ""
        if isinstance(valor, float) and valor.is_integer():
            valor = int(valor)
        return str(valor).strip()

    def numero_float(valor):
        try:
            return round(float(valor), 2) if valor is not None else None
        except (TypeError, ValueError):
            return None

    filas = []
    for fila in ws.iter_rows(min_row=6, values_only=True):
        if len(fila) < 13:
            continue
        if fila[1] is None and fila[2] is None:
            continue
        n = texto(fila[2])
        if not n:
            continue
        filas.append(
            {
                "n": n,
                "t": texto(fila[1]),
                "c": texto(fila[4]),
                "r": texto(fila[5]),
                "m": texto(fila[6]),
                "net": numero_float(fila[7]),
                "iv": numero_float(fila[8]),
                "red": numero_float(fila[9]),
                "co": texto(fila[12]),
            }
        )
    wb.close()

    ruta_json = destino / "diario.json"
    ruta_json.write_text(json.dumps({"filas": filas}, ensure_ascii=False), encoding="utf-8")
    log(f"  ✓ Planilla parseada: {len(filas)} filas → diario.json")
    return ruta_json


# ------------------------------------------------------------- credenciales

def leer_credenciales(directorio: Path) -> tuple[str, str, str]:
    rut = os.environ.get("ZUREO_RUT", "")
    usuario = os.environ.get("ZUREO_USUARIO", "")
    password = os.environ.get("ZUREO_PASSWORD", "")

    if not (rut and usuario and password):
        archivo = directorio / "credenciales.json"
        if archivo.exists():
            datos = json.loads(archivo.read_text(encoding="utf-8"))
            rut = rut or datos.get("rut", "")
            usuario = usuario or datos.get("usuario", "")
            password = password or datos.get("password", "")

    if not (rut and usuario and password):
        raise RuntimeError(
            "Faltan credenciales Zureo: definir ZUREO_RUT/ZUREO_USUARIO/ZUREO_PASSWORD "
            "o proveer credenciales.json con permisos 0600."
        )
    return rut, usuario, password


# ------------------------------------------------------- flujo principal

def capturar_lote(directorio: Path, tiempo_espera: int, solo_pdfs: bool = False) -> int:
    global _LOG_PATH
    _LOG_PATH = directorio / "log.txt"
    rut, usuario, password = leer_credenciales(directorio)
    destino_pdfs = directorio / "pdfs"
    destino_pdfs.mkdir(parents=True, exist_ok=True)

    trabajo = directorio / "trabajo.json"
    if not trabajo.exists():
        raise RuntimeError(f"No encuentro {trabajo}: el backend debe escribir el pedido con las fechas.")
    pedido = json.loads(trabajo.read_text(encoding="utf-8"))
    desde = validar_fecha(pedido["fechaDesde"])
    hasta = validar_fecha(pedido["fechaHasta"])

    resultados: list[Resultado] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=HEADLESS)
        context = browser.new_context(viewport={"width": 1440, "height": 1000})
        interceptar_print(context)
        page = context.new_page()
        page.set_default_timeout(TIMEOUT)

        try:
            log("Iniciando sesión...")
            login(page, rut, usuario, password)
            log("Sesión OK")

            numeros_json = directorio / "numeros.json"

            if solo_pdfs:
                # ---------- Reintento: solo PDFs, sin bajar el diario ----------
                log("Modo solo-PDFs: se reutilizan las fechas y los números ya matcheados")
                abrir_diario_ventas(page)
                consultar_periodo(page, desde, hasta)
                if not numeros_json.exists():
                    raise RuntimeError(
                        "Modo solo-PDFs sin numeros.json: el lote no tiene números para reintentar."
                    )
                numeros = json.loads(numeros_json.read_text(encoding="utf-8")).get("numeros", [])
                log(f"Reintento: descargando {len(numeros)} comprobantes ya matcheados...")
            else:
                # ---------- Fase 1: diario ----------
                log("Abriendo Diario de ventas...")
                abrir_diario_ventas(page)
                consultar_periodo(page, desde, hasta)
                ruta_diario = descargar_diario(page, directorio)
                parsear_diario_json(ruta_diario, directorio)
                (directorio / "fase1.json").write_text(
                    json.dumps({"estado": "OK", "diario": ruta_diario.name}, ensure_ascii=False),
                    encoding="utf-8",
                )
                log(f"Fase 1 completa: {ruta_diario.name}")

                # ---------- Espera del matcheo (la sesión sigue abierta) ----------
                log("Esperando numeros.json (el backend está matcheando; la sesión queda abierta)...")
                limite = time.time() + tiempo_espera
                while time.time() < limite:
                    if numeros_json.exists():
                        break
                    time.sleep(1)
                if not numeros_json.exists():
                    raise RuntimeError("Se agotó la espera de numeros.json sin que el backend matchee.")

                numeros = json.loads(numeros_json.read_text(encoding="utf-8")).get("numeros", [])
                log(f"Misma sesión: descargando {len(numeros)} comprobantes...")

            # ---------- Fase 2: PDFs ----------
            for i, numero in enumerate(numeros, 1):
                numero_txt = str(numero)
                try:
                    cerrar_modal_comprobante(page)
                except Exception:
                    pass

                try:
                    _escribir_progreso(directorio, numero_txt, "buscando_factura")
                    item = buscar_factura(page, numero_txt)
                    if not item:
                        _escribir_progreso(directorio, numero_txt, "no_encontrada")
                        resultados.append(Resultado(numero_txt, "NO ENCONTRADA"))
                        log(f"[{i}/{len(numeros)}] {numero_txt}: NO ENCONTRADA")
                        continue

                    _escribir_progreso(directorio, numero_txt, "encontrada")
                    item.click()
                    page.wait_for_timeout(700)
                    if por_texto(page, "Reimprimir") is None:
                        _escribir_progreso(directorio, numero_txt, "error", "No abrió el visualizador.")
                        resultados.append(Resultado(numero_txt, "ERROR", "No abrió el visualizador."))
                        log(f"[{i}/{len(numeros)}] {numero_txt}: ERROR (no abrió el visualizador)")
                        continue

                    _escribir_progreso(directorio, numero_txt, "descargando")
                    pdf = descargar_pdf(context, page, numero_txt, destino_pdfs)
                    _escribir_progreso(directorio, numero_txt, "descargada", archivo=str(pdf))
                    resultados.append(Resultado(numero_txt, "OK", archivo=str(pdf)))
                    log(f"[{i}/{len(numeros)}] {numero_txt}: OK → {pdf.name}")
                except Exception as e:
                    _escribir_progreso(directorio, numero_txt, "error", str(e))
                    resultados.append(Resultado(numero_txt, "ERROR", str(e)))
                    log(f"[{i}/{len(numeros)}] {numero_txt}: ERROR {e}")
                finally:
                    try:
                        cerrar_modal_comprobante(page)
                    except Exception:
                        pass

            (directorio / "resultado.json").write_text(
                json.dumps(
                    {
                        "facturas": [
                            {"numero": r.numero, "estado": r.estado, "archivo": r.archivo, "detalle": r.detalle}
                            for r in resultados
                        ]
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
        finally:
            context.close()
            browser.close()

    ok = sum(1 for r in resultados if r.estado == "OK")
    log(f"Resumen: {ok} OK / {len(resultados) - ok} con problemas")
    return 0


def main() -> int:
    if len(sys.argv) < 3 or sys.argv[1] != "capturar-lote":
        print(__doc__)
        return 2

    directorio = Path(sys.argv[sys.argv.index("--directorio") + 1]) if "--directorio" in sys.argv else Path(".")
    directorio.mkdir(parents=True, exist_ok=True)

    tiempo_espera = 300
    if "--tiempo-espera" in sys.argv:
        tiempo_espera = int(sys.argv[sys.argv.index("--tiempo-espera") + 1])

    solo_pdfs = "--solo-pdfs" in sys.argv
    modo = directorio / "modo.json"
    if modo.exists():
        try:
            solo_pdfs = bool(json.loads(modo.read_text(encoding="utf-8")).get("soloPdfs", solo_pdfs))
        except (OSError, json.JSONDecodeError):
            pass

    return capturar_lote(directorio, tiempo_espera, solo_pdfs=solo_pdfs)


if __name__ == "__main__":
    raise SystemExit(main())
