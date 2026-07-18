/* functions/api/config.js — Configuración dinámica dolaruf.cl
   Lee KV "config" (poblado por Worker desde Google Sheet vía Apps Script)
   y sirve los valores de configuración al frontend.

   Si no hay config en KV (Sheet no configurado), devuelve los DEFAULTS
   hardcodeados, que son los mismos valores que antes estaban en app.js.

   El frontend llama /api/config en paralelo con /api/data.
   Caché: 1h browser / 24h CDN — los valores de config cambian pocas veces al año.

   Campos devueltos:
   {
     "hipo_tasa_anual":          4.12,        → % tasa hipotecaria referencial (BCCh/CMF)
     "hipo_tasa_fecha":          "2026",      → año de referencia de la tasa
     "spread_banco":             1.04,        → multiplicador venta dólar banco (+4%, = Worker estimarBancos)
     "spread_casa":              1.025,       → multiplicador casa de cambio (+2,5%)
     "spread_digital":           1.007,       → multiplicador transferencia digital (+0,7%)
     "afp_rate":                 0.10,        → cotización AFP trabajador
     "salud_rate":               0.07,        → descuento salud mínimo
     "cesantia_rate":            0.006,       → seguro cesantía contrato indefinido
     "tope_imponible_uf":        90.0,        → tope imponible mensual AFP/salud en UF (2026)
     "tope_cesantia_uf":         135.2,       → tope imponible AFC (cesantía) en UF (2026)
     "sueldo_minimo_proximo":    "por definir según ley de reajuste", → próximo reajuste sueldo mínimo (informativo)
     "_source":                  "sheet"|"defaults",
     "_version":                 "2026-03"
   }
*/

var ALLOWED_ORIGINS = [
  'https://dolaruf.cl',
  'https://www.dolaruf.cl',
  'http://localhost:8788'
];

/* Defaults hardcodeados — activos cuando Sheet no está configurado.
   Actualizar aquí si cambia la ley y aún no hay Sheet configurado. */
var DEFAULTS = {
  hipo_tasa_anual:    4.12,  // promedio BCCh enero 2026 — actualizar trimestralmente desde CMF/BCCh
  hipo_tasa_fecha:    '2026',
  // V12 (18-04): unificado con el multiplicador real del Worker (estimarBancos
  // usa bancos_spread_multiplicador del Sheet con fallback 1.04). Antes 1.045
  // contradecía el 4% que el ranking muestra. Nota: ningún JS del front consume
  // hoy estos 3 spreads (dolar-page usa su propio rango 1.03–1.05 rotulado
  // "estimado"); se mantienen por compatibilidad con el Sheet.
  spread_banco:       1.04,
  spread_casa:        1.025,
  spread_digital:     1.007,
  afp_rate:           0.10,
  salud_rate:         0.07,
  cesantia_rate:      0.006,
  tope_imponible_uf:        90.0,        // actualizar cada 1° enero — SP. 2026: 90.0 UF (era 87.8 en 2025)
  tope_cesantia_uf:         135.2,       // tope imponible AFC (seguro cesantía) — SP/AFC. 2026: 135,2 UF definitivo desde feb (verificado 2026-07-16; era 131,9 en 2025)
  // V8: el reajuste fue en mayo 2026 ($553.553, Previred); la fecha del
  // proximo no esta confirmada — no afirmar un mes que ya paso ni inventar uno
  sueldo_minimo_proximo:    'por definir según ley de reajuste', // actualizar cuando se promulgue — DT/BCN
  _source:                  'defaults',
  _version:                 '2026-07'
};

function getAllowedOrigin(context) {
  var origin = context.request.headers.get('Origin') || '';
  return ALLOWED_ORIGINS.indexOf(origin) !== -1 ? origin : ALLOWED_ORIGINS[0];
}

export async function onRequestGet(context) {
  var env = context.env;
  var origin = getAllowedOrigin(context);

  var config;
  try {
    config = await env.CACHE_KV.get('config', { type: 'json' });
  } catch (e) {
    config = null;
  }

  if (!config || typeof config !== 'object') {
    // Sheet no configurado o KV vacío — usar defaults
    config = Object.assign({}, DEFAULTS);
  } else {
    // Merge: defaults como base, Sheet como override, campos internos preservados
    var source = config._source || 'sheet';
    config = Object.assign({}, DEFAULTS, config);
    config._source = source;
  }

  return new Response(JSON.stringify(config), {
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': origin,
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600'
    }
  });
}
