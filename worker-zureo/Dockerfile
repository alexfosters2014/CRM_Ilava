# Worker de captura Zureo (Fase 2).
#
# Contenedor separado del backend: comparte el volumen `crm-trabajo` donde el
# CRM deja el pedido (trabajo.json + credenciales.json) y donde el worker
# escribe el diario, los números matcheados y el resultado.
#
# Incluye Chromium propio de Playwright (no depende del navegador del host).

FROM python:3.12-slim

WORKDIR /worker

# Playwright 1.65+ embebe Node 26, que en Linux requiere libatomic.so.1.
# Las imágenes *-slim no lo traen y `playwright install --with-deps` no puede
# instalarlo si el driver no arranca: se instala ANTES.
RUN apt-get update \
	&& apt-get install -y --no-install-recommends libatomic1 \
	&& rm -rf /var/lib/apt/lists/*

# Dependencias del worker. `playwright install --with-deps chromium` instala el
# navegador y las librerías del sistema que necesita.
RUN pip install --no-cache-dir playwright pypdf openpyxl \
	&& playwright install --with-deps chromium \
	&& rm -rf /var/lib/apt/lists/*

COPY captura.py vigilar.py ./

ENV PYTHONUNBUFFERED=1
CMD ["python", "vigilar.py", "--directorio", "/trabajo"]
