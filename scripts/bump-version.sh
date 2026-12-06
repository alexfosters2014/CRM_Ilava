#!/usr/bin/env bash
# Sube la version de la app (+1 en el patch) o la fija con --set.
# Fuente de verdad: cliente/VERSION.
#
#   scripts/bump-version.sh             # 1.0.12 -> 1.0.13
#   scripts/bump-version.sh --set 1.1.0 # fija 1.1.0 (cambio importante)
set -euo pipefail

cd "$(dirname "$0")/.."

ARCHIVO="cliente/VERSION"

if [ "${1:-}" = "--set" ] && [ -n "${2:-}" ]; then
	nueva="$2"
else
	actual="$(tr -d ' \t\r\n' < "$ARCHIVO")"
	if ! printf '%s' "$actual" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
		echo "Version invalida en $ARCHIVO: '$actual'" >&2
		exit 1
	fi
	nueva="$(printf '%s' "$actual" | awk -F. '{printf "%s.%s.%d", $1, $2, $3 + 1}')"
fi

printf '%s\n' "$nueva" > "$ARCHIVO"
printf '%s\n' "$nueva"
