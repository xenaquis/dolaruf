/* functions/sitemap.xml.js — Cloudflare Pages Function
   Genera sitemap.xml dinamico con lastmod derivado de KV.
   Reemplaza public/sitemap.xml estatico (congelado, URLs .html).
   CANON-04: lastmod dinamico desde KV / fallback hoy.
   CANON-05: incluye /privacidad (faltaba en sitemap estatico). */

// Lista completa de paginas publicas — URLs limpias sin .html
// S3 (v1.5 fase 4): lastmod HONESTO por pagina. Antes las 23 estaticas
// declaraban lastmod = latest.updated (o sea "hoy", todos los dias), lo que
// entrena a Google a ignorar el lastmod del sitio.
//   - lastmod ausente  -> pagina con dato en vivo (edge inject / SSR del
//     indicador): latest.updated SI es la fecha real de su ultimo cambio.
//   - lastmod 'YYYY-MM-DD' -> pagina estatica/informativa: fecha del ultimo
//     cambio real de contenido (`git log -1 --format=%cs -- public/X.html`).
//     ACTUALIZAR A MANO cuando se edite el HTML correspondiente.
var PAGES = [
  { loc: 'https://dolaruf.cl/',                   priority: '1.0', changefreq: 'daily'   },
  { loc: 'https://dolaruf.cl/dolar',              priority: '0.9', changefreq: 'daily'   },
  { loc: 'https://dolaruf.cl/comparador-dolar',   priority: '0.9', changefreq: 'daily'   },
  { loc: 'https://dolaruf.cl/uf',                 priority: '0.9', changefreq: 'daily'   },
  { loc: 'https://dolaruf.cl/calculadora',        priority: '0.9', changefreq: 'daily'   },
  { loc: 'https://dolaruf.cl/convertir',          priority: '0.8', changefreq: 'daily'   },
  { loc: 'https://dolaruf.cl/utm',                priority: '0.8', changefreq: 'monthly' },
  { loc: 'https://dolaruf.cl/euro',               priority: '0.8', changefreq: 'daily'   },
  { loc: 'https://dolaruf.cl/ipc',                priority: '0.8', changefreq: 'monthly' },
  { loc: 'https://dolaruf.cl/sueldo-neto',        priority: '0.8', changefreq: 'yearly',  lastmod: '2026-07-17' },
  { loc: 'https://dolaruf.cl/boleta',             priority: '0.8', changefreq: 'yearly',  lastmod: '2026-07-17' },
  { loc: 'https://dolaruf.cl/hipotecas',          priority: '0.8', changefreq: 'monthly', lastmod: '2026-07-17' },
  { loc: 'https://dolaruf.cl/arriendo',           priority: '0.8', changefreq: 'monthly', lastmod: '2026-07-17' },
  { loc: 'https://dolaruf.cl/dolar-2025',         priority: '0.7', changefreq: 'yearly',  lastmod: '2026-06-06' },
  { loc: 'https://dolaruf.cl/dolar-2024',         priority: '0.6', changefreq: 'yearly',  lastmod: '2026-06-06' },
  // S1 (v1.5 fase 4): /uf-2024, /uf-2025, /utm-2024, /utm-2025 y /privacidad
  // llevan <meta name="robots" content="noindex"> (decision v1.1) — un sitemap
  // JAMAS debe listar URLs noindex (GSC: "enviada con marca noindex").
  { loc: 'https://dolaruf.cl/quienes-somos',      priority: '0.4', changefreq: 'yearly',  lastmod: '2026-06-05' },
  // S2b: /contacto es noindex desde v1.5 fase 4 (utilitaria, thin) — fuera del sitemap
  { loc: 'https://dolaruf.cl/about',              priority: '0.3', changefreq: 'yearly',  lastmod: '2026-07-17' }
];

// Paginas programaticas por fecha/mes (leidas de KV — mismas series que sirven
// las Functions /uf/[fecha], /utm/[mes], /dolar/[mes], /euro/[mes])
var MESES_SLUG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function urlEntry(loc, lastmod, changefreq, priority) {
  return (
    '  <url>\n' +
    '    <loc>' + loc + '</loc>\n' +
    '    <lastmod>' + lastmod + '</lastmod>\n' +
    '    <changefreq>' + changefreq + '</changefreq>\n' +
    '    <priority>' + priority + '</priority>\n' +
    '  </url>'
  );
}

// /uf/12-de-junio-2026 — TODA fecha presente en serie365 con valor.
// S4 (v1.5 fase 4): criterio = "sitemap = exactamente lo que renderiza 200".
// functions/uf/[fecha].js sirve 200 para cualquier fecha con valor en serie365
// (rolling 365d: hoy cubre ago-2025 -> hoy + futuras ya publicadas por el BCCh).
// El filtro anterior (anio actual) creaba dos problemas: ~145 paginas de
// ago-dic 2025 indexables pero huerfanas del sitemap, y un cliff cada 1 de
// enero (todas las URLs del anio saliente desaparecian del sitemap de golpe).
// Con la ventana rolling las URLs salen del sitemap gradualmente, el mismo
// dia en que su fecha sale de serie365 y la pagina pasa a 404.
function ufDateEntries(ufData, today) {
  if (!ufData || !ufData.uf || !ufData.uf.serie365) return [];
  var out = [];
  var serie = ufData.uf.serie365;
  for (var i = 0; i < serie.length; i++) {
    var f = serie[i].fecha;
    if (!f || serie[i].valor == null) continue;
    var dia = parseInt(f.slice(8, 10), 10);
    var mesIdx = parseInt(f.slice(5, 7), 10) - 1;
    var slug = dia + '-de-' + MESES_SLUG[mesIdx] + '-' + f.slice(0, 4);
    // Valores pasados no cambian -> lastmod la propia fecha; futuros ya publicados -> hoy
    var lastmod = f <= today ? f : today;
    out.push(urlEntry('https://dolaruf.cl/uf/' + slug, lastmod, 'yearly', '0.6'));
  }
  return out;
}

// /utm/junio-2026 — 12 meses de la serie
function utmMonthEntries(utmData, today) {
  if (!utmData || !utmData.utm || !utmData.utm.serie) return [];
  var out = [];
  var serie = utmData.utm.serie;
  for (var i = 0; i < serie.length; i++) {
    var f = serie[i].fecha;
    if (!f || serie[i].valor == null) continue;
    var mesIdx = parseInt(f.slice(5, 7), 10) - 1;
    var slug = MESES_SLUG[mesIdx] + '-' + f.slice(0, 4);
    var lastmod = f.slice(0, 7) === today.slice(0, 7) ? today : f;
    out.push(urlEntry('https://dolaruf.cl/utm/' + slug, lastmod, 'yearly', '0.6'));
  }
  return out;
}

// /dolar/junio-2026 y /euro/junio-2026 — meses con datos en serie365
function cambioMonthEntries(data, kvKey, base, today) {
  if (!data || !data[kvKey] || !data[kvKey].serie365) return [];
  var serie = data[kvKey].serie365;
  var meses = {};
  for (var i = 0; i < serie.length; i++) {
    var f = serie[i].fecha;
    if (!f || serie[i].valor == null) continue;
    var ym = f.slice(0, 7);
    if (!meses[ym] || f > meses[ym]) meses[ym] = f; // ultima fecha con dato del mes
  }
  var out = [];
  var yms = Object.keys(meses).sort();
  for (var j = 0; j < yms.length; j++) {
    var mesIdx = parseInt(yms[j].slice(5, 7), 10) - 1;
    var slug = MESES_SLUG[mesIdx] + '-' + yms[j].slice(0, 4);
    var enCurso = yms[j] === today.slice(0, 7);
    out.push(urlEntry('https://dolaruf.cl' + base + '/' + slug,
      enCurso ? today : meses[yms[j]],
      enCurso ? 'daily' : 'yearly', '0.6'));
  }
  return out;
}

export async function onRequestGet(context) {
  var env = context.env;
  var today = new Date().toISOString().slice(0, 10);

  var latest = null, ufData = null, utmData = null, dolarData = null, euroData = null;
  try {
    var results = await Promise.all([
      env.CACHE_KV.get('latest', { type: 'json' }),
      env.CACHE_KV.get('uf', { type: 'json' }),
      env.CACHE_KV.get('utm', { type: 'json' }),
      env.CACHE_KV.get('dolar', { type: 'json' }),
      env.CACHE_KV.get('euro', { type: 'json' })
    ]);
    latest = results[0]; ufData = results[1]; utmData = results[2];
    dolarData = results[3]; euroData = results[4];
  } catch (e) {
    // KV abajo -> sitemap solo con paginas estaticas
  }

  var lastmod;
  if (latest && latest.updated) {
    var candidate = latest.updated.slice(0, 10);
    lastmod = /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : today;
  } else {
    lastmod = today;
  }

  // Construir entradas XML para cada pagina — S3: lastmod fijo si la pagina
  // es estatica; latest.updated solo para las que muestran dato en vivo
  var entries = PAGES.map(function(page) {
    return urlEntry(page.loc, page.lastmod || lastmod, page.changefreq, page.priority);
  });

  entries = entries
    .concat(ufDateEntries(ufData, today))
    .concat(utmMonthEntries(utmData, today))
    .concat(cambioMonthEntries(dolarData, 'dolar', '/dolar', today))
    .concat(cambioMonthEntries(euroData, 'euro', '/euro', today));

  var xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    entries.join('\n') + '\n' +
    '</urlset>';

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600'
    }
  });
}
