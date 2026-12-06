#!/usr/bin/env bash
# Backup diario de PostgreSQL del CRM (formato custom de pg_dump).
# Pensado para cron en la VM: 0 3 * * * /opt/crm/scripts/backup-crm.sh
set -euo pipefail

DESTINO="${CRM_BACKUP_DIR:-/opt/crm/backups}"
RETENCION="${CRM_BACKUP_KEEP:-14}"
DB="${POSTGRES_DB:-crmdb}"
USUARIO="${POSTGRES_USER:-crm}"

DOCKER="docker"
if ! docker info >/dev/null 2>&1; then
	DOCKER="sudo -n docker"
fi

mkdir -p "$DESTINO"
ARCHIVO="$DESTINO/crmdb-$(date +%Y%m%d-%H%M%S).dump"

$DOCKER exec crm-backend pg_dump -U "$USUARIO" -d "$DB" -Fc > "$ARCHIVO"

# Un dump vacio o truncado no sirve como backup: mejor fallar visible.
if [ ! -s "$ARCHIVO" ] || [ "$(stat -c %s "$ARCHIVO")" -lt 1024 ]; then
	rm -f "$ARCHIVO"
	echo "[backup] FALLO: el dump quedo vacio" >&2
	exit 1
fi

find "$DESTINO" -name 'crmdb-*.dump' -type f -mtime +"$RETENCION" -delete

echo "[backup] $(date -Is) ok $(basename "$ARCHIVO") $(stat -c %s "$ARCHIVO") bytes"
