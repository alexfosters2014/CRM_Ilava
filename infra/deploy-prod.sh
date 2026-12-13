#!/usr/bin/env bash
# Deploy de PRODUCCION del CRM en la VM (imagenes compiladas, sin overlays dev).
#
# Uso:
#   ./deploy-prod.sh            # usa las imagenes ya construidas
#   ./deploy-prod.sh --build    # reconstruye backend y frontend
#
# Dominio publico: Cloudflare Tunnel -> http://127.0.0.1:4173 (frontend).
# El backend NO se publica: el frontend proxea /api/* por la red crm-net.
set -euo pipefail

cd "$(dirname "$0")"

export PUBLIC_ORIGIN="${PUBLIC_ORIGIN:-https://crmvector.top}"
export PUBLIC_ORIGIN_TRUSTED="${PUBLIC_ORIGIN_TRUSTED:-https://crmvector.top}"

# En la VM el usuario no esta en el grupo docker: se cae a sudo sin prompt.
DOCKER="docker"
if ! docker info >/dev/null 2>&1; then
	DOCKER="sudo -n docker"
fi

echo "PUBLIC_ORIGIN=$PUBLIC_ORIGIN"
echo "PUBLIC_ORIGIN_TRUSTED=$PUBLIC_ORIGIN_TRUSTED"

$DOCKER network inspect crm-net >/dev/null 2>&1 || $DOCKER network create crm-net

if [ "${1:-}" = "--build" ] || ! $DOCKER image inspect crm-backend:latest >/dev/null 2>&1 || ! $DOCKER image inspect crm-frontend:latest >/dev/null 2>&1; then
	echo "--- build backend ---"
	$DOCKER compose --env-file ../servidor/.env -f compose-backend.yml build
	echo "--- build frontend ---"
	$DOCKER compose -f compose-frontend.yml build
fi

echo "--- backend + worker production ---"
$DOCKER compose --env-file ../servidor/.env -f compose-backend.yml up -d --force-recreate backend worker

echo "--- frontend production ---"
$DOCKER compose -f compose-frontend.yml up -d --force-recreate frontend

$DOCKER update --restart unless-stopped crm-backend crm-frontend crm-worker-zureo >/dev/null

echo "--- estado ---"
$DOCKER ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
