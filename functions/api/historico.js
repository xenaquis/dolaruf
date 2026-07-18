/* functions/api/historico.js — Cloudflare Pages Function (E1, v1.5)
   Proxy de series anuales de mindicador.cl para las paginas de historial
   (/uf-2025, /dolar-2024, etc.) y la busqueda por fecha. El frontend NO
   puede llamar a mindicador.cl directo: el CSP es connect-src 'self'.

   GET /api/historico?ind=uf|dolar|euro|utm&year=YYYY
   -> proxea https://mindicador.cl/api/{ind}/{year} con cache edge 24h. */

var INDICADORES = ['uf', 'dolar', 'euro', 'utm'];
var YEAR_MIN = 2010;
var YEAR_MAX = 2027;

function jsonResponse(body, status, cacheControl) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': cacheControl || 'no-cache'
    }
  });
}

export async function onRequestGet(context) {
  var url = new URL(context.request.url);
  var ind = String(url.searchParams.get('ind') || '').toLowerCase();
  var year = parseInt(url.searchParams.get('year'), 10);

  if (INDICADORES.indexOf(ind) === -1) {
    return jsonResponse({ error: 'Parametro ind invalido. Use: ' + INDICADORES.join(', ') }, 400);
  }
  if (isNaN(year) || year < YEAR_MIN || year > YEAR_MAX) {
    return jsonResponse({ error: 'Parametro year invalido. Rango: ' + YEAR_MIN + '-' + YEAR_MAX }, 400);
  }

  try {
    var upstream = await fetch('https://mindicador.cl/api/' + ind + '/' + year, {
      headers: { 'Accept': 'application/json', 'User-Agent': 'dolaruf.cl/1.5 (proxy historico)' },
      cf: { cacheTtl: 86400, cacheEverything: true }
    });
    if (!upstream.ok) {
      return jsonResponse({ error: 'mindicador.cl respondio ' + upstream.status }, 502);
    }
    var data = await upstream.json();
    if (!data || !Array.isArray(data.serie)) {
      return jsonResponse({ error: 'Respuesta de mindicador.cl sin serie' }, 502);
    }
    return jsonResponse(
      { indicador: ind, year: year, serie: data.serie },
      200,
      'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
    );
  } catch (e) {
    return jsonResponse({ error: 'No se pudo contactar a mindicador.cl' }, 502);
  }
}
