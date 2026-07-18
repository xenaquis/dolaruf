#!/usr/bin/env bash
# validate-comparador.sh — Smoke tests para KV dolar_casas (Phase 3)
# Requiere: jq instalado
# Uso: bash scripts/validate-comparador.sh [--dry-run]
# Sin --dry-run: requiere API en localhost:8788 corriendo
set -uo pipefail

API_URL="${API_URL:-http://localhost:8788/api/data?key=dolar_casas}"

if [ "${1:-}" = "--dry-run" ]; then
  echo "DRY RUN — tests que correrían:"
  echo "  COMP-DATA-01: .fuentes | length == 13"
  echo "  COMP-DATA-02: .fuentes | type == array"
  echo "  COMP-DATA-03: .updated | length > 0 == true"
  echo "  COMP-DATA-04: has(\"dolar_observado\") == true"
  echo "  COMP-DATA-05: each fuente has id, nombre, tipo, compra, venta, spread_pct, metodo, ok, updated"
  echo "  COMP-DATA-06: at least one fuente with tipo:banco"
  echo "  COMP-DATA-07: all tipo values in (fintech, casa_cambio, banco, mercado)"
  exit 0
fi

command -v jq >/dev/null 2>&1 || { echo "jq is required but not installed"; exit 2; }

PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; PASS=$((PASS+1)); else echo "FAIL $1 — got:$2 want:$3"; FAIL=$((FAIL+1)); fi }

echo "== Fetch dolar_casas =="
BODY="$(curl -sS "$API_URL")"
if [ -z "$BODY" ]; then echo "empty body from $API_URL"; exit 2; fi

# COMP-DATA-01: 13 fuentes
LEN=$(echo "$BODY" | jq -r '.fuentes | length')
check "COMP-DATA-01 fuentes_length" "$LEN" "13"

# COMP-DATA-02: fuentes es array
FUENTES_TYPE=$(echo "$BODY" | jq -r '.fuentes | type')
check "COMP-DATA-02 fuentes_is_array" "$FUENTES_TYPE" "array"

# COMP-DATA-03: updated presente y no vacío
UPDATED_CHECK=$(echo "$BODY" | jq -r '.updated | length > 0')
check "COMP-DATA-03 updated_present" "$UPDATED_CHECK" "true"

# COMP-DATA-04: clave dolar_observado existe (valor puede ser null — clave debe existir)
HAS_OBS=$(echo "$BODY" | jq -r 'has("dolar_observado")')
check "COMP-DATA-04 dolar_observado_key_exists" "$HAS_OBS" "true"

# COMP-DATA-05: cada fuente tiene los campos obligatorios
FIELDS_OK=$(echo "$BODY" | jq -e 'all(.fuentes[]; has("id") and has("nombre") and has("tipo") and has("compra") and has("venta") and has("spread_pct") and has("metodo") and has("ok") and has("updated"))' 2>/dev/null && echo "true" || echo "false")
check "COMP-DATA-05 each_fuente_has_required_fields" "$FIELDS_OK" "true"

# COMP-DATA-06: al menos una fuente con tipo:banco
HAS_BANCO=$(echo "$BODY" | jq -r '[.fuentes[] | select(.tipo=="banco")] | length > 0')
check "COMP-DATA-06 at_least_one_banco" "$HAS_BANCO" "true"

# COMP-DATA-07: todos los valores de tipo están en el conjunto permitido
TIPOS_OK=$(echo "$BODY" | jq -e 'all(.fuentes[]; .tipo | IN("fintech","casa_cambio","banco","mercado"))' 2>/dev/null && echo "true" || echo "false")
check "COMP-DATA-07 tipo_values_in_allowed_set" "$TIPOS_OK" "true"

echo "== $PASS passed, $FAIL failed =="
[ $FAIL -eq 0 ] || exit 1
