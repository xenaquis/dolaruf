/**
 * Cloudflare Worker — Cron Indicadores dolaruf.cl v3
 *
 * Multi-source fallback chain per indicator:
 *   Primary:   CMF API (api.cmfchile.cl) — official Chilean financial regulator
 *   Secondary: BCCh API BDE (si3.bcentral.cl) — Central Bank of Chile
 *   Emergency: mindicador.cl — community scraper (last resort)
 *
 * KV keys written:
 *   "latest"  → dashboard data (all indicators, no long series)
 *   "uf"      → UF with serie[30] and serie365[365]
 *   "utm"     → UTM with serie[12 months]
 *   "dolar"   → Dollar with serie[30] and serie365[365]
 *   "euro"    → Euro with serie[30] and serie365[365]
 *   "ipc"     → IPC with serie[24 months]
 *   "health"  → estado del sistema (para /api/health y UptimeRobot)
 *   "config"  → config desde Google Sheet (opcional)
 *
 * Env vars (Cloudflare Dashboard → Workers → Settings → Variables and Secrets):
 *   CMF_API_KEY        → API key CMF (https://api.cmfchile.cl)
 *   BCCH_USER          → Usuario API BDE Banco Central
 *   BCCH_PASS          → Password API BDE Banco Central
 *   CRON_SECRET        → secret para trigger manual
 *   SHEET_CONFIG_URL   → Apps Script URL para config
 *   ALERT_WEBHOOK_URL  → webhook alertas (Discord/Slack/ntfy.sh)
 */

var CMF_BASE = 'https://api.cmfchile.cl/api-sbifv3/recursos_api';
var BCCH_BASE = 'https://si3.bcentral.cl/SieteRestWS/SieteRestWS.ashx';
var MINDICADOR_BASE = 'https://mindicador.cl/api';
var KV_TTL = 60 * 60 * 24 * 7;      // R9: 7 días (antes 48h) — dato viejo con flag stale > 503 y 404 en URLs programáticas
var CONFIG_REFRESH_MS = 24 * 60 * 60 * 1000;

var VALIDATION_RANGES = {
  uf:            { min: 30000,  max: 55000  },
  utm:           { min: 50000,  max: 130000 },
  dolar:         { min: 500,    max: 2000   },
  euro:          { min: 600,    max: 2500   },
  ipc:           { min: -3.0,   max: 6.0    },
  tpm:           { min: 0.0,    max: 20.0   },
  sueldo_minimo: { min: 300000, max: 900000 }
};

var BCCH_SERIES = {
  uf:    'F073.UFF.PRE.Z.D',
  dolar: 'F073.TCO.PRE.Z.D',
  euro:  'F072.CLP.EUR.N.O.D',
  ipc:   'F074.IPC.VAR.Z.EP23.C.M',
  tpm:   'F022.TPM.TIN.D001.NO.Z.D'
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Parse CMF locale-format value.
 * CMF uses dot as thousands separator and comma as decimal:
 *   "69.751"    → 69751
 *   "38.155,78" → 38155.78
 *   "0,3"       → 0.3
 */
function parseCmfValue(str) {
  if (typeof str === 'number') return str;
  if (!str || typeof str !== 'string') return NaN;
  return parseFloat(str.replace(/\./g, '').replace(',', '.'));
}

function formatBCChDate(date) {
  var d = date.getDate();
  var m = date.getMonth() + 1;
  var y = date.getFullYear();
  return y + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
}

/**
 * R7 — fetch con timeout real via AbortController (aborta el fetch subyacente,
 * no solo la promesa como el Promise.race anterior).
 */
function fetchTimeout(url, options, ms) {
  var ctrl = new AbortController();
  var timer = setTimeout(function() { ctrl.abort(); }, ms);
  var opts = Object.assign({}, options || {}, { signal: ctrl.signal });
  return fetch(url, opts).then(
    function(res) { clearTimeout(timer); return res; },
    function(err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('timeout:' + ms + 'ms');
      throw err;
    }
  );
}

/**
 * R7 — Retry con backoff dentro del run.
 * Reintenta si fn() lanza O retorna null (los fetchers capturan errores
 * internamente y retornan null). 2 intentos bastan: el cron reintenta cada 4h.
 */
async function fetchRetry(fn, attempts, backoffMs) {
  attempts = attempts || 2;
  backoffMs = backoffMs || 2000;
  var lastErr = null;
  for (var i = 0; i < attempts; i++) {
    try {
      var result = await fn();
      if (result !== null && result !== undefined) return result;
    } catch (e) {
      lastErr = e;
    }
    if (i < attempts - 1) {
      await new Promise(function(resolve) { setTimeout(resolve, backoffMs); });
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

// ─── CMF API ─────────────────────────────────────────────────────────────────

/**
 * Fetch from CMF (Comisión para el Mercado Financiero).
 * Returns { valor, fecha } or null on failure.
 */
async function fetchCMF(endpoint, apiKey) {
  if (!apiKey) return null;
  var url = CMF_BASE + '/' + endpoint + '?apikey=' + encodeURIComponent(apiKey) + '&formato=json';
  try {
    var res = await fetchTimeout(url, {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 (+https://dolaruf.cl/bot)' }
    }, 8000);
    if (!res.ok) {
      console.error('CMF ' + endpoint + ' → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    // CMF root key varies: UFs, Dolares, Euros, UTMs, IPCs
    var items = null;
    for (var key in data) {
      if (Array.isArray(data[key]) && data[key].length > 0) {
        items = data[key];
        break;
      }
    }
    if (!items || !items[0] || !items[0].Valor) return null;
    var valor = parseCmfValue(items[0].Valor);
    if (isNaN(valor)) return null;
    // R1: si CMF no trae fecha, NO inventar hoy — propagar null y tratar como no-fresco
    return { valor: valor, fecha: items[0].Fecha || null };
  } catch (e) {
    console.error('CMF ' + endpoint + ' → ' + e.message);
    return null;
  }
}

// ─── BCCh API BDE ────────────────────────────────────────────────────────────

/**
 * Fetch from Banco Central de Chile API BDE.
 * Returns { valor, fecha } or null on failure.
 */
async function fetchBCCh(seriesCode, user, pass) {
  if (!user || !pass) return null;
  var now = new Date();
  var lastdate = formatBCChDate(now);
  var from = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000); // 10 days back
  var firstdate = formatBCChDate(from);

  var url = BCCH_BASE +
    '?user=' + encodeURIComponent(user) +
    '&pass=' + encodeURIComponent(pass) +
    '&firstdate=' + firstdate +
    '&lastdate=' + lastdate +
    '&timeseries=' + encodeURIComponent(seriesCode) +
    '&function=GetSeries';

  try {
    var res = await fetchTimeout(url, {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 10000);
    if (!res.ok) {
      console.error('BCCh ' + seriesCode + ' → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    if (data && data.Codigo) {
      console.error('BCCh ' + seriesCode + ' → error ' + data.Codigo + ': ' + (data.Descripcion || ''));
      return null;
    }
    var obs = data && data.Series && data.Series.Obs;
    if (!obs) return null;
    var obsList = Array.isArray(obs) ? obs : [obs];
    if (obsList.length === 0) return null;
    // Most recent observation is last in array
    var latest = obsList[obsList.length - 1];
    var valor = parseFloat(latest.value);
    if (isNaN(valor)) return null;
    // Convert DD-MM-YYYY → YYYY-MM-DD
    var fecha = '';
    if (latest.indexDateString) {
      var parts = latest.indexDateString.split('-');
      if (parts.length === 3) fecha = parts[2] + '-' + parts[1] + '-' + parts[0];
    }
    return { valor: valor, fecha: fecha };
  } catch (e) {
    console.error('BCCh ' + seriesCode + ' → ' + e.message);
    return null;
  }
}

// ─── SII UTM Scrape ──────────────────────────────────────────────────────────

/**
 * Scrape UTM from SII website (third fallback for UTM only).
 * Returns { valor, fecha } or null.
 */
async function fetchSiiUtm() {
  var now = new Date();
  var year = now.getFullYear();
  var month = now.getMonth(); // 0-indexed
  var url = 'https://www.sii.cl/valores_y_fechas/utm/utm' + year + '.htm';
  try {
    var res = await fetchTimeout(url, {
      headers: { 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot', 'Accept': 'text/html' }
    }, 8000);
    if (!res.ok) return null;
    var html = await res.text();
    var monthNames = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
      'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var pattern = new RegExp(monthNames[month] + '[^\\d]*?([\\d\\.]+)', 'i');
    var match = html.match(pattern);
    if (!match) return null;
    var valor = parseCmfValue(match[1]);
    if (isNaN(valor) || valor < 50000 || valor > 130000) return null;
    // Nota: en las primeras horas de un mes nuevo, SII puede no haber publicado aun el UTM nuevo.
    // Si el regex no matchea el mes actual, retorna null y el fallback chain (mindicador) lo maneja.
    return { valor: valor, fecha: year + '-' + (month < 9 ? '0' : '') + (month + 1) + '-01' };
  } catch (e) {
    console.error('SII UTM → ' + e.message);
    return null;
  }
}

// ─── mindicador.cl (emergency fallback) ──────────────────────────────────────

async function fetchIndicador(path) {
  try {
    // R7: timeout 8s (antes sin límite — un cuelgue de mindicador retrasaba todo el run)
    var res = await fetchTimeout(MINDICADOR_BASE + path, {
      headers: { 'Accept': 'application/json' },
      cf: { cacheTtl: 300, cacheEverything: true }
    }, 8000);
    if (!res.ok) {
      console.error('mindicador fetch error: ' + path + ' → ' + res.status);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.error('mindicador fetch exception: ' + path + ' → ' + e.message);
    return null;
  }
}

function extractMindicadorValor(data) {
  if (!data || !data.serie || !data.serie[0]) return null;
  return {
    valor: data.serie[0].valor,
    fecha: data.serie[0].fecha ? data.serie[0].fecha.split('T')[0] : ''
  };
}

async function fetchMindicadorValor(indicador) {
  var data = await fetchIndicador('/' + indicador);
  return extractMindicadorValor(data);
}

// ─── Sueldo mínimo — override manual via Sheet (V1) ─────────────────────────

/**
 * Lee override de sueldo mínimo desde KV 'config' (populado por refreshConfig
 * desde el Google Sheet). Permite corregir el valor SIN deploy:
 *   config.sueldo_minimo_valor (number) + config.sueldo_minimo_fecha (string ISO).
 * Retorna { valor, fecha } o null si el Sheet no lo define.
 */
async function fetchSueldoMinimoConfig(env) {
  try {
    var config = await env.CACHE_KV.get('config', { type: 'json' });
    if (config && typeof config.sueldo_minimo_valor === 'number') {
      return {
        valor: config.sueldo_minimo_valor,
        fecha: (typeof config.sueldo_minimo_fecha === 'string' && config.sueldo_minimo_fecha)
          ? config.sueldo_minimo_fecha
          : null
      };
    }
    return null;
  } catch (e) {
    console.error('fetchSueldoMinimoConfig → ' + e.message);
    return null;
  }
}

// ─── Fallback chain ──────────────────────────────────────────────────────────

/**
 * Try sources in order. Returns { valor, fecha, source } or null.
 */
async function fetchWithFallback(nombre, sources) {
  for (var i = 0; i < sources.length; i++) {
    var src = sources[i];
    try {
      // R7: 2 intentos con backoff por fuente, salvo fuentes locales (retry:false)
      var result = (src.retry === false) ? await src.fn() : await fetchRetry(src.fn, 2, 2000);
      if (result && typeof result.valor === 'number' && !isNaN(result.valor)) {
        // R1: fecha null cuando la fuente no la declara — nunca inventar
        return { valor: result.valor, fecha: result.fecha || null, source: src.name };
      }
    } catch (e) {
      console.error(nombre + ' ' + src.name + ' → ' + e.message);
    }
  }
  return null;
}

// ─── Historical series (mindicador only — for charts) ────────────────────────

async function fetchHistorico(indicador, years) {
  var currentYear = new Date().getFullYear();
  var all = [];
  for (var i = 0; i < years; i++) {
    var year = currentYear - i;
    var data = await fetchIndicador('/' + indicador + '/' + year);
    if (data && data.serie) {
      all = all.concat(data.serie);
    }
  }
  return all;
}

// ─── Utilities (unchanged) ───────────────────────────────────────────────────

// V10: variación null (no 0) cuando la serie no permite calcularla —
// el frontend guarda con `variacion != null` y omite el render (0% falso era peor)
function computeVariacion(serie) {
  if (!serie || serie.length < 2) return null;
  var current = serie[0].valor;
  var previous = serie[1].valor;
  if (!previous) return null;
  return parseFloat(((current - previous) / previous * 100).toFixed(4));
}

function normalizeSerie(serie, limit) {
  if (!serie) return [];
  return serie.slice(0, limit).map(function (item) {
    return {
      fecha: item.fecha ? item.fecha.split('T')[0] : '',
      valor: item.valor
    };
  });
}

// V4 (raíz) — mindicador incluye el punto D+1 del BCCh (observado publicado hoy,
// vigente mañana) en las series anuales de dólar/euro. Ese punto con fecha futura
// contaminaba serie365 (gráficos y promedios). La UF NO se filtra: sus valores
// futuros son oficiales (publicación adelantada del BCCh).
function filtrarFechasFuturas(serie) {
  var hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
  return serie.filter(function (item) {
    var f = item.fecha ? item.fecha.split('T')[0] : '';
    return f && f <= hoy;
  });
}

/**
 * R1 — Validación de freshness por indicador.
 * Umbrales de edad máxima (días) de la fecha declarada por la fuente:
 *   uf: 2 (se publica adelantada, jamás debería ser vieja)
 *   dolar/euro/tpm: 5 días corridos (feriados largos)
 *   utm: mes actual, o mes anterior durante los primeros 3 días del mes
 *   ipc: 75 (INE publica ~día 8 del mes siguiente)
 *   sueldo_minimo: 400 (reajuste legal anual)
 * Fecha null/invalida → no-fresco (nunca inventar fecha).
 * Retorna { fresh: Boolean, edad_dias: Number|null }.
 */
var FRESHNESS_MAX_DAYS = {
  uf: 2,
  dolar: 5,
  euro: 5,
  tpm: 5,
  ipc: 75,
  sueldo_minimo: 400
};

function validateFreshness(indicador, fecha) {
  if (!fecha || typeof fecha !== 'string') return { fresh: false, edad_dias: null };
  var d = new Date(fecha.split('T')[0] + 'T12:00:00Z');
  if (isNaN(d.getTime())) return { fresh: false, edad_dias: null };
  var now = new Date();
  var edadDias = Math.floor((now.getTime() - d.getTime()) / 86400000);

  if (indicador === 'utm') {
    // UTM es mensual: fresco si es del mes actual, o del mes anterior
    // durante los primeros 3 días del mes (SII/mindicador pueden demorar).
    var fy = d.getUTCFullYear(), fm = d.getUTCMonth();
    var ny = now.getUTCFullYear(), nm = now.getUTCMonth();
    var mesActual = (fy === ny && fm === nm);
    var mesAnterior = (fy === ny && fm === nm - 1) || (fy === ny - 1 && fm === 11 && nm === 0);
    return { fresh: mesActual || (mesAnterior && now.getUTCDate() <= 3), edad_dias: edadDias };
  }

  var maxDays = FRESHNESS_MAX_DAYS[indicador];
  if (typeof maxDays !== 'number') return { fresh: true, edad_dias: edadDias };
  // edad negativa (fecha futura, ej. UF publicada adelantada) es válida
  return { fresh: edadDias <= maxDays, edad_dias: edadDias };
}

function validateIndicador(nombre, valor) {
  var range = VALIDATION_RANGES[nombre];
  if (!range) return true;
  if (typeof valor !== 'number' || isNaN(valor)) {
    console.error('Validacion ' + nombre + ': no es numero: ' + valor);
    return false;
  }
  if (valor < range.min || valor > range.max) {
    console.error('Validacion ' + nombre + ': ' + valor + ' fuera de rango [' + range.min + ', ' + range.max + ']');
    return false;
  }
  return true;
}

// ─── Config desde Google Sheet ───────────────────────────────────────────────

/**
 * R5b — Whitelist de keys esperadas del Sheet + rangos de sanidad.
 * Un valor fuera de rango NO se escribe a KV config (el merge con DEFAULTS
 * en functions/api/config.js hace que rija el default) y se alerta.
 * Strings de texto pasan tal cual (solo type-check).
 */
var CONFIG_KEY_RULES = {
  // numéricos con rango de sanidad
  hipo_tasa_anual:             { type: 'number', min: 2,      max: 8 },
  spread_banco:                { type: 'number', min: 1.0,    max: 1.2 },
  spread_casa:                 { type: 'number', min: 1.0,    max: 1.2 },
  spread_digital:              { type: 'number', min: 1.0,    max: 1.2 },
  bancos_spread_multiplicador: { type: 'number', min: 1.0,    max: 1.2 },
  afp_rate:                    { type: 'number', min: 0.09,   max: 0.13 },
  salud_rate:                  { type: 'number', min: 0.06,   max: 0.10 },
  cesantia_rate:               { type: 'number', min: 0,      max: 0.03 },
  tope_imponible_uf:           { type: 'number', min: 80,     max: 120 },
  sueldo_minimo_valor:         { type: 'number', min: 400000, max: 900000 },
  // strings — pasan tal cual
  hipo_tasa_fecha:        { type: 'string' },
  sueldo_minimo_proximo:  { type: 'string' },
  sueldo_minimo_fecha:    { type: 'string' },
  _version:               { type: 'string' },
  _source:                { type: 'string' }
};

/**
 * Sanitiza el JSON crudo del Sheet. Pura, testeable.
 * Retorna { config: objeto limpio, dropped: [detalles de lo ignorado] }.
 * Celdas vacías (null/'') se omiten en silencio (no son error).
 */
function sanitizeConfig(raw) {
  var clean = {};
  var dropped = [];
  for (var key in raw) {
    var val = raw[key];
    if (val === null || val === '') continue; // celda vacía — omitir sin alertar
    var rule = CONFIG_KEY_RULES[key];
    if (!rule) {
      dropped.push(key + ' (key no esperada)');
      continue;
    }
    if (rule.type === 'string') {
      if (typeof val === 'string') clean[key] = val;
      else dropped.push(key + ' (no es string)');
      continue;
    }
    var num = (typeof val === 'number') ? val : parseFloat(val);
    if (isNaN(num)) {
      dropped.push(key + ' (no numérico: ' + val + ')');
      continue;
    }
    if (num < rule.min || num > rule.max) {
      dropped.push(key + ' (' + num + ' fuera de [' + rule.min + ', ' + rule.max + '])');
      continue;
    }
    clean[key] = num;
  }
  return { config: clean, dropped: dropped };
}

async function refreshConfig(env) {
  var configUrl = env.SHEET_CONFIG_URL;
  if (!configUrl) return;

  try {
    var meta = await env.CACHE_KV.get('config_meta', { type: 'json' });
    var now = Date.now();
    if (meta && (now - meta.ts) < CONFIG_REFRESH_MS) return;

    var res = await fetch(configUrl, { cf: { cacheTtl: 0 } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var config = await res.json();
    if (typeof config !== 'object' || config === null) throw new Error('respuesta no es objeto JSON');

    // R5b: whitelist + rangos — jamás escribir basura a KV config
    var sanitized = sanitizeConfig(config);
    if (sanitized.dropped.length > 0) {
      console.error('refreshConfig: valores del Sheet ignorados: ' + sanitized.dropped.join('; '));
      await sendAlert(env, 'Config Sheet con valores inválidos (rigen defaults): ' + sanitized.dropped.join('; '), false);
    }
    config = sanitized.config;

    await env.CACHE_KV.put('config', JSON.stringify(config), { expirationTtl: 60 * 60 * 24 * 30 });
    await env.CACHE_KV.put('config_meta', JSON.stringify({ ts: now, url: configUrl }), { expirationTtl: 60 * 60 * 48 });
    console.log('Config actualizado desde Sheet en ' + new Date(now).toISOString());
  } catch (e) {
    console.error('refreshConfig error: ' + e.message + ' — usando config cacheada');
  }
}

/**
 * Calcula las 3 filas de bancos con fórmula venta = observado × multiplicador.
 * Función pura — cero fetch, cero acceso a bancos (Ley 21.459 prohíbe bypass).
 *
 * multiplicador: number desde Sheet (o string parseable). Fallback 1.04 si
 *   NaN o fuera de rango (1.0, 1.2). Ver Pitfall 7.
 *
 * Retorna siempre array de 3 filas (Santander, BCI, Banco de Chile).
 * Si dolarObservado es null, venta queda null pero ok:true (son estimados por diseño).
 */
function estimarBancos(dolarObservado, multiplicador) {
  var parsed = parseFloat(multiplicador);
  var valid = (!isNaN(parsed) && parsed > 1.0 && parsed < 1.2);
  if (!valid) {
    console.warn('estimarBancos: multiplicador invalido (' + multiplicador + ') — usando fallback 1.04');
  }
  var mult = valid ? parsed : 1.04;
  var venta = (typeof dolarObservado === 'number' && dolarObservado > 0)
    ? Math.round(dolarObservado * mult * 100) / 100
    : null;
  var now = new Date().toISOString();
  return [
    { id: 'santander_cl', nombre: 'Santander',       tipo: 'banco', metodo: 'estimado',
      compra: null, venta: venta, fees: { venta_pct: 0 }, ok: true, updated: now },
    { id: 'bci',          nombre: 'BCI',             tipo: 'banco', metodo: 'estimado',
      compra: null, venta: venta, fees: { venta_pct: 0 }, ok: true, updated: now },
    { id: 'banco_chile',  nombre: 'Banco de Chile',  tipo: 'banco', metodo: 'estimado',
      compra: null, venta: venta, fees: { venta_pct: 0 }, ok: true, updated: now }
  ];
}

/**
 * Agregadora — normaliza las 13 fuentes al shape dolar_casas.
 * Pura (sin I/O). Llama a estimarBancos internamente.
 *
 * params = {
 *   obsVal, now, dolarMercado, budaData, budaUsdtData,
 *   wiseData, guinazuData, costeroData, gamaexData, orionData,
 *   multiplicador
 * }
 *
 * Invariantes:
 *  - fuentes.length === 16 siempre (v1.6: −suiza/afex/cambios_chile, +gamaex/orion
 *    worker-side, +moreexchange browser-side vía KV casas_browser) — DATOS-07
 *  - spread_pct se calcula SOLO sobre venta (OQ-5). Si venta null, spread_pct null.
 *  - Fuentes fallidas quedan ok:false con compra:null, venta:null, spread_pct:null.
 *  - R10: updated = hora del fetch (siempre now); price_ts = timestamp declarado
 *    por la fuente cuando existe (dolarapi fechaActualizacion, Suiza ts_change_2,
 *    Brollano og:updated_time, manuales *_updated del Sheet) — si no, null.
 */
function buildDolarCasas(params) {
  var obs = (typeof params.obsVal === 'number' && params.obsVal > 0) ? params.obsVal : null;
  var now = params.now;
  // v1.6 (STRAT-02): referencia intradía del MISMO ciclo para validar pizarras
  var refIntradia = referenciaIntradia(params.dolarMercado || null, obs);

  function calcSpread(venta) {
    if (typeof venta !== 'number' || !obs) return null;
    return Math.round((venta - obs) / obs * 10000) / 100;
  }

  function makeRow(id, nombre, tipo, metodo, compra, venta, ok, priceTs, fees, extra) {
    var c = (typeof compra === 'number') ? compra : null;
    var v = (typeof venta === 'number') ? venta : null;
    var f = (fees && typeof fees === 'object') ? fees : { venta_pct: 0 };
    // Normalizar: venta_pct debe ser Number o null, nunca undefined
    if (typeof f.venta_pct === 'undefined') f.venta_pct = 0;
    var effective = null;
    if (v !== null && typeof f.venta_pct === 'number' && f.venta_pct >= 0) {
      effective = Math.round(v * (1 + f.venta_pct / 100));
    }
    // Si f.venta_pct === null (Buda API caida), effective_venta queda null
    var e = (extra && typeof extra === 'object') ? extra : {};
    return {
      id: id,
      nombre: nombre,
      tipo: tipo,
      metodo: metodo,
      compra: c,
      venta: v,
      spread_pct: calcSpread(v),
      fees: f,
      effective_venta: effective,
      ok: ok,
      updated: now,               // R10: hora del fetch
      price_ts: priceTs || null,  // R10: timestamp declarado por la fuente (o null)
      // v1.6 (STRAT-03): clase del timestamp — declarado | api_vivo | derivado | sin_ts.
      // sin_ts NO rankea en el front (solo "referencial"). Default conservador.
      ts_class: e.ts_class || (priceTs ? 'declarado' : 'sin_ts'),
      sucursal: e.sucursal || null,  // v1.6: sucursal/ciudad del precio elegido
      url: e.url || null             // v1.6: link a la página de precios de la casa
    };
  }

  var fuentes = [];

  // 1. Wise (solo venta) — fees embedidos en el precio. Cotización obtenida en
  //    tiempo real de su API → api_vivo (price_ts = hora del fetch, v1.6)
  if (params.wiseData && typeof params.wiseData.venta === 'number') {
    fuentes.push(makeRow('wise', 'Wise', 'fintech', 'api',
      null, params.wiseData.venta, true, now, { venta_pct: 0 },
      { ts_class: 'api_vivo', url: 'https://wise.com/cl/' }));
  } else {
    fuentes.push(makeRow('wise', 'Wise', 'fintech', 'api', null, null, false, null, { venta_pct: 0 },
      { url: 'https://wise.com/cl/' }));
  }

  // 2-3. dolarapi compra + venta (2 filas separadas) — price_ts = fechaActualizacion declarada
  if (params.dolarMercado) {
    fuentes.push(makeRow('dolarapi_compra', 'dolarAPI Compra', 'mercado', 'api',
      params.dolarMercado.compra, null, true, params.dolarMercado.fecha, { venta_pct: 0 }));
    fuentes.push(makeRow('dolarapi_venta', 'dolarAPI Venta', 'mercado', 'api',
      null, params.dolarMercado.venta, true, params.dolarMercado.fecha, { venta_pct: 0 }));
  } else {
    fuentes.push(makeRow('dolarapi_compra', 'dolarAPI Compra', 'mercado', 'api', null, null, false, null, { venta_pct: 0 }));
    fuentes.push(makeRow('dolarapi_venta',  'dolarAPI Venta',  'mercado', 'api', null, null, false, null, { venta_pct: 0 }));
  }

  // 4. Buda USDC — taker_fee dinamico; ticker en vivo → api_vivo (v1.6)
  if (params.budaData) {
    fuentes.push(makeRow('buda_usdc', 'Buda USDC', 'cripto', 'api',
      params.budaData.compra, params.budaData.venta, true, now,
      { venta_pct: params.budaUsdcFee != null ? params.budaUsdcFee : null },
      { ts_class: 'api_vivo', url: 'https://www.buda.com/chile' }));
  } else {
    fuentes.push(makeRow('buda_usdc', 'Buda USDC', 'cripto', 'api', null, null, false, null,
      { venta_pct: params.budaUsdcFee != null ? params.budaUsdcFee : null },
      { url: 'https://www.buda.com/chile' }));
  }

  // 5. Buda USDT — taker_fee dinamico; ticker en vivo → api_vivo (v1.6)
  if (params.budaUsdtData) {
    fuentes.push(makeRow('buda_usdt', 'Buda USDT', 'cripto', 'api',
      params.budaUsdtData.compra, params.budaUsdtData.venta, true, now,
      { venta_pct: params.budaUsdtFee != null ? params.budaUsdtFee : null },
      { ts_class: 'api_vivo', url: 'https://www.buda.com/chile' }));
  } else {
    fuentes.push(makeRow('buda_usdt', 'Buda USDT', 'cripto', 'api', null, null, false, null,
      { venta_pct: params.budaUsdtFee != null ? params.budaUsdtFee : null },
      { url: 'https://www.buda.com/chile' }));
  }

  // 6. Guinazu — v1.6: selección direccional entre sucursales (no "menor venta").
  //    Endpoint en tiempo real de su web sin ts declarado → api_vivo (price_ts = fetch).
  var guinazuSel = seleccionarCandidatoCasa(
    params.guinazuData && params.guinazuData.candidatos, refIntradia, Date.parse(now));
  if (guinazuSel.descartes.length > 0) {
    console.warn('guinazu descartes: ' + guinazuSel.descartes.join(' · '));
  }
  if (guinazuSel.elegido) {
    fuentes.push(makeRow('guinazu', 'Guinazu', 'casa_cambio', 'api',
      guinazuSel.elegido.compra, guinazuSel.elegido.venta, true, now, { venta_pct: 0 },
      { ts_class: 'api_vivo', sucursal: guinazuSel.elegido.sucursal, url: guinazuSel.elegido.url }));
  } else {
    fuentes.push(makeRow('guinazu', 'Guinazu', 'casa_cambio', 'api', null, null, false, null,
      { venta_pct: 0 }, { url: 'https://www.guinazu.cl' }));
  }

  // v1.6: Cambios Suiza ELIMINADA (origen muerto HTTP 521, recon F22).
  // AFEX y Cambios Chile ELIMINADAS (sin precio público scrapeable; el Sheet
  // manual jamás se llenó — cambioschile.cl es un dominio en venta).

  // 7. Cambio Costero — v1.6: direccional intradía; sin ts declarado ni derivable
  //    → ts_class sin_ts (el front lo lista como "referencial", no compite en ranking)
  var costeroData = params.costeroData;
  var costeroVal = costeroData ? validarCasaDireccional(costeroData.compra, costeroData.venta, refIntradia) : null;
  if (costeroData && costeroVal.ok) {
    fuentes.push(makeRow('cambio_costero', 'Cambio Costero', 'casa_cambio', 'llm',
      costeroData.compra, costeroData.venta, true, null, { venta_pct: 0 },
      { ts_class: 'sin_ts', sucursal: 'Viña del Mar', url: 'https://www.ccostero.cl' }));
  } else {
    if (costeroVal && !costeroVal.ok) console.warn('cambio_costero rechazada: ' + costeroVal.motivo);
    fuentes.push(makeRow('cambio_costero', 'Cambio Costero', 'casa_cambio', 'llm', null, null, false, null,
      { venta_pct: 0 }, { url: 'https://www.ccostero.cl' }));
  }

  // 8. Gamaex (gamaex.cl, Providencia) — v1.6 NUEVA. last_updated ISO por divisa
  //    (mejor price_ts del comparador) → ts_class declarado; fallback tabla sin ts.
  var gamaexData = params.gamaexData;
  var gamaexVal = gamaexData ? validarCasaDireccional(gamaexData.compra, gamaexData.venta, refIntradia) : null;
  if (gamaexData && gamaexVal.ok) {
    fuentes.push(makeRow('gamaex', 'Gamaex', 'casa_cambio', 'api_rest',
      gamaexData.compra, gamaexData.venta, true, gamaexData.fecha || null, { venta_pct: 0 },
      { ts_class: gamaexData.fecha ? 'declarado' : 'sin_ts', sucursal: 'Providencia', url: 'https://www.gamaex.cl/' }));
  } else {
    if (gamaexVal && !gamaexVal.ok) console.warn('gamaex rechazada: ' + gamaexVal.motivo);
    fuentes.push(makeRow('gamaex', 'Gamaex', 'casa_cambio', 'api_rest', null, null, false, null,
      { venta_pct: 0 }, { url: 'https://www.gamaex.cl/' }));
  }

  // 9. Cambios Orion (cambiosorion.cl, Stgo Centro) — v1.6 NUEVA. API JSON de su web
  //    sin ts en el endpoint → api_vivo (price_ts = hora del fetch).
  var orionData = params.orionData;
  var orionVal = orionData ? validarCasaDireccional(orionData.compra, orionData.venta, refIntradia) : null;
  if (orionData && orionVal.ok) {
    fuentes.push(makeRow('cambios_orion', 'Cambios Orion', 'casa_cambio', 'api_rest',
      orionData.compra, orionData.venta, true, now, { venta_pct: 0 },
      { ts_class: 'api_vivo', sucursal: 'Agustinas 1035, Santiago Centro', url: 'https://cambiosorion.cl/' }));
  } else {
    if (orionVal && !orionVal.ok) console.warn('cambios_orion rechazada: ' + orionVal.motivo);
    fuentes.push(makeRow('cambios_orion', 'Cambios Orion', 'casa_cambio', 'api_rest', null, null, false, null,
      { venta_pct: 0 }, { url: 'https://cambiosorion.cl/' }));
  }

  // 10-12. Bancos (estimado x multiplicador) — calculados ahora → price_ts null
  var bancosRows = estimarBancos(obs, params.multiplicador);
  for (var i = 0; i < bancosRows.length; i++) {
    var b = bancosRows[i];
    fuentes.push(makeRow(b.id, b.nombre, b.tipo, b.metodo, b.compra, b.venta, b.ok, null, { venta_pct: 0 }));
  }

  // 13. CoinGecko (stablecoin mid USDC/USDT/DAI) — precio en vivo → api_vivo (v1.6)
  if (params.coinGeckoData) {
    fuentes.push(makeRow('coingecko', 'CoinGecko ' + params.coinGeckoData.coinUsed, 'cripto', 'api_rest',
      null, params.coinGeckoData.mid, true, now, { venta_pct: 0 },
      { ts_class: 'api_vivo', url: 'https://www.coingecko.com/es/monedas/usd-coin' }));
  } else {
    fuentes.push(makeRow('coingecko', 'CoinGecko USDC', 'cripto', 'api_rest',
      null, null, false, null, { venta_pct: 0 }, { url: 'https://www.coingecko.com/es/monedas/usd-coin' }));
  }

  // 14. Cambios Santiago (cstgo.cl) — v1.6: Firebase REST (mismo feed "tiempo real"
  //     de su web) + validación direccional. api_vivo → price_ts = hora del fetch.
  var cstgoData = params.cambiosSantiagoData;
  var cstgoVal = cstgoData ? validarCasaDireccional(cstgoData.compra, cstgoData.venta, refIntradia) : null;
  if (cstgoData && cstgoVal.ok) {
    fuentes.push(makeRow('cambios_santiago', 'Cambios Santiago', 'casa_cambio', 'api_rest',
      cstgoData.compra, cstgoData.venta, true, now, { venta_pct: 0 },
      { ts_class: 'api_vivo', sucursal: 'Pedro de Valdivia 29, Providencia', url: 'https://cstgo.cl/' }));
  } else {
    if (cstgoVal && !cstgoVal.ok) console.warn('cambios_santiago rechazada: ' + cstgoVal.motivo);
    fuentes.push(makeRow('cambios_santiago', 'Cambios Santiago', 'casa_cambio', 'api_rest',
      null, null, false, null, { venta_pct: 0 }, { url: 'https://cstgo.cl/' }));
  }

  // 15. Brollano — v1.6: selección frescura+direccional entre 4 sucursales.
  //     price_ts = og:updated_time declarado de la página elegida
  var brollanoSel = seleccionarCandidatoCasa(
    params.brollanoData && params.brollanoData.candidatos, refIntradia, Date.parse(now));
  if (brollanoSel.descartes.length > 0) {
    console.warn('brollano descartes: ' + brollanoSel.descartes.join(' · '));
  }
  if (brollanoSel.elegido) {
    fuentes.push(makeRow('brollano', 'Brollano', 'casa_cambio', 'scraping_html',
      brollanoSel.elegido.compra, brollanoSel.elegido.venta, true,
      brollanoSel.elegido.fecha, { venta_pct: 0 },
      { ts_class: 'declarado', sucursal: brollanoSel.elegido.sucursal, url: brollanoSel.elegido.url }));
  } else {
    fuentes.push(makeRow('brollano', 'Brollano', 'casa_cambio', 'scraping_html',
      null, null, false, null, { venta_pct: 0 }, { url: 'https://brollano.cl/index.php/precios/precios-providencia/' }));
  }

  // 16. moreexchange — v1.6 (BROW-01..05): fila del pipeline browser (GH Actions +
  //     Playwright → KV casas_browser). Gate de frescura desde scraped_at (nunca
  //     now) + direccional. Fallo/stale/ausencia → ok:false aislado.
  //     fuentes.length === 16 siempre (15 worker-side + 1 browser-side).
  var MX_URL = 'https://www.moreexchange.cl/tipo-de-cambio-de-divisas-more-exchange';
  var mxRow = null;
  var cb = params.casasBrowser;
  if (cb && Array.isArray(cb.fuentes) && cb.scraped_at) {
    var scrapedMs = Date.parse(cb.scraped_at);
    var nowMs2 = Date.parse(now);
    if (!isNaN(scrapedMs) && (nowMs2 - scrapedMs) < BROWSER_MAX_AGE_MS) {
      for (var mi = 0; mi < cb.fuentes.length; mi++) {
        if (cb.fuentes[mi] && cb.fuentes[mi].id === 'moreexchange') { mxRow = cb.fuentes[mi]; break; }
      }
      if (mxRow) {
        var mxVal = validarCasaDireccional(mxRow.compra, mxRow.venta, refIntradia);
        if (!mxVal.ok) {
          console.warn('moreexchange rechazada: ' + mxVal.motivo);
          mxRow = null;
        }
      }
    } else {
      console.warn('casas_browser stale (scraped_at=' + cb.scraped_at + ') — moreexchange ok:false');
    }
  }
  if (mxRow) {
    fuentes.push(makeRow('moreexchange', 'More Exchange', 'casa_cambio', 'browser',
      mxRow.compra, mxRow.venta, true, cb.scraped_at, { venta_pct: 0 },
      { ts_class: 'derivado', sucursal: 'San Sebastián 2814, Las Condes', url: mxRow.url || MX_URL }));
  } else {
    fuentes.push(makeRow('moreexchange', 'More Exchange', 'casa_cambio', 'browser',
      null, null, false, null, { venta_pct: 0 }, { url: MX_URL }));
  }

  return {
    updated: now,
    dolar_observado: obs,
    fuentes: fuentes
  };
}

/**
 * R4 — Merge-preserve del snapshot dolar_casas.
 * Pura (sin I/O), testeable.
 *
 * Reglas:
 *  1. Si una fuente viene ok:false y el snapshot previo la tenía ok:true con
 *     updated < 48h → se conserva la fila anterior COMPLETA (con su updated
 *     original — NO se re-estampa). Nunca 16×ok:false pisando datos buenos.
 *  2. Toda fila (nueva o conservada) cuyo timestamp más honesto — price_ts si
 *     la fuente lo declara, si no updated — supere 48h → ok:false. El front
 *     no debe rankear datos >48h (caso Brollano: página congelada 23 días).
 */
var CASAS_MAX_AGE_MS = 48 * 60 * 60 * 1000;
// v1.6: umbral propio del pipeline browser (4 runs/día L-V → 36h cubre la noche
// y el lunes temprano; el fin de semana la fila cae a ok:false, honesto)
var BROWSER_MAX_AGE_MS = 36 * 60 * 60 * 1000;

function mergeDolarCasas(nuevo, prev, nowMs) {
  var prevById = {};
  if (prev && Array.isArray(prev.fuentes)) {
    for (var i = 0; i < prev.fuentes.length; i++) {
      var p = prev.fuentes[i];
      if (p && p.id) prevById[p.id] = p;
    }
  }
  var fuentes = nuevo.fuentes.map(function(f) {
    var row = f;
    if (f.ok === false && prevById[f.id] && prevById[f.id].ok === true) {
      var prevRow = prevById[f.id];
      var prevTs = Date.parse(prevRow.updated);
      if (!isNaN(prevTs) && (nowMs - prevTs) < CASAS_MAX_AGE_MS) {
        row = prevRow; // conserva fila previa con su updated original
      }
    }
    if (row.ok === true) {
      var ts = Date.parse(row.price_ts || row.updated);
      if (isNaN(ts) || (nowMs - ts) >= CASAS_MAX_AGE_MS) {
        row = Object.assign({}, row, { ok: false });
      }
    }
    return row;
  });
  return {
    updated: nuevo.updated,
    dolar_observado: nuevo.dolar_observado,
    fuentes: fuentes
  };
}

// ─── v1.6 Validación direccional de casas (STRAT-02, Fase 23) ────────────────
/**
 * Una casa de cambio NO vende USD bajo el interbancario del momento (vendería
 * bajo costo) ni compra sobre él (compraría a pérdida). La banda ±15% del
 * observado D-1 es demasiado laxa (caso Guinazu Viña 867/900 con interbancario
 * 935 intradía: pasaba el filtro estando −3,8% bajo costo). Bandas calibradas
 * con los 9 casos reales del recon Fase 22 (RECON-CASAS.md §5).
 */
var CASA_VENTA_MIN_PCT = 0.995;   // venta ≥ interbancario − 0,5%
var CASA_VENTA_MAX_PCT = 1.06;    // venta ≤ interbancario + 6%
var CASA_COMPRA_MIN_PCT = 0.94;   // compra ≥ interbancario − 6%
var CASA_COMPRA_MAX_PCT = 1.005;  // compra ≤ interbancario + 0,5%

/**
 * Referencia intradía para validar pizarras de casas.
 * Primario: promedio compra/venta de dolarapi del MISMO ciclo cron.
 * Fallback: observado BCCh (D-1 hábil) + 1% (aprox. del drift intradía típico).
 * Retorna { valor, fuente } o null si no hay ninguna referencia utilizable.
 */
function referenciaIntradia(dolarMercado, obsVal) {
  if (dolarMercado
      && typeof dolarMercado.compra === 'number' && dolarMercado.compra > 0
      && typeof dolarMercado.venta === 'number' && dolarMercado.venta > 0) {
    return { valor: (dolarMercado.compra + dolarMercado.venta) / 2, fuente: 'dolarapi' };
  }
  if (typeof obsVal === 'number' && obsVal > 0) {
    return { valor: obsVal * 1.01, fuente: 'observado+1%' };
  }
  return null;
}

/**
 * Valida el par compra/venta de una casa contra la referencia intradía.
 * ref = objeto de referenciaIntradia() o null.
 * Retorna { ok, motivo } — motivo null cuando ok.
 * Sin referencia NO se puede afirmar plausibilidad → ok:false (honesto).
 */
function validarCasaDireccional(compra, venta, ref) {
  if (!ref || typeof ref.valor !== 'number' || ref.valor <= 0) {
    return { ok: false, motivo: 'sin_referencia_intradia' };
  }
  if (typeof compra !== 'number' || typeof venta !== 'number' || compra <= 0 || venta <= 0) {
    return { ok: false, motivo: 'compra_venta_no_numericos' };
  }
  if (compra >= venta) {
    return { ok: false, motivo: 'compra>=venta' };
  }
  var r = ref.valor;
  if (venta < r * CASA_VENTA_MIN_PCT) {
    return { ok: false, motivo: 'venta_bajo_interbancario (' + venta + ' < ' + Math.round(r * CASA_VENTA_MIN_PCT * 100) / 100 + ')' };
  }
  if (venta > r * CASA_VENTA_MAX_PCT) {
    return { ok: false, motivo: 'venta_sobre_banda (' + venta + ' > ' + Math.round(r * CASA_VENTA_MAX_PCT * 100) / 100 + ')' };
  }
  if (compra > r * CASA_COMPRA_MAX_PCT) {
    return { ok: false, motivo: 'compra_sobre_interbancario (' + compra + ' > ' + Math.round(r * CASA_COMPRA_MAX_PCT * 100) / 100 + ')' };
  }
  if (compra < r * CASA_COMPRA_MIN_PCT) {
    return { ok: false, motivo: 'compra_bajo_banda (' + compra + ' < ' + Math.round(r * CASA_COMPRA_MIN_PCT * 100) / 100 + ')' };
  }
  return { ok: true, motivo: null };
}

/**
 * v1.6 — Selección del mejor candidato entre sucursales de una casa.
 * candidatos: [{ compra, venta, fecha?, sucursal?, url? }]
 * Filtra por validación direccional + frescura (fecha, si existe, < maxAgeMs).
 * Orden: fecha más reciente primero (si hay fechas), luego menor venta.
 * Retorna { elegido, descartes: ['sucursal: motivo', ...] } — elegido null si ninguno.
 */
function seleccionarCandidatoCasa(candidatos, ref, nowMs, maxAgeMs) {
  var age = (typeof maxAgeMs === 'number') ? maxAgeMs : CASAS_MAX_AGE_MS;
  var validos = [];
  var descartes = [];
  if (!Array.isArray(candidatos)) return { elegido: null, descartes: ['sin_candidatos'] };
  for (var i = 0; i < candidatos.length; i++) {
    var c = candidatos[i];
    var tag = (c && c.sucursal) ? c.sucursal : ('#' + i);
    if (!c) { descartes.push(tag + ': null'); continue; }
    var val = validarCasaDireccional(c.compra, c.venta, ref);
    if (!val.ok) { descartes.push(tag + ': ' + val.motivo); continue; }
    if (c.fecha) {
      var ts = Date.parse(c.fecha);
      if (isNaN(ts)) { descartes.push(tag + ': fecha_invalida'); continue; }
      if ((nowMs - ts) >= age) { descartes.push(tag + ': fecha_vieja (' + c.fecha + ')'); continue; }
    }
    validos.push(c);
  }
  if (validos.length === 0) return { elegido: null, descartes: descartes };
  validos.sort(function(a, b) {
    var ta = a.fecha ? Date.parse(a.fecha) : 0;
    var tb = b.fecha ? Date.parse(b.fecha) : 0;
    if (ta !== tb) return tb - ta;        // más fresco primero
    return a.venta - b.venta;             // luego menor venta (ya validada)
  });
  return { elegido: validos[0], descartes: descartes };
}

// ─── Health enriquecido + anti alert-fatigue (R6/CRON-04) ────────────────────

/**
 * Tier de cada fuente según su posición en el fallback chain del indicador.
 * primary = fuente oficial preferida; emergency = mindicador (último recurso);
 * hardcoded = valor congelado en código; manual = override del Sheet.
 */
var SOURCE_TIERS = {
  uf:            { cmf: 'primary', bcch: 'secondary', mindicador: 'emergency' },
  utm:           { cmf: 'primary', sii: 'secondary', mindicador: 'emergency' },
  dolar:         { cmf: 'primary', bcch: 'secondary', mindicador: 'emergency' },
  euro:          { cmf: 'primary', bcch: 'secondary', mindicador: 'emergency' },
  ipc:           { cmf: 'primary', bcch: 'secondary', mindicador: 'emergency' },
  tpm:           { bcch: 'primary', mindicador: 'emergency' },
  sueldo_minimo: { mindicador: 'primary', config: 'manual', hardcoded: 'hardcoded' }
};

function sourceTier(nombre, source) {
  if (!source || source === 'none') return 'none';
  if (source.indexOf(':invalid') !== -1) return 'invalid';
  var m = SOURCE_TIERS[nombre];
  return (m && m[source]) || 'none';
}

/**
 * R6 — Contador de fallas consecutivas por fuente (anti alert-fatigue).
 * counters es el objeto persistido en KV 'failure_counters'. Muta in-place.
 * Alerta al cruzar el umbral (default 2ª falla consecutiva) y después máx
 * 1 cada 24h. Retorna true si corresponde alertar AHORA.
 */
function shouldAlertFailure(counters, key, nowMs, threshold) {
  threshold = threshold || 2;
  var c = counters[key] || { count: 0, last_alert: null };
  c.count += 1;
  counters[key] = c;
  var alertNow = false;
  if (c.count === threshold) {
    alertNow = true;
  } else if (c.count > threshold) {
    var last = c.last_alert ? Date.parse(c.last_alert) : 0;
    if (isNaN(last)) last = 0;
    if (nowMs - last >= 24 * 60 * 60 * 1000) alertNow = true;
  }
  if (alertNow) c.last_alert = new Date(nowMs).toISOString();
  return alertNow;
}

function clearFailure(counters, key) {
  if (counters[key]) delete counters[key];
}

// ─── Alertas webhook ─────────────────────────────────────────────────────────

async function sendAlert(env, message, urgent) {
  var webhookUrl = env.ALERT_WEBHOOK_URL;
  if (!webhookUrl) {
    // Sin webhook la alerta era un no-op 100% silencioso — al menos dejarla
    // visible en wrangler tail / logs del dashboard
    console.warn('ALERT (ALERT_WEBHOOK_URL no configurado, solo log): ' + (urgent ? '[URGENTE] ' : '') + message);
    return;
  }

  var emoji = urgent ? '🔴' : '⚠️';
  var fullMsg = emoji + ' dolaruf.cl — ' + message;

  try {
    var body, contentType;
    if (webhookUrl.includes('discord.com')) {
      body = JSON.stringify({ content: fullMsg });
      contentType = 'application/json';
    } else if (webhookUrl.includes('slack.com') || webhookUrl.includes('hooks.slack')) {
      body = JSON.stringify({ text: fullMsg });
      contentType = 'application/json';
    } else {
      body = fullMsg;
      contentType = 'text/plain';
    }

    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body: body
    });
  } catch (e) {
    console.error('sendAlert error: ' + e.message);
  }
}

// ─── dolarapi.com (compra/venta real del mercado) ────────────────────────────

/**
 * Fetch USD buy/sell from cl.dolarapi.com (public, no auth).
 * Returns { compra, venta, fecha } or null.
 * Non-critical: if it fails, homepage falls back to static spreads.
 */
async function fetchDolarMercado(dolarObservado) {
  try {
    var res = await fetchTimeout('https://cl.dolarapi.com/v1/cotizaciones/usd', {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 8000);
    if (!res.ok) {
      console.error('dolarapi.com → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    var compra = data.compra;
    var venta = data.venta;

    if (typeof compra !== 'number' || typeof venta !== 'number') {
      console.error('dolarapi.com → compra/venta no son numeros');
      return null;
    }

    // Validacion: compra < venta
    if (compra >= venta) {
      console.error('dolarapi.com → compra >= venta (' + compra + ' >= ' + venta + ')');
      return null;
    }

    // Validacion: ambos dentro de ±10% del dolar observado
    if (dolarObservado) {
      var minValid = dolarObservado * 0.9;
      var maxValid = dolarObservado * 1.1;
      if (compra < minValid || compra > maxValid || venta < minValid || venta > maxValid) {
        console.error('dolarapi.com → valores fuera de rango ±10% del observado (' + dolarObservado + '): compra=' + compra + ' venta=' + venta);
        return null;
      }
    }

    return {
      compra: compra,
      venta: venta,
      ultimoCierre: typeof data.ultimoCierre === 'number' ? data.ultimoCierre : null,
      fecha: data.fechaActualizacion || new Date().toISOString()
    };
  } catch (e) {
    console.error('dolarapi.com → ' + e.message);
    return null;
  }
}

/**
 * Fetch USD→CLP rate from Wise (public estimate endpoint, no auth).
 * paymentOptions[0] is BANK_TRANSFER (base rate post-fee).
 * Returns { venta, fecha } or null. Non-critical.
 */
async function fetchWise(dolarObservado) {
  try {
    var res = await fetchTimeout('https://api.wise.com/v3/quotes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot'
      },
      // V11: cotizar la dirección del caso de uso real del comparador — COMPRAR
      // 1.000 USD pagando CLP (sourceAmount = CLP necesarios, fee incluido).
      // Antes cotizaba USD→CLP (vender USD): el fee se restaba y Wise aparecía
      // ~2,6% bajo el mercado, ganando el ranking con un precio irreal.
      body: JSON.stringify({
        sourceCurrency: 'CLP',
        targetCurrency: 'USD',
        targetAmount: 1000,
        profile: null
      })
    }, 8000);
    if (!res.ok) {
      console.error('wise → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    var opts = data && data.paymentOptions;
    if (!opts || !opts.length) {
      console.error('wise → paymentOptions vacío');
      return null;
    }
    // OQ-3: fuera de horario bancario, opts[0] puede estar disabled.
    // Buscar primera option no-disabled con targetAmount/sourceAmount numéricos.
    // Elegir la opción MÁS BARATA disponible (menor CLP por los mismos USD):
    // los payIn difieren en fee y el usuario racional usa el más conveniente.
    var opt = null;
    for (var i = 0; i < opts.length; i++) {
      if (!opts[i].disabled
          && typeof opts[i].targetAmount === 'number'
          && typeof opts[i].sourceAmount === 'number'
          && opts[i].targetAmount > 0) {
        if (!opt || opts[i].sourceAmount < opt.sourceAmount) opt = opts[i];
      }
    }
    if (!opt) {
      console.error('wise → ninguna paymentOption disponible (todas disabled o sin amounts)');
      return null;
    }
    // venta = CLP pagados por cada USD recibido (fee de Wise incluido)
    var venta = opt.sourceAmount / opt.targetAmount;
    // Sanity range (reutiliza VALIDATION_RANGES.dolar)
    var range = VALIDATION_RANGES.dolar;
    if (venta < range.min || venta > range.max) {
      console.error('wise → rate fuera de rango [' + range.min + ',' + range.max + ']: ' + venta);
      return null;
    }
    // ±10% vs observado (solo si disponible)
    if (dolarObservado) {
      if (venta < dolarObservado * 0.9 || venta > dolarObservado * 1.1) {
        console.error('wise → rate fuera de ±10% del observado (' + dolarObservado + '): ' + venta);
        return null;
      }
    }
    return {
      venta: Math.round(venta * 100) / 100,
      fecha: new Date().toISOString()
    };
  } catch (e) {
    console.error('wise → ' + e.message);
    return null;
  }
}

/**
 * Lee taker_fee dinamico de api.buda.com para un mercado (USDC-CLP, USDT-CLP).
 * Retorna Number (pct como 0.5) o null si API falla. NO hardcodear fallback numerico.
 */
async function fetchBudaFee(market) {
  try {
    var res = await fetchTimeout('https://api.buda.com/v2/markets/' + market, {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 5000);
    if (!res.ok) {
      console.error('buda fee ' + market + ' → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    var takerFee = data && data.market && data.market.taker_fee;
    // Buda devuelve fraccion decimal (ej: 0.005 = 0.5%) — convertir a porcentaje para makeRow
    var parsed = parseFloat(takerFee) * 100;
    if (isNaN(parsed) || parsed < 0 || parsed > 5) {
      console.error('buda fee ' + market + ' → taker_fee invalido: ' + takerFee);
      return null;
    }
    return parsed;  // ej: 0.5 — listo para makeRow que usa (1 + venta_pct/100)
  } catch (e) {
    console.error('buda fee ' + market + ' → ' + e.message);
    return null;
  }
}

/**
 * Fetch USDC/CLP bid/ask from Buda.com (public, no auth, 120 req/min).
 * USDC ≈ 1:1 USD, so this is a real-market proxy for USD buy/sell.
 * Returns { compra, venta, fecha } or null.
 */
async function fetchBudaUSDC(dolarObservado) {
  try {
    var res = await fetchTimeout('https://www.buda.com/api/v2/markets/usdc-clp/ticker', {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 8000);
    if (!res.ok) {
      console.error('buda.com → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    var ticker = data && data.ticker;
    if (!ticker) {
      console.error('buda.com → sin ticker en respuesta');
      return null;
    }

    // max_bid = mejor precio de compra, min_ask = mejor precio de venta
    var compra = parseFloat(ticker.max_bid && ticker.max_bid[0]);
    var venta = parseFloat(ticker.min_ask && ticker.min_ask[0]);

    if (isNaN(compra) || isNaN(venta)) {
      console.error('buda.com → bid/ask no son numeros');
      return null;
    }

    if (compra >= venta) {
      console.error('buda.com → compra >= venta (' + compra + ' >= ' + venta + ')');
      return null;
    }

    // Validacion: ambos dentro de ±10% del dolar observado
    if (dolarObservado) {
      var minValid = dolarObservado * 0.9;
      var maxValid = dolarObservado * 1.1;
      if (compra < minValid || compra > maxValid || venta < minValid || venta > maxValid) {
        console.error('buda.com → valores fuera de rango ±10% del observado (' + dolarObservado + '): compra=' + compra + ' venta=' + venta);
        return null;
      }
    }

    return {
      compra: Math.round(compra * 100) / 100,
      venta: Math.round(venta * 100) / 100,
      fecha: new Date().toISOString()
    };
  } catch (e) {
    console.error('buda.com → ' + e.message);
    return null;
  }
}

// ─── Buda USDT/CLP (mercado mas liquido, proxy USD) ──────────────────────────

/**
 * Fetch USDT/CLP bid/ask from Buda.com (public, no auth).
 * USDT ≈ 1:1 USD, mercado mas liquido que USDC en Buda.
 * Returns { compra, venta, volumen, fecha } or null.
 */
async function fetchBudaUSDT(dolarObservado) {
  try {
    var res = await fetchTimeout('https://www.buda.com/api/v2/markets/usdt-clp/ticker', {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 8000);
    if (!res.ok) {
      console.error('buda.com USDT → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    var ticker = data && data.ticker;
    if (!ticker) {
      console.error('buda.com USDT → sin ticker en respuesta');
      return null;
    }

    var compra = parseFloat(ticker.max_bid && ticker.max_bid[0]);
    var venta = parseFloat(ticker.min_ask && ticker.min_ask[0]);

    if (isNaN(compra) || isNaN(venta)) {
      console.error('buda.com USDT → bid/ask no son numeros');
      return null;
    }

    if (compra >= venta) {
      console.error('buda.com USDT → compra >= venta (' + compra + ' >= ' + venta + ')');
      return null;
    }

    if (dolarObservado) {
      var minValid = dolarObservado * 0.9;
      var maxValid = dolarObservado * 1.1;
      if (compra < minValid || compra > maxValid || venta < minValid || venta > maxValid) {
        console.error('buda.com USDT → valores fuera de rango ±10% del observado (' + dolarObservado + '): compra=' + compra + ' venta=' + venta);
        return null;
      }
    }

    var volumen = ticker.volume ? parseFloat(ticker.volume[0]) : 0;

    return {
      compra: Math.round(compra * 100) / 100,
      venta: Math.round(venta * 100) / 100,
      volumen: Math.round(volumen),
      fecha: new Date().toISOString()
    };
  } catch (e) {
    console.error('buda.com USDT → ' + e.message);
    return null;
  }
}

// ─── CoinGecko stablecoins (precio mid USDC/USDT/DAI en CLP) ─────────────────

/**
 * Fetch stablecoin price from CoinGecko public API (no auth needed).
 * Tries USDC → USDT → DAI in order; uses first valid clp price as mid.
 * Validates ±10% against dolarObservado. Returns { mid, coinUsed, fecha } or null.
 */
async function fetchCoinGecko(dolarObservado) {
  try {
    // V13: diagnóstico 2026-07-16 — el endpoint responde 200 desde curl local;
    // la falla es del lado Worker (CoinGecko rate-limita/bloquea IPs egress de
    // Workers → 403/429). v1.6 recon F22: el bloqueo es INTERMITENTE (falló a
    // las 20:01, funcionó a las 22:42) → 3 intentos internos con jitter
    // (además del fetchRetry externo) para pescar una ventana buena.
    var res = null;
    for (var intento = 1; intento <= 3; intento++) {
      res = await fetchTimeout(
        'https://api.coingecko.com/api/v3/simple/price?ids=usd-coin,tether,dai&vs_currencies=clp',
        { headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' } },
        8000
      );
      if (res.ok) break;
      var retryAfter = res.headers.get('Retry-After');
      var bodySnippet = '';
      try { bodySnippet = (await res.text()).substring(0, 200); } catch (te) { /* noop */ }
      console.error('coingecko intento ' + intento + '/3 → HTTP ' + res.status +
        (retryAfter ? ' Retry-After=' + retryAfter : '') +
        (bodySnippet ? ' body=' + bodySnippet : ''));
      if (intento < 3) {
        await new Promise(function(r) { setTimeout(r, intento * (400 + Math.floor(Math.random() * 800))); });
      }
    }
    if (!res || !res.ok) return null;
    var data = await res.json();
    var candidates = [
      { id: 'usd-coin', label: 'USDC' },
      { id: 'tether',   label: 'USDT' },
      { id: 'dai',      label: 'DAI'  }
    ];
    var mid = null;
    var coinUsed = null;
    for (var i = 0; i < candidates.length; i++) {
      var entry = data[candidates[i].id];
      if (entry && typeof entry.clp === 'number') {
        mid = entry.clp;
        coinUsed = candidates[i].label;
        break;
      }
    }
    if (mid === null || mid <= 0) {
      console.error('coingecko → ninguna stablecoin disponible');
      return null;
    }
    if (dolarObservado && (mid < dolarObservado * 0.9 || mid > dolarObservado * 1.1)) {
      console.error('coingecko → mid fuera de rango ±10% del observado (' + dolarObservado + '): mid=' + mid);
      return null;
    }
    // Absolute fallback: reject absurd values even when dolarObservado is unavailable
    if (!dolarObservado && (mid < 100 || mid > 10000)) {
      console.error('coingecko → mid fuera de rango absoluto (100-10000): mid=' + mid);
      return null;
    }
    return { mid: Math.round(mid * 100) / 100, coinUsed: coinUsed, fecha: new Date().toISOString() };
  } catch (e) {
    console.error('coingecko → ' + e.message);
    return null;
  }
}

// ─── Casas de cambio (scraping) ──────────────────────────────────────────────

/**
 * Fetch USD compra/venta from Guinazu via their public WP REST API.
 * Itera sucursales 1..4 en paralelo y elige la de menor `venta` entre las validas.
 * sucursal=5 se omite (retorna CLP=1, boundary sin datos).
 * Returns { compra, venta, nombre, url, fecha } or null.
 */
/**
 * v1.6 (Fase 24): mapeo sucursal → nombre y página verificado en recon Fase 22.
 * La selección "menor venta" premiaba pizarras abandonadas (Viña 867/900 con casi
 * todas las divisas en 0/0 ganaba el ranking). Ahora el fetch retorna TODOS los
 * candidatos con señal de pizarra-viva y la selección la hace buildDolarCasas
 * con la validación direccional intradía (seleccionarCandidatoCasa).
 */
var GUINAZU_SUCURSALES = {
  1: { nombre: 'El Bosque, Las Condes', url: 'https://www.guinazu.cl/sucursales-guinazu/sucursal-el-bosque/' },
  2: { nombre: 'Bandera, Santiago Centro', url: 'https://www.guinazu.cl/sucursales-guinazu/sucursal-bandera/' },
  3: { nombre: 'Antofagasta', url: 'https://www.guinazu.cl/sucursales-guinazu/sucursal-antofagasta/' },
  4: { nombre: 'Viña del Mar', url: 'https://www.guinazu.cl/sucursales-guinazu/sucursal-vina-del-mar/' }
};

async function fetchGuinazu(dolarObservado) {
  try {
    var sucursales = [1, 2, 3, 4];
    var resultados = await Promise.allSettled(sucursales.map(function(n) {
      return fetchTimeout(
        'https://www.guinazu.cl/wp-json/guinazu/v1/rates?sucursal=' + n,
        { headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' } },
        12000
      ).then(function(res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json().then(function(data) { return { sucursal: n, data: data }; });
      });
    }));

    var candidatos = [];
    for (var i = 0; i < resultados.length; i++) {
      var r = resultados[i];
      if (r.status !== 'fulfilled') {
        console.error('guinazu sucursal=' + sucursales[i] + ' → ' + (r.reason && r.reason.message ? r.reason.message : 'rejected'));
        continue;
      }
      var data = r.value.data;
      var n = r.value.sucursal;
      var rates = data && data.rates;
      if (!rates || !Array.isArray(rates)) continue;

      // Señal pizarra-viva: proporción de divisas (≠CLP) con compra y venta > 0.
      // Una sucursal abandonada publica casi todo en 0/0 (caso Viña, recon F22).
      var vivas = 0, total = 0;
      var usd = null;
      for (var j = 0; j < rates.length; j++) {
        var rt = rates[j];
        if (!rt || !rt.moneda) continue;
        if (rt.moneda.indexOf('PESO CHILENO') !== -1) continue;
        total++;
        if (typeof rt.compra === 'number' && rt.compra > 0 && typeof rt.venta === 'number' && rt.venta > 0) vivas++;
        if (rt.moneda.indexOf('DOLAR') !== -1 && rt.moneda.indexOf('USD') !== -1) usd = rt;
      }
      if (!usd || typeof usd.compra !== 'number' || typeof usd.venta !== 'number') continue;
      if (usd.compra >= usd.venta) continue;
      if (total > 0 && (vivas / total) < 0.5) {
        console.warn('guinazu sucursal=' + n + ' → pizarra abandonada (' + vivas + '/' + total + ' divisas vivas), descartada');
        continue;
      }
      if (dolarObservado) {
        var minV = dolarObservado * 0.85;
        var maxV = dolarObservado * 1.15;
        if (usd.compra < minV || usd.compra > maxV || usd.venta < minV || usd.venta > maxV) continue;
      }
      var meta = GUINAZU_SUCURSALES[n] || { nombre: 'Sucursal ' + n, url: 'https://www.guinazu.cl' };
      candidatos.push({ compra: usd.compra, venta: usd.venta, sucursal: meta.nombre, url: meta.url });
    }

    if (candidatos.length === 0) {
      console.error('guinazu → 0 sucursales con pizarra viva');
      return null;
    }
    console.log('guinazu → ' + candidatos.length + ' candidatos: '
      + candidatos.map(function(c) { return c.sucursal + ' ' + c.compra + '/' + c.venta; }).join(' · '));
    return { candidatos: candidatos };
  } catch (e) {
    console.error('guinazu → ' + e.message);
    return null;
  }
}

/**
 * Fetch USD compra/venta from Cambios Santiago (cstgo.cl).
 * v1.6 (Fase 24): el HTML dejó de servir precios server-side (tbody vacíos,
 * se llenan client-side desde Firebase RTDB — recon F22). Se consume el MISMO
 * feed "en tiempo real" de su web, públicamente legible por REST:
 *   GET https://valoreslive.firebaseio.com/USD.json
 *   → {"codigo":"USD","compra":924,"moneda":"Dolar EEUU","venta":937,...}
 * Sin timestamp declarado → api_vivo (price_ts = hora del fetch).
 * Returns { compra, venta, nombre, url, fecha } or null.
 */
async function fetchCambiosSantiago(dolarObservado) {
  try {
    var res = await fetchTimeout('https://valoreslive.firebaseio.com/USD.json', {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 10000);
    if (!res.ok) {
      console.error('cambios_santiago → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    if (!data || data.codigo !== 'USD') {
      console.error('cambios_santiago → nodo USD invalido: ' + JSON.stringify(data).slice(0, 120));
      return null;
    }
    var compra = Number(data.compra);
    var venta = Number(data.venta);
    if (!isFinite(compra) || !isFinite(venta) || compra <= 0 || venta <= 0) {
      console.error('cambios_santiago → valores no numericos (' + data.compra + '/' + data.venta + ')');
      return null;
    }
    if (compra >= venta) {
      console.error('cambios_santiago → compra >= venta (' + compra + '/' + venta + ')');
      return null;
    }
    if (dolarObservado) {
      var lo = dolarObservado * 0.85;
      var hi = dolarObservado * 1.15;
      if (compra < lo || compra > hi || venta < lo || venta > hi) {
        console.error('cambios_santiago → fuera de ±15% del observado (' + compra + '/' + venta + ')');
        return null;
      }
    }
    console.log('cambios_santiago → compra=' + compra + ' venta=' + venta + ' (firebase)');
    return { compra: compra, venta: venta, nombre: 'Cambios Santiago', url: 'https://cstgo.cl/', fecha: new Date().toISOString() };
  } catch (e) {
    console.error('cambios_santiago → ' + e.message);
    return null;
  }
}

/**
 * Fetch USD compra/venta from Brollano (brollano.cl).
 * Scraping HTML estatico — precios en <td> simples, sin JS rendering.
 * v1.6 (Fase 24): 4 páginas de precios (recon F22 halló vitacura y apoquindo).
 * Retorna TODOS los candidatos con fecha (og:updated_time por página); la
 * selección frescura+direccional la hace buildDolarCasas — antes "menor venta"
 * elegía Agustinas congelada desde el 23-jun teniendo Providencia al día.
 * Returns { candidatos: [{compra, venta, sucursal, url, fecha}] } or null.
 */
async function fetchBrollano(dolarObservado) {
  var URLS = [
    { url: 'https://brollano.cl/index.php/precios/precios-providencia/', sucursal: 'Providencia' },
    { url: 'https://brollano.cl/index.php/precios/precios-agustinas/', sucursal: 'Agustinas, Santiago Centro' },
    { url: 'https://brollano.cl/index.php/precios/precios-vitacura/', sucursal: 'Vitacura' },
    { url: 'https://brollano.cl/index.php/precios/precios-apoquindo/', sucursal: 'Rosario Sur, Las Condes' }
  ];
  var UA = { 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' };

  var resultados = await Promise.allSettled(URLS.map(function(u) {
    return fetchTimeout(u.url, { headers: UA }, 10000).then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text().then(function(html) { return { url: u.url, sucursal: u.sucursal, html: html }; });
    });
  }));

  var MESES = {
    enero:1, febrero:2, marzo:3, abril:4, mayo:5, junio:6,
    julio:7, agosto:8, septiembre:9, octubre:10, noviembre:11, diciembre:12
  };

  function parsePageTimestamp(html) {
    // Primero: og:updated_time ISO (formato que usa brollano.cl en la práctica)
    var ogMatch = html.match(/og:updated_time"\s+content="([^"]+)"/);
    if (ogMatch) {
      var d = new Date(ogMatch[1]);
      if (!isNaN(d.getTime())) return d.toISOString();
    }
    // Fallback: texto español "6 de junio de 2026 – 10:00" (Pitfall 2: (?:de\s+)? y [-–])
    var m = html.match(/(\d{1,2})\s+(?:de\s+)?([A-Za-záéíóúñ]+)\s+de\s+(\d{4})\s*[-–]\s*(\d{2}):(\d{2})/i);
    if (!m) return new Date().toISOString();
    var mes = MESES[m[2].toLowerCase()];
    if (!mes) return new Date().toISOString();
    var d2 = new Date(Date.UTC(parseInt(m[3], 10), mes - 1, parseInt(m[1], 10), parseInt(m[4], 10), parseInt(m[5], 10), 0));
    return isNaN(d2.getTime()) ? new Date().toISOString() : d2.toISOString();
  }

  function parseSucursal(url, html, dolarObservado) {
    // Aislar el bloque <tr> que contiene "D[oó]lar Americano" (Pitfall 7: D[oó]lar por encoding)
    // El bloque <tr> acota el input antes de aplicar sub-regex (mitiga ReDoS T-12-RDOS)
    var trMatch = html.match(/<tr[^>]*>[\s\S]*?D[oó]lar\s+Americano[\s\S]*?<\/tr>/i);
    if (!trMatch) {
      console.error('brollano ' + url + ' → patron Dolar Americano no encontrado');
      return null;
    }
    // Extraer números de 3-5 dígitos de <span> o <p> dentro del bloque <tr> aislado
    // (brollano.cl pone compra en <span> y venta directo en <p> — NO buscar en <td> directamente)
    var numRx = /(?:<span[^>]*>|<p[^>]*>)\s*(\d{3,5})\s*<\/(?:span|p)>/gi;
    var nums = [];
    var nm;
    while ((nm = numRx.exec(trMatch[0])) !== null) nums.push(parseInt(nm[1], 10));
    if (nums.length < 2) {
      console.error('brollano ' + url + ' → menos de 2 numeros en span/p de fila USD');
      return null;
    }
    var compra = nums[0];
    var venta = nums[1];
    if (isNaN(compra) || isNaN(venta)) {
      console.error('brollano ' + url + ' → compra/venta no son numeros');
      return null;
    }
    if (compra >= venta) {
      console.error('brollano ' + url + ' → compra >= venta (' + compra + ' >= ' + venta + ')');
      return null;
    }
    if (dolarObservado) {
      var lo = dolarObservado * 0.85;
      var hi = dolarObservado * 1.15;
      if (compra < lo || compra > hi || venta < lo || venta > hi) {
        console.error('brollano ' + url + ' → valores fuera de rango +-15% del observado');
        return null;
      }
    }
    return { compra: compra, venta: venta, url: url, fecha: parsePageTimestamp(html) };
  }

  var candidatos = [];
  for (var i = 0; i < resultados.length; i++) {
    if (resultados[i].status !== 'fulfilled') {
      console.error('brollano ' + URLS[i].url + ' → ' + (resultados[i].reason && resultados[i].reason.message ? resultados[i].reason.message : 'rejected'));
      continue;
    }
    var r = resultados[i].value;
    var parsed = parseSucursal(r.url, r.html, dolarObservado);
    if (parsed) {
      parsed.sucursal = r.sucursal;
      candidatos.push(parsed);
    }
  }

  if (candidatos.length === 0) {
    console.error('brollano → 0 sucursales parseables');
    return null;
  }
  console.log('brollano → ' + candidatos.length + ' candidatos: '
    + candidatos.map(function(c) { return c.sucursal + ' ' + c.compra + '/' + c.venta + ' (' + c.fecha + ')'; }).join(' · '));
  return { candidatos: candidatos };
}

/**
 * Fetch USD compra/venta from Cambio Costero via HTML scraping (WooCommerce).
 * Returns { compra, venta, nombre, url, fecha } or null.
 * Extraccion por regex sobre HTML server-rendered.
 */
async function fetchCambioCostero(dolarObservado) {
  try {
    var res = await fetchTimeout('https://www.ccostero.cl', {
      headers: { 'Accept': 'text/html', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 8000);
    if (!res.ok) {
      console.error('ccostero → HTTP ' + res.status);
      return null;
    }
    var html = await res.text();

    // Find USD block: title contains "USD", then extract compra (excerpt) and venta (price)
    // Pattern: ...items-title"><a...>USD</a>...items-excerpt">NNN &nbsp;</div>...Price-amount...>&#36;</span>&nbsp;NNN,00</span>
    // v1.6 (Fase 24): el sitio cambio — excerpt trae "&nbsp;" tras el numero y el
    // simbolo $ ahora viene como entidad &#36; (recon F22). Regex tolera ambas formas.
    var usdPattern = /items-title[^>]*>[^<]*<a[^>]*>USD<\/a>[\s\S]*?items-excerpt[^>]*>\s*(\d[\d.]*)(?:\s|&nbsp;)*<\/div>[\s\S]*?Price-amount[^>]*>\s*<[^>]*>(?:\$|&#36;)<\/span>(?:\s|&nbsp;)*([\d.,]+)\s*<\/span>/i;
    var match = html.match(usdPattern);
    if (!match) {
      console.error('ccostero → patron USD no encontrado en HTML');
      return null;
    }

    var compra = parseFloat(match[1].replace(/\./g, ''));
    var ventaStr = match[2].replace(/\./g, '').replace(',', '.');
    var venta = parseFloat(ventaStr);

    if (isNaN(compra) || isNaN(venta)) {
      console.error('ccostero → compra/venta no son numeros: ' + match[1] + ' / ' + match[2]);
      return null;
    }
    if (compra >= venta) {
      console.error('ccostero → compra >= venta (' + compra + ' >= ' + venta + ')');
      return null;
    }
    if (dolarObservado) {
      var minV = dolarObservado * 0.85;
      var maxV = dolarObservado * 1.15;
      if (compra < minV || compra > maxV || venta < minV || venta > maxV) {
        console.error('ccostero → valores fuera de rango ±15% del observado');
        return null;
      }
    }
    return {
      compra: compra,
      venta: Math.round(venta),
      nombre: 'Cambio Costero',
      url: 'https://www.ccostero.cl',
      fecha: new Date().toISOString()
    };
  } catch (e) {
    console.error('ccostero → ' + e.message);
    return null;
  }
}

/**
 * v1.6 (Fase 24) — Gamaex (gamaex.cl, Providencia). Hallazgo recon F22:
 * publica precios en tabla HTML + JSON Next.js embebido con `last_updated`
 * ISO POR DIVISA (el mejor price_ts del comparador). robots.txt allow-all.
 * Primario: JSON escapado \"code\":\"USD\"...\"buy\":N,\"sell\":N,
 * \"last_updated\":\"ISO\". Fallback: tabla HTML (gx-rate-buy/gx-rate-sell).
 * Returns { compra, venta, fecha|null } or null.
 */
async function fetchGamaex(dolarObservado) {
  try {
    var res = await fetchTimeout('https://www.gamaex.cl/', {
      headers: { 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 10000);
    if (!res.ok) {
      console.error('gamaex → HTTP ' + res.status);
      return null;
    }
    var html = await res.text();
    var compra = null, venta = null, fecha = null;
    // Primario: JSON Next.js escapado (trae last_updated por divisa)
    var jm = html.match(/\\"code\\":\\"USD\\"[\s\S]{0,200}?\\"buy\\":(\d+(?:\.\d+)?),\\"sell\\":(\d+(?:\.\d+)?)[\s\S]{0,200}?\\"last_updated\\":\\"([^\\"]+)\\"/);
    if (jm) {
      compra = parseFloat(jm[1]);
      venta = parseFloat(jm[2]);
      var d = new Date(jm[3]);
      if (!isNaN(d.getTime())) fecha = d.toISOString();
    } else {
      // Fallback: tabla HTML — fila USD con celdas gx-rate-buy / gx-rate-sell
      var tm = html.match(/USD<\/span><\/td><td class="gx-rate-buy"[^>]*>(\d+(?:[.,]\d+)?)<\/td><td class="gx-rate-sell"[^>]*>(\d+(?:[.,]\d+)?)<\/td>/);
      if (!tm) {
        // variante laxa: cualquier fila que contenga USD y ambas celdas
        tm = html.match(/USD[\s\S]{0,200}?gx-rate-buy[^>]*>(\d+(?:[.,]\d+)?)<[\s\S]{0,80}?gx-rate-sell[^>]*>(\d+(?:[.,]\d+)?)</);
      }
      if (!tm) {
        console.error('gamaex → ni JSON embebido ni tabla HTML matchean');
        return null;
      }
      compra = parseFloat(tm[1].replace(',', '.'));
      venta = parseFloat(tm[2].replace(',', '.'));
    }
    if (!isFinite(compra) || !isFinite(venta) || compra <= 0 || venta <= 0) {
      console.error('gamaex → valores no numericos');
      return null;
    }
    if (compra >= venta) {
      console.error('gamaex → compra >= venta (' + compra + '/' + venta + ')');
      return null;
    }
    if (dolarObservado) {
      var lo = dolarObservado * 0.85, hi = dolarObservado * 1.15;
      if (compra < lo || compra > hi || venta < lo || venta > hi) {
        console.error('gamaex → fuera de ±15% del observado (' + compra + '/' + venta + ')');
        return null;
      }
    }
    console.log('gamaex → compra=' + compra + ' venta=' + venta + (fecha ? ' last_updated=' + fecha : ' (sin ts, fallback tabla)'));
    return { compra: compra, venta: venta, fecha: fecha };
  } catch (e) {
    console.error('gamaex → ' + e.message);
    return null;
  }
}

/**
 * v1.6 (Fase 24) — Cambios Orion (cambiosorion.cl, Agustinas 1035, Stgo Centro).
 * Hallazgo recon F22: API JSON abierta con los precios de su web.
 *   GET https://cambiosorion.cl/api/divisas-cierre.php
 *   → [{"nombre":"USD","compra":"923.0000","venta":"938.0000"}, ...]
 * Sin timestamp en este endpoint → api_vivo (price_ts = hora del fetch).
 * Returns { compra, venta } or null.
 */
async function fetchCambiosOrion(dolarObservado) {
  try {
    var res = await fetchTimeout('https://cambiosorion.cl/api/divisas-cierre.php', {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolarufBot/1.0 +https://dolaruf.cl/bot' }
    }, 10000);
    if (!res.ok) {
      console.error('cambios_orion → HTTP ' + res.status);
      return null;
    }
    var data = await res.json();
    if (!Array.isArray(data)) {
      console.error('cambios_orion → respuesta no es array');
      return null;
    }
    var usd = null;
    for (var i = 0; i < data.length; i++) {
      if (data[i] && data[i].nombre === 'USD') { usd = data[i]; break; }
    }
    if (!usd) {
      console.error('cambios_orion → sin fila USD');
      return null;
    }
    var compra = parseFloat(usd.compra);
    var venta = parseFloat(usd.venta);
    if (!isFinite(compra) || !isFinite(venta) || compra <= 0 || venta <= 0) {
      console.error('cambios_orion → valores no numericos (' + usd.compra + '/' + usd.venta + ')');
      return null;
    }
    if (compra >= venta) {
      console.error('cambios_orion → compra >= venta (' + compra + '/' + venta + ')');
      return null;
    }
    if (dolarObservado) {
      var lo = dolarObservado * 0.85, hi = dolarObservado * 1.15;
      if (compra < lo || compra > hi || venta < lo || venta > hi) {
        console.error('cambios_orion → fuera de ±15% del observado (' + compra + '/' + venta + ')');
        return null;
      }
    }
    console.log('cambios_orion → compra=' + compra + ' venta=' + venta);
    return { compra: compra, venta: venta };
  } catch (e) {
    console.error('cambios_orion → ' + e.message);
    return null;
  }
}

// ─── Main cron ───────────────────────────────────────────────────────────────

async function runCron(env) {
  var now = new Date().toISOString();
  console.log('Iniciando cron indicadores v3 en ' + now);

  // 1. Refrescar config del Sheet (no bloquea si falla)
  await refreshConfig(env);

  // 2. Fetch current values via fallback chains + mindicador series, all in parallel
  var allResults = await Promise.allSettled([
    // Fallback chains for authoritative current values (indices 0-6)
    fetchWithFallback('uf', [
      { name: 'cmf', fn: function() { return fetchCMF('uf', env.CMF_API_KEY); } },
      { name: 'bcch', fn: function() { return fetchBCCh(BCCH_SERIES.uf, env.BCCH_USER, env.BCCH_PASS); } },
      { name: 'mindicador', fn: function() { return fetchMindicadorValor('uf'); } }
    ]),
    fetchWithFallback('utm', [
      { name: 'cmf', fn: function() { return fetchCMF('utm', env.CMF_API_KEY); } },
      { name: 'sii', fn: function() { return fetchSiiUtm(); } },
      { name: 'mindicador', fn: function() { return fetchMindicadorValor('utm'); } }
    ]),
    fetchWithFallback('dolar', [
      { name: 'cmf', fn: function() { return fetchCMF('dolar', env.CMF_API_KEY); } },
      { name: 'bcch', fn: function() { return fetchBCCh(BCCH_SERIES.dolar, env.BCCH_USER, env.BCCH_PASS); } },
      { name: 'mindicador', fn: function() { return fetchMindicadorValor('dolar'); } }
    ]),
    fetchWithFallback('euro', [
      { name: 'cmf', fn: function() { return fetchCMF('euro', env.CMF_API_KEY); } },
      { name: 'bcch', fn: function() { return fetchBCCh(BCCH_SERIES.euro, env.BCCH_USER, env.BCCH_PASS); } },
      { name: 'mindicador', fn: function() { return fetchMindicadorValor('euro'); } }
    ]),
    fetchWithFallback('ipc', [
      { name: 'cmf', fn: function() { return fetchCMF('ipc', env.CMF_API_KEY); } },
      { name: 'bcch', fn: function() { return fetchBCCh(BCCH_SERIES.ipc, env.BCCH_USER, env.BCCH_PASS); } },
      { name: 'mindicador', fn: function() { return fetchMindicadorValor('ipc'); } }
    ]),
    fetchWithFallback('tpm', [
      { name: 'bcch', fn: function() { return fetchBCCh(BCCH_SERIES.tpm, env.BCCH_USER, env.BCCH_PASS); } },
      { name: 'mindicador', fn: function() { return fetchMindicadorValor('tpm'); } }
    ]),
    fetchWithFallback('sueldo_minimo', [
      // Fuente oficial primero; hardcoded solo como último recurso de emergencia.
      // (Antes el hardcoded iba primero y mindicador nunca se consultaba → el dato
      //  quedaba congelado e indetectable tras un reajuste, pasando la validación de rango.)
      { name: 'mindicador', fn: function() { return fetchMindicadorValor('sueldo_minimo'); } },
      // Override manual desde Sheet (KV config) — corregible sin deploy (V1)
      { name: 'config', retry: false, fn: function() { return fetchSueldoMinimoConfig(env); } },
      // $553.553 = renta mínima imponible trab. dependientes/independientes.
      // Fuente: Previred (indicadores previsionales jul-2026), verificado 2026-07-16.
      { name: 'hardcoded', retry: false, fn: function() { return Promise.resolve({ valor: 553553, fecha: '2026-05-01' }); } }
    ]),
    // Mindicador series for charts and variacion (indices 7-12)
    fetchIndicador('/uf'),
    fetchIndicador('/utm'),
    fetchIndicador('/dolar'),
    fetchIndicador('/euro'),
    fetchIndicador('/ipc'),
    fetchIndicador('/sueldo_minimo')
  ]);

  // 3. Extract fallback chain results
  var ufVal     = allResults[0].status === 'fulfilled' ? allResults[0].value : null;
  var utmVal    = allResults[1].status === 'fulfilled' ? allResults[1].value : null;
  var dolarVal  = allResults[2].status === 'fulfilled' ? allResults[2].value : null;
  var euroVal   = allResults[3].status === 'fulfilled' ? allResults[3].value : null;
  var ipcVal    = allResults[4].status === 'fulfilled' ? allResults[4].value : null;
  var tpmVal    = allResults[5].status === 'fulfilled' ? allResults[5].value : null;
  var sueldoVal = allResults[6].status === 'fulfilled' ? allResults[6].value : null;

  // Extract mindicador series data (for charts + variacion)
  var ufData     = allResults[7].status  === 'fulfilled' ? allResults[7].value  : null;
  var utmData    = allResults[8].status  === 'fulfilled' ? allResults[8].value  : null;
  var dolarData  = allResults[9].status  === 'fulfilled' ? allResults[9].value  : null;
  var euroData   = allResults[10].status === 'fulfilled' ? allResults[10].value : null;
  var ipcData    = allResults[11].status === 'fulfilled' ? allResults[11].value : null;
  var sueldoData = allResults[12].status === 'fulfilled' ? allResults[12].value : null;

  // 4. Build raw values map and validate
  var indicators = {
    uf:            ufVal,
    utm:           utmVal,
    dolar:         dolarVal,
    euro:          euroVal,
    ipc:           ipcVal,
    tpm:           tpmVal,
    sueldo_minimo: sueldoVal
  };

  var criticalNames = ['uf', 'dolar'];
  var errors = [];
  var healthIndicators = {};
  var sources = {};
  var criticalMissing = false;

  // R6: contadores de fallas consecutivas por fuente (anti alert-fatigue)
  var failureCounters = await env.CACHE_KV.get('failure_counters', { type: 'json' })
    .catch(function() { return null; });
  if (!failureCounters || typeof failureCounters !== 'object') failureCounters = {};
  var nowMs = Date.now();

  for (var nombre in indicators) {
    var ind = indicators[nombre];
    if (!ind) {
      errors.push(nombre + ': sin datos (todas las fuentes fallaron)');
      healthIndicators[nombre] = false;
      sources[nombre] = 'none';
      if (criticalNames.indexOf(nombre) !== -1) criticalMissing = true;
    } else if (!validateIndicador(nombre, ind.valor)) {
      errors.push(nombre + ': valor anomalo (' + ind.valor + ') de ' + ind.source);
      healthIndicators[nombre] = false;
      sources[nombre] = ind.source + ':invalid';
      if (criticalNames.indexOf(nombre) !== -1) criticalMissing = true;
    } else {
      healthIndicators[nombre] = true;
      sources[nombre] = ind.source;
    }
  }

  // R1: freshness por indicador — dato viejo NUNCA se presenta como fresco.
  // No se elimina el dato viejo (mejor viejo con flag stale que nada); el flag
  // stale viaja en cada bloque KV para que el frontend pueda avisar.
  var freshness = {};
  for (var fnombre in indicators) {
    var find = indicators[fnombre];
    freshness[fnombre] = find
      ? validateFreshness(fnombre, find.fecha)
      : { fresh: false, edad_dias: null };
  }
  var staleDetails = [];
  for (var snombre in indicators) {
    if (indicators[snombre] && healthIndicators[snombre] && !freshness[snombre].fresh) {
      staleDetails.push(snombre + ' (fecha=' + (indicators[snombre].fecha || 'null') +
        ', edad=' + (freshness[snombre].edad_dias === null ? '?' : freshness[snombre].edad_dias + 'd') +
        ', fuente=' + indicators[snombre].source + ')');
    }
  }

  // R6: tier de fuente por indicador + contadores de falla por indicador
  var sourceTiers = {};
  var degraded = false;
  for (var tnombre in indicators) {
    sourceTiers[tnombre] = sourceTier(tnombre, sources[tnombre]);
    if (sourceTiers[tnombre] === 'emergency' || sourceTiers[tnombre] === 'hardcoded') degraded = true;
    if (indicators[tnombre] && !freshness[tnombre].fresh) degraded = true;
    // contador por indicador: éxito limpia; las fallas se cuentan en los alerts (pasos 6-7)
    if (healthIndicators[tnombre]) clearFailure(failureCounters, 'ind:' + tnombre);
  }

  // R6: freshness report para /api/health
  var freshnessReport = {};
  for (var rnombre in indicators) {
    freshnessReport[rnombre] = {
      fecha_origen: indicators[rnombre] ? (indicators[rnombre].fecha || null) : null,
      edad_dias: freshness[rnombre].edad_dias,
      fresh: freshness[rnombre].fresh
    };
  }

  // 5. Health status — warn si hay errores secundarios, fuente en emergency/
  //    hardcoded, o algún dato no-fresco (antes: 100% emergency con status "ok")
  var healthStatus = errors.length === 0 ? 'ok' : (criticalMissing ? 'error' : 'warn');
  if (healthStatus === 'ok' && degraded) healthStatus = 'warn';
  var prevHealth = await env.CACHE_KV.get('health', { type: 'json' }).catch(function () { return null; });
  var lastSuccess = (healthStatus !== 'error') ? now : (prevHealth ? prevHealth.last_success : null);

  var health = {
    updated: now,
    status: healthStatus,
    last_success: lastSuccess,
    data_age_hours: 0,
    errors: errors,
    indicators: healthIndicators,
    sources: sources,
    source_tier: sourceTiers,
    freshness: freshnessReport,
    dolar_casas: null,
    consecutive_failures: failureCounters
  };

  // 6. If critical indicators missing: preserve old KV data
  if (criticalMissing) {
    console.error('Indicadores criticos invalidos — preservando datos anteriores en KV');
    // R6: contadores para críticos (threshold 1: alerta inmediata, luego máx 1/24h)
    var criticalAlerts = [];
    for (var ce = 0; ce < errors.length; ce++) {
      var cn = errors[ce].split(':')[0];
      if (shouldAlertFailure(failureCounters, 'ind:' + cn, nowMs, criticalNames.indexOf(cn) !== -1 ? 1 : 2)) {
        criticalAlerts.push(errors[ce]);
      }
    }
    await env.CACHE_KV.put('health', JSON.stringify(health), { expirationTtl: KV_TTL });
    await env.CACHE_KV.put('failure_counters', JSON.stringify(failureCounters), { expirationTtl: KV_TTL });
    if (criticalAlerts.length > 0) {
      await sendAlert(env, 'Datos criticos faltantes: ' + criticalAlerts.join(', '), true);
    }
    return { success: false, errors: errors, sources: sources };
  }

  // 7. Alert on non-critical errors (con cooldown por indicador: 2ª falla consecutiva, luego máx 1/24h)
  if (errors.length > 0) {
    var secondaryAlerts = [];
    for (var se = 0; se < errors.length; se++) {
      var sn = errors[se].split(':')[0];
      if (shouldAlertFailure(failureCounters, 'ind:' + sn, nowMs, 2)) {
        secondaryAlerts.push(errors[se]);
      }
    }
    if (secondaryAlerts.length > 0) {
      await sendAlert(env, 'Indicadores secundarios con error: ' + secondaryAlerts.join(', '), false);
    }
  }

  // 7b. R1: alerta de datos no-frescos (se escriben igual, marcados stale:true)
  //     con cooldown anti-fatiga (IPC congelado alertaría cada 4h sin esto)
  if (staleDetails.length > 0) {
    console.warn('Indicadores stale: ' + staleDetails.join('; '));
    var staleAlerts = [];
    for (var ste = 0; ste < staleDetails.length; ste++) {
      var stn = staleDetails[ste].split(' ')[0];
      if (shouldAlertFailure(failureCounters, 'stale:' + stn, nowMs, 2)) {
        staleAlerts.push(staleDetails[ste]);
      }
    }
    if (staleAlerts.length > 0) {
      await sendAlert(env, 'Datos NO frescos (stale) publicados con flag: ' + staleAlerts.join('; '), false);
    }
  }
  // limpiar contadores stale de indicadores que volvieron a estar frescos
  for (var fnClear in indicators) {
    if (indicators[fnClear] && freshness[fnClear].fresh) clearFailure(failureCounters, 'stale:' + fnClear);
  }

  // 8. Build "latest" payload
  var ipcAcumulado = 0;
  if (ipcData && ipcData.serie) {
    var ipcUltimos12 = ipcData.serie.slice(0, 12);
    ipcAcumulado = parseFloat(ipcUltimos12.reduce(function (acc, item) {
      return acc + (item.valor || 0);
    }, 0).toFixed(2));
  }

  var latest = {
    updated: now,
    sources: sources,
    uf: {
      valor: ufVal.valor,
      fecha: ufVal.fecha,
      fetched_at: now,
      stale: !freshness.uf.fresh,
      variacion: ufData ? computeVariacion(ufData.serie) : null
    },
    utm: {
      valor: utmVal ? utmVal.valor : 0,
      fecha: utmVal ? utmVal.fecha : '',
      fetched_at: now,
      stale: !freshness.utm.fresh
    },
    dolar: {
      valor: dolarVal.valor,
      fecha: dolarVal.fecha,
      fetched_at: now,
      stale: !freshness.dolar.fresh,
      variacion: dolarData ? computeVariacion(dolarData.serie) : null
    },
    euro: {
      valor: euroVal ? euroVal.valor : 0,
      fecha: euroVal ? euroVal.fecha : '',
      fetched_at: now,
      stale: !freshness.euro.fresh,
      variacion: euroData ? computeVariacion(euroData.serie) : null
    },
    ipc: {
      valor: ipcVal ? ipcVal.valor : 0,
      fecha: ipcVal ? ipcVal.fecha : '',
      fetched_at: now,
      stale: !freshness.ipc.fresh,
      acumulado: ipcAcumulado
    },
    tpm: {
      valor: tpmVal ? tpmVal.valor : 0,
      fecha: tpmVal ? tpmVal.fecha : '',
      fetched_at: now,
      stale: !freshness.tpm.fresh
    },
    sueldo_minimo: {
      valor: sueldoVal ? sueldoVal.valor : 0,
      fecha: sueldoVal ? sueldoVal.fecha : '',
      fetched_at: now,
      stale: !freshness.sueldo_minimo.fresh
    }
  };

  // 9. Fetch historical series (mindicador only — for 365-day charts)
  var historicos = await Promise.all([
    fetchHistorico('uf', 2),
    fetchHistorico('dolar', 2),
    fetchHistorico('euro', 2),
    fetchHistorico('ipc', 2)
  ]);
  var ufHistorico    = historicos[0];
  var dolarHistorico = historicos[1];
  var euroHistorico  = historicos[2];
  var ipcHistorico   = historicos[3];

  var kvOpts = { expirationTtl: KV_TTL };

  var ufKey = {
    updated: now,
    uf: {
      valor: latest.uf.valor,
      fecha: latest.uf.fecha,
      fetched_at: now,
      stale: latest.uf.stale,
      variacion: latest.uf.variacion,
      serie: ufData ? normalizeSerie(ufData.serie, 30) : [],
      serie365: normalizeSerie(ufHistorico, 365)
    }
  };

  var dolarKey = {
    updated: now,
    dolar: {
      valor: latest.dolar.valor,
      fecha: latest.dolar.fecha,
      fetched_at: now,
      stale: latest.dolar.stale,
      variacion: latest.dolar.variacion,
      serie: dolarData ? filtrarFechasFuturas(normalizeSerie(dolarData.serie, 30)) : [],
      serie365: filtrarFechasFuturas(normalizeSerie(dolarHistorico, 365))
    }
  };

  var utmKey = {
    updated: now,
    utm: {
      valor: latest.utm.valor,
      fecha: latest.utm.fecha,
      fetched_at: now,
      stale: latest.utm.stale,
      serie: utmData ? normalizeSerie(utmData.serie, 12) : []
    }
  };

  var euroKey = {
    updated: now,
    euro: {
      valor: latest.euro.valor,
      fecha: latest.euro.fecha,
      fetched_at: now,
      stale: latest.euro.stale,
      variacion: latest.euro.variacion,
      serie: euroData ? filtrarFechasFuturas(normalizeSerie(euroData.serie, 30)) : [],
      serie365: filtrarFechasFuturas(normalizeSerie(euroHistorico, 365))
    }
  };

  var ipcKey = {
    updated: now,
    ipc: {
      valor: latest.ipc.valor,
      fecha: latest.ipc.fecha,
      fetched_at: now,
      stale: latest.ipc.stale,
      acumulado: ipcAcumulado,
      serie: ipcData && ipcData.serie ? normalizeSerie(ipcData.serie, 24) : [],
      serie365: normalizeSerie(ipcHistorico, 24)
    }
  };

  // 10. Write all to KV
  await Promise.all([
    env.CACHE_KV.put('latest', JSON.stringify(latest), kvOpts),
    env.CACHE_KV.put('uf',     JSON.stringify(ufKey),    kvOpts),
    env.CACHE_KV.put('dolar',  JSON.stringify(dolarKey),  kvOpts),
    env.CACHE_KV.put('utm',    JSON.stringify(utmKey),    kvOpts),
    env.CACHE_KV.put('euro',   JSON.stringify(euroKey),   kvOpts),
    env.CACHE_KV.put('ipc',    JSON.stringify(ipcKey),    kvOpts)
  ]);

  // 11. Fetch dolar mercado (compra/venta real) + Buda + casas de cambio — non-critical, parallel
  try {
    var obsVal = dolarVal ? dolarVal.valor : null;
    // R7: cada fuente del comparador con retry (2 intentos, backoff 2s)
    // v1.6: sale fetchCambiosSuiza (origen muerto, HTTP 521 — recon F22);
    // entran fetchGamaex y fetchCambiosOrion (fuentes nuevas verificadas)
    var mercadoResults = await Promise.allSettled([
      fetchRetry(function() { return fetchDolarMercado(obsVal); }),
      fetchRetry(function() { return fetchBudaUSDC(obsVal); }),
      fetchRetry(function() { return fetchBudaUSDT(obsVal); }),
      fetchRetry(function() { return fetchGuinazu(obsVal); }),
      fetchRetry(function() { return fetchCambioCostero(obsVal); }),
      fetchRetry(function() { return fetchCoinGecko(obsVal); }),
      fetchRetry(function() { return fetchCambiosSantiago(obsVal); }),
      fetchRetry(function() { return fetchBrollano(obsVal); }),
      fetchRetry(function() { return fetchGamaex(obsVal); }),
      fetchRetry(function() { return fetchCambiosOrion(obsVal); })
    ]);
    var dolarMercado = mercadoResults[0].status === 'fulfilled' ? mercadoResults[0].value : null;
    var budaData = mercadoResults[1].status === 'fulfilled' ? mercadoResults[1].value : null;
    var budaUsdtData = mercadoResults[2].status === 'fulfilled' ? mercadoResults[2].value : null;
    var guinazuData = mercadoResults[3].status === 'fulfilled' ? mercadoResults[3].value : null;
    var costeroData = mercadoResults[4].status === 'fulfilled' ? mercadoResults[4].value : null;
    var coinGeckoData = mercadoResults[5].status === 'fulfilled' ? mercadoResults[5].value : null;
    var cambiosSantiagoData = mercadoResults[6].status === 'fulfilled' ? mercadoResults[6].value : null;
    var brollanoData = mercadoResults[7].status === 'fulfilled' ? mercadoResults[7].value : null;
    var gamaexData = mercadoResults[8].status === 'fulfilled' ? mercadoResults[8].value : null;
    var orionData = mercadoResults[9].status === 'fulfilled' ? mercadoResults[9].value : null;

    // Construir objeto con datos disponibles
    var mercadoObj = { observado: obsVal, updated: now };
    if (dolarMercado) {
      mercadoObj.compra = dolarMercado.compra;
      mercadoObj.venta = dolarMercado.venta;
      mercadoObj.ultimoCierre = dolarMercado.ultimoCierre;
      mercadoObj.fecha = dolarMercado.fecha;
    }
    if (budaData) {
      mercadoObj.buda = {
        compra: budaData.compra,
        venta: budaData.venta,
        fecha: budaData.fecha
      };
    }
    if (budaUsdtData) {
      mercadoObj.buda_usdt = {
        compra: budaUsdtData.compra,
        venta: budaUsdtData.venta,
        volumen: budaUsdtData.volumen,
        fecha: budaUsdtData.fecha
      };
    }
    if (coinGeckoData) {
      mercadoObj.coingecko = {
        mid: coinGeckoData.mid,
        coinUsed: coinGeckoData.coinUsed,
        fecha: coinGeckoData.fecha
      };
    }

    // Casas de cambio reales — v1.6: solo pares que pasan la validación direccional
    var refMercado = referenciaIntradia(dolarMercado, obsVal);
    var casas = [];
    var gSelMercado = seleccionarCandidatoCasa(guinazuData && guinazuData.candidatos, refMercado, Date.now());
    if (gSelMercado.elegido) {
      casas.push({ nombre: 'Guinazu', compra: gSelMercado.elegido.compra, venta: gSelMercado.elegido.venta,
        sucursal: gSelMercado.elegido.sucursal, url: gSelMercado.elegido.url, fecha: now });
    }
    if (costeroData && validarCasaDireccional(costeroData.compra, costeroData.venta, refMercado).ok) {
      casas.push(costeroData);
    }
    if (casas.length > 0) {
      mercadoObj.casas = casas;
    }

    // Solo escribir si al menos una fuente tiene datos
    var hasAnyData = dolarMercado || budaData || budaUsdtData || casas.length > 0 || coinGeckoData;
    if (hasAnyData) {
      await env.CACHE_KV.put('dolar_mercado', JSON.stringify(mercadoObj), { expirationTtl: KV_TTL });

      // Daily snapshot — 1 per day, TTL 90 days (para historial de spreads)
      var dayKey = 'dolar_mercado_' + now.split('T')[0];
      var existingSnapshot = await env.CACHE_KV.get(dayKey);
      if (!existingSnapshot) {
        await env.CACHE_KV.put(dayKey, JSON.stringify(mercadoObj), { expirationTtl: 90 * 86400 });
        console.log('Snapshot diario guardado: ' + dayKey);
      }

      console.log('dolar_mercado actualizado:'
        + (dolarMercado ? ' dolarapi compra=' + dolarMercado.compra + ' venta=' + dolarMercado.venta : ' dolarapi=null')
        + (budaData ? ' buda-usdc compra=' + budaData.compra + ' venta=' + budaData.venta : ' buda-usdc=null')
        + (budaUsdtData ? ' buda-usdt compra=' + budaUsdtData.compra + ' venta=' + budaUsdtData.venta : ' buda-usdt=null')
        + ' casas=' + casas.length + (casas.length > 0 ? ' (' + casas.map(function(c) { return c.nombre; }).join(', ') + ')' : ''));
    }

    // ── 11b. dolar_casas — 15 fuentes normalizadas para comparador ──
    // Reutiliza fetches ya en memoria (dolarMercado, budaData, etc.) + nuevas llamadas.
    // Escribe KV 'dolar_casas' SIN tocar 'dolar_mercado' (ya escrito arriba).
    try {
      // Leer config y state previo en paralelo con fetchWise + fees de Buda
      var casasParallel = await Promise.allSettled([
        fetchRetry(function() { return fetchWise(obsVal); }),
        env.CACHE_KV.get('dolar_casas', { type: 'json' }),
        env.CACHE_KV.get('config', { type: 'json' }),
        fetchRetry(function() { return fetchBudaFee('USDC-CLP'); }),
        fetchRetry(function() { return fetchBudaFee('USDT-CLP'); }),
        env.CACHE_KV.get('casas_browser', { type: 'json' })
      ]);
      var wiseData = casasParallel[0].status === 'fulfilled' ? casasParallel[0].value : null;
      var prevDolarCasas = casasParallel[1].status === 'fulfilled' ? casasParallel[1].value : null;
      var configForMult = casasParallel[2].status === 'fulfilled' ? casasParallel[2].value : null;
      var multiplicador = (configForMult && typeof configForMult === 'object')
        ? configForMult.bancos_spread_multiplicador : null;
      if (multiplicador == null) {
        console.warn('estimarBancos: bancos_spread_multiplicador no disponible en config (Sheet inalcanzable?) — usando fallback 1.04');
      }
      var budaUsdcFee = casasParallel[3].status === 'fulfilled' ? casasParallel[3].value : null;
      var budaUsdtFee = casasParallel[4].status === 'fulfilled' ? casasParallel[4].value : null;
      var casasBrowser = casasParallel[5].status === 'fulfilled' ? casasParallel[5].value : null;

      var newDolarCasas = buildDolarCasas({
        obsVal: obsVal,
        now: now,
        dolarMercado: dolarMercado,
        budaData: budaData,
        budaUsdtData: budaUsdtData,
        wiseData: wiseData,
        guinazuData: guinazuData,
        costeroData: costeroData,
        multiplicador: multiplicador,
        budaUsdcFee: budaUsdcFee,
        budaUsdtFee: budaUsdtFee,
        coinGeckoData: coinGeckoData,
        cambiosSantiagoData: cambiosSantiagoData,
        brollanoData: brollanoData,
        gamaexData: gamaexData,
        orionData: orionData,
        casasBrowser: casasBrowser
      });

      // R6: contadores KV por fuente del comparador (reemplaza el failed2x basado
      // solo en el snapshot previo): alerta en la 2ª falla consecutiva y después
      // máx 1/24h — antes alertaba en CADA cron mientras la fuente siguiera caída.
      var casasAlerts = [];
      for (var ni = 0; ni < newDolarCasas.fuentes.length; ni++) {
        var nf = newDolarCasas.fuentes[ni];
        // Solo fuentes no-manuales y no-estimado (manuales inician ok:false por diseño
        // si Sheet vacio; estimados son siempre ok:true si obs presente).
        if (nf.metodo === 'manual' || nf.metodo === 'estimado') continue;
        if (nf.ok === false) {
          if (shouldAlertFailure(failureCounters, 'casa:' + nf.id, nowMs, 2)) {
            casasAlerts.push(nf.id + ' (' + failureCounters['casa:' + nf.id].count + ' ciclos)');
          }
        } else {
          clearFailure(failureCounters, 'casa:' + nf.id);
        }
      }
      if (casasAlerts.length > 0) {
        try {
          await sendAlert(env, 'Fuentes dolar_casas caídas 2+ ciclos: ' + casasAlerts.join(', '), false);
        } catch (ae) {
          console.error('sendAlert dolar_casas cooldown: ' + ae.message);
        }
      }

      // R4: merge-preserve — no pisar filas buenas del snapshot previo con ok:false,
      // y marcar ok:false toda fila con timestamp >48h (no rankear datos viejos)
      var mergedDolarCasas = mergeDolarCasas(newDolarCasas, prevDolarCasas, Date.now());
      await env.CACHE_KV.put('dolar_casas', JSON.stringify(mergedDolarCasas), { expirationTtl: KV_TTL });

      var okCount = mergedDolarCasas.fuentes.filter(function(f) { return f.ok; }).length;
      console.log('dolar_casas actualizado: ' + okCount + '/' + mergedDolarCasas.fuentes.length + ' fuentes ok');

      // R6: estado del comparador visible en /api/health (antes invisible)
      health.dolar_casas = {
        ok_count: okCount,
        total: mergedDolarCasas.fuentes.length,
        failed_ids: mergedDolarCasas.fuentes
          .filter(function(f) { return !f.ok; })
          .map(function(f) { return f.id; })
      };
    } catch (ec) {
      console.error('dolar_casas no critico: ' + ec.message);
    }
  } catch (e) {
    console.error('dolar_mercado no critico: ' + e.message);
  }

  // 12. Write health + persistir contadores de falla (R6)
  health.last_success = now;
  health.data_age_hours = 0;
  health.consecutive_failures = failureCounters;
  await env.CACHE_KV.put('health', JSON.stringify(health), { expirationTtl: KV_TTL });
  await env.CACHE_KV.put('failure_counters', JSON.stringify(failureCounters), { expirationTtl: KV_TTL });

  console.log('KV actualizado v3 — sources: ' + JSON.stringify(sources) +
    (errors.length ? ' (warnings: ' + errors.join(', ') + ')' : ''));
  return { success: true, updated: now, sources: sources, warnings: errors };
}

// ─── Worker export ───────────────────────────────────────────────────────────

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCron(env));
  },

  async fetch(request, env, ctx) {
    var url = new URL(request.url);

    if (url.pathname !== '/trigger') {
      return new Response('dolaruf cron worker v3', { status: 200 });
    }

    var secret = url.searchParams.get('secret');
    var expectedSecret = env.CRON_SECRET || '';
    if (!expectedSecret || secret !== expectedSecret) {
      return new Response('Unauthorized', { status: 401 });
    }

    try {
      var result = await runCron(env);
      return new Response(JSON.stringify(result), {
        headers: { 'Content-Type': 'application/json' }
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }
};
