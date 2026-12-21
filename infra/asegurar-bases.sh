#!/usr/bin/env bash
# Asegura las imagenes base persistentes (Node + Chromium del backend y
# Python + Playwright + Chromium del worker). Se construyen una sola vez:
# si la imagen local ya existe, no se vuelve a descargar nada.
set -euo pipefail

cd "$(dirname "$0")/.."

DOCKER="docker"
if ! docker info >/dev/null 2>&1; then
	DOCKER="sudo -n docker"
fi

if ! $DOCKER image inspect crm-backend-base:local >/dev/null 2>&1; then
	echo "--- build imagen base backend (una sola vez) ---"
	$DOCKER build -t crm-backend-base:local -f servidor/Dockerfile.base servidor
fi

if ! $DOCKER image inspect crm-worker-base:local >/dev/null 2>&1; then
	echo "--- build imagen base worker (una sola vez) ---"
	$DOCKER build -t crm-worker-base:local -f worker-zureo/Dockerfile.base worker-zureo
fi
