# Worker de captura Zureo (Fase 2).
#
# Contenedor separado del backend: comparte el volumen `crm-trabajo` donde el
# CRM deja el pedido (trabajo.json + credenciales.json) y donde el worker
# escribe el diario, los numeros matcheados y el resultado.
#
# Python, Playwright y Chromium viven en la imagen base persistente
# `crm-worker-base:local` (worker-zureo/Dockerfile.base): esta imagen solo
# copia el codigo y se reconstruye en segundos sin descargar Chromium.

FROM crm-worker-base:local

COPY captura.py vigilar.py ./

ENV PYTHONUNBUFFERED=1
CMD ["python", "vigilar.py", "--directorio", "/trabajo"]
