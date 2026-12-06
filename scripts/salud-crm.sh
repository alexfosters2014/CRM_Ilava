#!/usr/bin/env bash
# Chequeo de salud del CRM por el dominio publico (Cloudflare Tunnel).
# Pensado para cron en la VM cada 5 minutos. Deja una linea por corrida y
# sale con codigo 1 cuando el dominio no responde 200.
set -euo pipefail

URL="${CRM_SALUD_URL:-https://crmvector.top/api/salud}"
LOG="${CRM_SALUD_LOG:-/var/log/crm-salud.log}"
ESPERA="${CRM_SALUD_TIMEOUT:-15}"

CODIGO=$(curl -s -o /dev/null -w '%{http_code}' --max-time "$ESPERA" "$URL" || echo 000)

if [ "$CODIGO" = "200" ]; then
	echo "$(date -Is) ok $CODIGO" >> "$LOG"
	exit 0
fi

echo "$(date -Is) FALLA $CODIGO $URL" >> "$LOG"
exit 1
