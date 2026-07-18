/* functions/api/data.js — Cloudflare Pages Function
   Lee datos desde KV (poblado por Worker cron desde mindicador.cl)
   y sirve JSON cacheado. Arquetipo C (dashboard dinamico). */

var ALLOWED_ORIGINS = [
  'https://dolaruf.cl',
  'https://www.dolaruf.cl',
  'http://localhost:8788'
];

function getAllowedOrigin(context) {
  var origin = context.request.headers.get('Origin') || '';
  return ALLOWED_ORIGINS.indexOf(origin) !== -1 ? origin : ALLOWED_ORIGINS[0];
}

export async function onRequestGet(context) {
  var env = context.env;
  var url = new URL(context.request.url);
  var key = url.searchParams.get('key') || 'latest';

  // Intentar leer de KV
  var data = await env.CACHE_KV.get(key, { type: 'json' });

  // Fallback a 'latest' solo para keys de indicadores estándar.
  // Keys especializadas como 'dolar_casas' y 'dolar_mercado' tienen
  // estructura diferente — devolver 503 para que el cliente maneje
  // la ausencia correctamente sin recibir datos de forma incorrecta.
  var SPECIALIZED_KEYS = ['dolar_casas', 'dolar_mercado'];
  var usedFallback = false;
  if (!data && SPECIALIZED_KEYS.indexOf(key) === -1) {
    data = await env.CACHE_KV.get('latest', { type: 'json' });
    // R10: el fallback silencioso a "latest" enmascaraba keys expiradas.
    // Se marca de forma honesta (header + campo) sin cambiar el shape;
    // el front puede ignorarlo — es para debugging.
    if (data && key !== 'latest') {
      usedFallback = true;
      data._fallback = true;
    }
  }

  if (!data) {
    return new Response(JSON.stringify({ error: 'No data available' }), {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache'
      }
    });
  }

  var headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': getAllowedOrigin(context),
    'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=600'
  };
  if (usedFallback) headers['X-Data-Fallback'] = 'latest';

  return new Response(JSON.stringify(data), { headers: headers });
}
