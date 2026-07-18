#!/usr/bin/env bash
# validate-dolar-casas.sh — Smoke tests para KV dolar_casas (Phase 2)
# Requiere: wrangler dev corriendo + jq instalado + CRON_SECRET en env o arg
set -uo pipefail

command -v jq >/dev/null 2>&1 || { echo "jq is required but not installed"; exit 2; }

TRIGGER_URL="${TRIGGER_URL:-http://localhost:8787/trigger}"
API_URL="${API_URL:-http://localhost:8788/api/data?key=dolar_casas}"
SECRET="${CRON_SECRET:?CRON_SECRET env var must be set}"

if [ "${1:-}" = "--dry-run" ]; then
  echo "DRY RUN — tests que correrían:"
  echo "  DATOS-01: .fuentes | length == 13"
  echo "  DATOS-02: wise row present with metodo:api"
  echo "  DATOS-03: dolarapi_compra, dolarapi_venta, buda_usdc, buda_usdt present"
  echo "  DATOS-04: afex + cambios_chile with metodo:manual"
  echo "  DATOS-05: santander_cl, bci, banco_chile with metodo:estimado"
  echo "  DATOS-06: santander_cl.spread_pct aprox 4.0 (cuando multiplicador=1.04)"
  echo "  DATOS-07: si wise|costero fallan, siguen en array con ok:false (length aún 13)"
  echo "  DATOS-08: código fuente contiene KV_TTL reuse (check estático)"
  exit 0
fi

PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; PASS=$((PASS+1)); else echo "FAIL $1 — got:$2 want:$3"; FAIL=$((FAIL+1)); fi }

echo "== Trigger cron =="
curl -sS "$TRIGGER_URL?secret=$SECRET" >/dev/null || { echo "trigger failed"; exit 2; }
sleep 3

echo "== Fetch dolar_casas =="
BODY="$(curl -sS "$API_URL")"
if [ -z "$BODY" ]; then echo "empty body"; exit 2; fi

# DATOS-01: 13 fuentes
LEN=$(echo "$BODY" | jq -r '.fuentes | length')
check "DATOS-01 length" "$LEN" "13"

# DATOS-02: wise row
WISE_METODO=$(echo "$BODY" | jq -r '.fuentes[] | select(.id=="wise") | .metodo')
check "DATOS-02 wise.metodo" "$WISE_METODO" "api"

# DATOS-03: 4 rows existentes
ROW_COUNT=$(echo "$BODY" | jq -r '[.fuentes[] | select(.id=="dolarapi_compra" or .id=="dolarapi_venta" or .id=="buda_usdc" or .id=="buda_usdt")] | length')
check "DATOS-03 existing rows" "$ROW_COUNT" "4"

# DATOS-04: manual
MANUAL_COUNT=$(echo "$BODY" | jq -r '[.fuentes[] | select(.metodo=="manual")] | length')
check "DATOS-04 manual count" "$MANUAL_COUNT" "2"
AFEX_METODO=$(echo "$BODY" | jq -r '.fuentes[] | select(.id=="afex") | .metodo')
check "DATOS-04 afex.metodo" "$AFEX_METODO" "manual"

# DATOS-05: estimados
ESTIMADO_COUNT=$(echo "$BODY" | jq -r '[.fuentes[] | select(.metodo=="estimado")] | length')
check "DATOS-05 estimado count" "$ESTIMADO_COUNT" "3"

# DATOS-06: santander spread ≈ 4.0 (si multiplicador=1.04)
OBS=$(echo "$BODY" | jq -r '.dolar_observado')
SANT_VENTA=$(echo "$BODY" | jq -r '.fuentes[] | select(.id=="santander_cl") | .venta')
if [ "$OBS" != "null" ] && [ "$SANT_VENTA" != "null" ]; then
  RATIO=$(echo "$SANT_VENTA $OBS" | awk '{printf "%.4f", $1/$2}')
  echo "INFO santander venta/obs = $RATIO (esperado ~1.04)"
  # No hard-assert exacto — depende del multiplicador real del Sheet
fi

# DATOS-07: 13 filas aun si alguna fuente tiene ok:false
OK_FALSE=$(echo "$BODY" | jq -r '[.fuentes[] | select(.ok==false)] | length')
echo "INFO filas ok:false = $OK_FALSE"
check "DATOS-07 array stable" "$LEN" "13"

# DATOS-08: código fuente contiene reuse KV_TTL para dolar_casas
if grep -q "CACHE_KV.put('dolar_casas'" workers/cron-indicadores/index.js && \
   grep -A3 "CACHE_KV.put('dolar_casas'" workers/cron-indicadores/index.js | grep -q "KV_TTL"; then
  echo "PASS DATOS-08 TTL reuse"; PASS=$((PASS+1))
else
  echo "FAIL DATOS-08 TTL reuse no encontrado"; FAIL=$((FAIL+1))
fi

# Regression: dolar_mercado shape intacto
echo "== Regression dolar_mercado =="
MERCADO_KEYS=$(curl -sS "http://localhost:8788/api/data?key=dolar_mercado" | jq -r 'keys | join(",")')
if echo "$MERCADO_KEYS" | grep -q "fuentes"; then
  echo "FAIL regression — dolar_mercado contiene campo 'fuentes'"
  FAIL=$((FAIL+1))
else
  echo "PASS regression — dolar_mercado intacto (keys: $MERCADO_KEYS)"
  PASS=$((PASS+1))
fi

echo "== RESULT: PASS=$PASS FAIL=$FAIL =="
[ $FAIL -eq 0 ] || exit 1
