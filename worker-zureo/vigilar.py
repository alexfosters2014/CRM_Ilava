# -*- coding: utf-8 -*-
"""
Vigilante de trabajos del worker Zureo.

Escanea el directorio compartido con el backend y procesa cada subcarpeta de
lote que tenga `trabajo.json` pendiente (sin `.procesado`). Cada lote se
procesa UNA vez; el backend borra las marcas al relanzar.

Modo de uso (contenedor worker):
  python vigilar.py --directorio /trabajo --intervalo 2

También corre en el host mientras se desarrolla:
  python vigilar.py --directorio ../trabajo-zureo
"""

from __future__ import annotations

import json
import os
import sys
import time
import traceback
from pathlib import Path

from captura import capturar_lote, log


def procesar_pendientes(raiz: Path) -> None:
    if not raiz.exists():
        return
    for lote in sorted(p for p in raiz.iterdir() if p.is_dir()):
        trabajo = lote / "trabajo.json"
        if not trabajo.exists():
            continue
        if (lote / ".procesado").exists() or (lote / ".lock").exists():
            continue

        try:
            # Lock atómico: dos workers no procesan el mismo lote.
            fd = os.open(lote / ".lock", os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.close(fd)
        except FileExistsError:
            continue
        except OSError:
            continue

        log(f"=== Lote {lote.name}: procesando ===")
        try:
            solo_pdfs = False
            modo = lote / "modo.json"
            if modo.exists():
                try:
                    solo_pdfs = bool(
                        json.loads(modo.read_text(encoding="utf-8")).get("soloPdfs", False)
                    )
                except (OSError, json.JSONDecodeError):
                    solo_pdfs = False
            capturar_lote(lote, tiempo_espera=1800, solo_pdfs=solo_pdfs)
        except Exception as error:  # noqa: BLE001
            log(f"ERROR en lote {lote.name}: {error}")
            traceback.print_exc()
            try:
                (lote / "resultado.json").write_text(
                    json.dumps({"facturas": [], "error": str(error)}, ensure_ascii=False),
                    encoding="utf-8",
                )
            except OSError:
                pass
        finally:
            (lote / ".procesado").write_text("ok", encoding="utf-8")
            try:
                (lote / ".lock").unlink(missing_ok=True)
            except OSError:
                pass


def main() -> int:
    raiz = Path(".")
    if "--directorio" in sys.argv:
        raiz = Path(sys.argv[sys.argv.index("--directorio") + 1])
    intervalo = 2
    if "--intervalo" in sys.argv:
        intervalo = int(sys.argv[sys.argv.index("--intervalo") + 1])

    raiz.mkdir(parents=True, exist_ok=True)
    log(f"Vigilando {raiz.resolve()} cada {intervalo}s…")
    while True:
        try:
            procesar_pendientes(raiz)
        except Exception:  # noqa: BLE001
            traceback.print_exc()
        time.sleep(intervalo)


if __name__ == "__main__":
    raise SystemExit(main())
