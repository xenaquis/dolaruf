/* functions/_lib/indicador.js — helpers compartidos para paginas programaticas
   por fecha (/uf/12-de-junio-2026) y por mes (/utm/junio-2026, /dolar/junio-2026).
   No exporta onRequest — Cloudflare Pages no genera ruta para este archivo. */

export var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export var DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export function mesSlug(idx) {
  return MESES[idx].toLowerCase();
}

export function mesIdxFromSlug(s) {
  for (var i = 0; i < 12; i++) {
    if (MESES[i].toLowerCase() === s) return i;
  }
  return -1;
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

// ─── Formato chileno (mismas reglas que public/js/fmt.js, inline por ser edge) ──

export function fmtMiles(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function fmtDecimales(n, dec) {
  var p = n.toFixed(dec).split('.');
  var entero = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return dec > 0 ? entero + ',' + p[1] : entero;
}

export function fmtVarPct(n) {
  var abs = Math.abs(n).toFixed(2).replace('.', ',');
  return (n >= 0 ? '+' : '-') + abs + '%';
}

export function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Fechas ───────────────────────────────────────────────────────────────────

export function hoySantiago() {
  // en-CA produce YYYY-MM-DD directamente
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
}

export function diaSemana(iso) {
  return DIAS_SEMANA[new Date(iso + 'T12:00:00Z').getUTCDay()];
}

/* "2026-07-01" -> "1 de julio de 2026". Parsea partiendo el string —
   NUNCA new Date("YYYY-MM-DD").getDate(): eso interpreta UTC y resta
   un dia al mostrarse en Chile (UTC-3/-4). */
export function fechaLarga(iso) {
  var p = String(iso).slice(0, 10).split('-');
  if (p.length !== 3) return String(iso);
  var mesIdx = parseInt(p[1], 10) - 1;
  if (mesIdx < 0 || mesIdx > 11) return String(iso);
  return parseInt(p[2], 10) + ' de ' + MESES[mesIdx].toLowerCase() + ' de ' + p[0];
}

/* "2026-07-01" -> "01-07-2026" (formato chileno corto, sin tz) */
export function fechaCorta(iso) {
  var p = String(iso).slice(0, 10).split('-');
  if (p.length !== 3) return String(iso);
  return p[2] + '-' + p[1] + '-' + p[0];
}

/* "12-de-junio-2026" (tambien acepta "12-junio-2026" y "05-de-junio-2026"
   para redirigir al canonico) -> {dia, mesIdx, anio, iso, slug} | null */
export function parseFechaSlug(slug) {
  var m = String(slug).toLowerCase().match(/^(\d{1,2})(?:-de)?-([a-z]+)-(\d{4})$/);
  if (!m) return null;
  var dia = parseInt(m[1], 10);
  var mesIdx = mesIdxFromSlug(m[2]);
  var anio = parseInt(m[3], 10);
  if (mesIdx < 0 || dia < 1 || anio < 2020 || anio > 2035) return null;
  if (dia > new Date(anio, mesIdx + 1, 0).getDate()) return null;
  return {
    dia: dia, mesIdx: mesIdx, anio: anio,
    iso: anio + '-' + pad2(mesIdx + 1) + '-' + pad2(dia),
    slug: dia + '-de-' + mesSlug(mesIdx) + '-' + anio
  };
}

/* "junio-2026" -> {mesIdx, anio, ym, slug} | null */
export function parseMesSlug(slug) {
  var m = String(slug).toLowerCase().match(/^([a-z]+)-(\d{4})$/);
  if (!m) return null;
  var mesIdx = mesIdxFromSlug(m[1]);
  var anio = parseInt(m[2], 10);
  if (mesIdx < 0 || anio < 2020 || anio > 2035) return null;
  return {
    mesIdx: mesIdx, anio: anio,
    ym: anio + '-' + pad2(mesIdx + 1),
    slug: mesSlug(mesIdx) + '-' + anio
  };
}

// ─── Shell HTML (mismo header/footer/CSS que las paginas estaticas) ──────────

export function htmlShell(opts) {
  var jsonld = '';
  if (opts.jsonld) {
    // .replace evita que un "</script>" dentro de un string rompa el bloque
    jsonld = '<script type="application/ld+json">' +
      JSON.stringify({ '@context': 'https://schema.org', '@graph': opts.jsonld }).replace(/<\//g, '<\\/') +
      '</script>\n';
  }
  return '<!DOCTYPE html>\n' +
'<html lang="es-CL" dir="ltr">\n' +
'<head>\n' +
'  <meta charset="utf-8">\n' +
'  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'  <title>' + esc(opts.title) + '</title>\n' +
'  <meta name="description" content="' + esc(opts.desc) + '">\n' +
'  <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, noai, noimageai">\n' +
'  <link rel="canonical" href="' + esc(opts.canonical) + '">\n' +
'  <meta property="og:type" content="website">\n' +
'  <meta property="og:url" content="' + esc(opts.canonical) + '">\n' +
'  <meta property="og:title" content="' + esc(opts.title) + '">\n' +
'  <meta property="og:description" content="' + esc(opts.desc) + '">\n' +
'  <meta property="og:image" content="https://dolaruf.cl/icons/og-image.png">\n' +
'  <meta property="og:locale" content="es_CL">\n' +
'  <meta property="og:site_name" content="UF Hoy">\n' +
'  <link rel="icon" href="/icons/favicon.svg" type="image/svg+xml">\n' +
'  <meta name="theme-color" content="#059669">\n' +
'  <link rel="stylesheet" href="/css/tokens.css">\n' +
'  <link rel="stylesheet" href="/css/base.css">\n' +
'  <link rel="stylesheet" href="/css/components.css">\n' +
'  ' + jsonld +
'</head>\n' +
'<body>\n' +
'  <header class="site-header">\n' +
'    <div class="container container--wide">\n' +
'      <a href="/" class="site-header__brand">UF Hoy</a>\n' +
'      <nav class="site-header__nav" aria-label="Principal">\n' +
'        <a href="/uf">UF</a>\n' +
'        <a href="/dolar">Dólar</a>\n' +
'        <a href="/comparador-dolar">Dólar barato</a>\n' +
'        <a href="/calculadora">Calculadora</a>\n' +
'        <a href="/about">Info</a>\n' +
'        <button id="theme-toggle" type="button" aria-label="Cambiar tema">&#9790;</button>\n' +
'      </nav>\n' +
'    </div>\n' +
'  </header>\n' +
'  <main id="main">\n' +
'    <div class="container container--wide">\n' +
'      <nav class="breadcrumb" aria-label="Breadcrumb">' + opts.breadcrumb + '</nav>\n' +
       opts.main + '\n' +
'    </div>\n' +
'  </main>\n' +
'  <footer class="site-footer">\n' +
'    <div class="container container--wide">\n' +
'      <ul class="site-footer__links">\n' +
'        <li><a href="/">Inicio</a></li>\n' +
'        <li><a href="/uf">UF</a></li>\n' +
'        <li><a href="/utm">UTM</a></li>\n' +
'        <li><a href="/dolar">Dólar</a></li>\n' +
'        <li><a href="/euro">Euro</a></li>\n' +
'        <li><a href="/calculadora">Calculadora</a></li>\n' +
'        <li><a href="/convertir">Conversor</a></li>\n' +
'        <li><a href="/arriendo">Reajuste Arriendo</a></li>\n' +
'        <li><a href="/hipotecas">Hipotecas</a></li>\n' +
'        <li><a href="/sueldo-neto">Sueldo Líquido</a></li>\n' +
'        <li><a href="/about">Acerca de</a></li>\n' +
'        <li><a href="/quienes-somos">Quiénes Somos</a></li>\n' +
'        <li><a href="/privacidad">Privacidad</a></li>\n' +
'        <li><a href="/contacto">Contacto</a></li>\n' +
'        <li><a href="https://las40horas.cl" rel="noopener">Calcula tu finiquito</a></li>\n' +
'      </ul>\n' +
'      <p class="site-footer__copy">&copy; 2026 UF Hoy</p>\n' +
'      <p class="site-footer__source">Fuente: <a href="https://mindicador.cl" rel="noopener">mindicador.cl</a> &mdash; Banco Central de Chile</p>\n' +
'    </div>\n' +
'  </footer>\n' +
'  <script defer src="/js/theme.js"></script>\n' +
'</body>\n' +
'</html>';
}

export function htmlResponse(html, status) {
  return new Response(html, {
    status: status || 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
      'X-Robots-Tag': 'noai, noimageai'
    }
  });
}

export function notFoundResponse(mensaje, backHref, backLabel) {
  var html = htmlShell({
    title: 'Página no encontrada | dolaruf.cl',
    desc: 'La página solicitada no existe.',
    canonical: 'https://dolaruf.cl' + backHref,
    breadcrumb: '<a href="/">Inicio</a> <span>&rsaquo;</span> No encontrado',
    main:
      '<h1>Página no encontrada</h1>' +
      '<p>' + esc(mensaje) + '</p>' +
      '<p><a href="' + esc(backHref) + '">' + esc(backLabel) + '</a></p>'
  });
  return new Response(html, {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex' }
  });
}

// ─── Render compartido para paginas mensuales de tipo de cambio (dolar/euro) ──

export async function renderMesCambio(context, cfg) {
  var slug = context.params.mes;
  var p = parseMesSlug(slug);
  if (!p) {
    return notFoundResponse('No existe esa página de ' + cfg.nombre + ' mensual. El formato es ' +
      cfg.base + '/junio-2026.', cfg.base, 'Ver ' + cfg.nombre + ' hoy');
  }
  if (slug !== p.slug) {
    return Response.redirect('https://dolaruf.cl' + cfg.base + '/' + p.slug, 301);
  }

  var data = null;
  try {
    data = await context.env.CACHE_KV.get(cfg.kvKey, { type: 'json' });
  } catch (e) { /* KV abajo -> 404 suave */ }
  var serie = data && data[cfg.kvKey] && data[cfg.kvKey].serie365 ? data[cfg.kvKey].serie365 : [];

  var hoy = hoySantiago();

  // Filtrar dias del mes pedido (serie viene mas reciente primero).
  // V4: descartar fechas futuras — mindicador arrastra el punto D+1 del BCCh
  // (el observado publicado hoy rige manana); mostrarlo fechaba la pagina en
  // el futuro y contaminaba el promedio. Solo aplica a dolar/euro (esta
  // funcion no se usa para UF, cuyas fechas futuras SI son validas).
  var rows = [];
  for (var i = serie.length - 1; i >= 0; i--) {
    if (serie[i].fecha && serie[i].fecha.slice(0, 7) === p.ym && serie[i].valor != null &&
        serie[i].fecha.slice(0, 10) <= hoy) {
      rows.push(serie[i]);
    }
  }
  if (!rows.length) {
    return notFoundResponse('Aún no hay datos de ' + cfg.nombre + ' para ' +
      MESES[p.mesIdx] + ' ' + p.anio + '.', cfg.base, 'Ver ' + cfg.nombre + ' hoy');
  }
  // No depender del orden de la serie en KV
  rows.sort(function (a, b) { return a.fecha < b.fecha ? -1 : 1; });

  var suma = 0, min = rows[0], max = rows[0];
  for (var j = 0; j < rows.length; j++) {
    suma += rows[j].valor;
    if (rows[j].valor < min.valor) min = rows[j];
    if (rows[j].valor > max.valor) max = rows[j];
  }
  var promedio = suma / rows.length;
  var primero = rows[0], ultimo = rows[rows.length - 1];
  var varMes = primero.valor !== 0 ? (ultimo.valor - primero.valor) / primero.valor * 100 : 0;

  var enCurso = p.ym === hoy.slice(0, 7);
  var mesAnio = MESES[p.mesIdx] + ' ' + p.anio;
  // V6: mes cerrado con pocos dias de dato (la serie365 no cubre el mes
  // completo, ej. enero-2025) — la plantilla debe decirlo explicitamente
  // en vez de presentar "Promedio [Mes]" con 3 puntos como cifra del mes.
  var incompleto = !enCurso && rows.length < 15;
  var desdeCorta = fechaCorta(primero.fecha);

  // Navegacion mes anterior / siguiente (solo si hay datos, sin fechas futuras)
  var mesesConDatos = {};
  for (var k = 0; k < serie.length; k++) {
    if (serie[k].fecha && serie[k].fecha.slice(0, 10) <= hoy) {
      mesesConDatos[serie[k].fecha.slice(0, 7)] = true;
    }
  }
  var prevIdx = (p.mesIdx + 11) % 12, prevAnio = p.mesIdx === 0 ? p.anio - 1 : p.anio;
  var nextIdx = (p.mesIdx + 1) % 12, nextAnio = p.mesIdx === 11 ? p.anio + 1 : p.anio;
  var prevYm = prevAnio + '-' + pad2(prevIdx + 1);
  var nextYm = nextAnio + '-' + pad2(nextIdx + 1);

  var nav = '<p class="card__meta">';
  if (mesesConDatos[prevYm]) {
    nav += '<a href="' + cfg.base + '/' + mesSlug(prevIdx) + '-' + prevAnio + '">&larr; ' + MESES[prevIdx] + ' ' + prevAnio + '</a> &nbsp;·&nbsp; ';
  }
  nav += '<a href="' + cfg.base + '">' + cfg.nombre + ' hoy</a>';
  if (mesesConDatos[nextYm]) {
    nav += ' &nbsp;·&nbsp; <a href="' + cfg.base + '/' + mesSlug(nextIdx) + '-' + nextAnio + '">' + MESES[nextIdx] + ' ' + nextAnio + ' &rarr;</a>';
  }
  nav += '</p>';

  // S2 (v1.5 fase 4): contenido unico por mes contra el thin content.
  // TODO derivado de la propia serie365 (aritmetica pura) — cero hechos
  // externos ("la Fed", "el cobre") que no podemos verificar desde aqui.
  function statsMes(ym) {
    var s = 0, n = 0, mn = null, mx = null;
    for (var q = 0; q < serie.length; q++) {
      if (serie[q].fecha && serie[q].fecha.slice(0, 7) === ym && serie[q].valor != null &&
          serie[q].fecha.slice(0, 10) <= hoy) {
        s += serie[q].valor; n++;
        if (mn == null || serie[q].valor < mn) mn = serie[q].valor;
        if (mx == null || serie[q].valor > mx) mx = serie[q].valor;
      }
    }
    return n ? { promedio: s / n, dias: n, min: mn, max: mx } : null;
  }

  var mesPrevNombre = MESES[prevIdx] + ' ' + prevAnio;
  var stPrev = statsMes(prevYm);
  var ymAnioAnt = (p.anio - 1) + '-' + pad2(p.mesIdx + 1);
  var stAnioAnt = statsMes(ymAnioAnt);
  var mesAnioAntNombre = MESES[p.mesIdx] + ' ' + (p.anio - 1);
  var etiquetaActual = enCurso ? ' (con los datos disponibles hasta ahora)' :
    (incompleto ? ' (parcial, ' + rows.length + ' días con dato)' : '');

  var compHtml = '';
  if (stPrev) {
    var dPrev = stPrev.promedio !== 0 ? (promedio - stPrev.promedio) / stPrev.promedio * 100 : 0;
    var linkPrev = '<a href="' + cfg.base + '/' + mesSlug(prevIdx) + '-' + prevAnio + '">' +
      mesPrevNombre.toLowerCase() + '</a>';
    compHtml += '<p>Frente a ' + linkPrev + ', cuando el ' + cfg.nombre.toLowerCase() +
      ' promedió $' + fmtDecimales(stPrev.promedio, 2) + ' en ' + stPrev.dias +
      ' días hábiles, el promedio de ' + mesAnio.toLowerCase() + etiquetaActual +
      ' quedó ' + (Math.abs(dPrev) < 0.05
        ? 'prácticamente igual (' + fmtVarPct(dPrev) + ')'
        : 'un <strong>' + fmtVarPct(dPrev) + '</strong> ' + (dPrev > 0 ? 'más arriba' : 'más abajo')) +
      ': una diferencia de $' + fmtDecimales(Math.abs(promedio - stPrev.promedio), 2) +
      ' por dólar de promedio entre ambos meses.</p>';
  }
  if (stAnioAnt) {
    var dAnio = stAnioAnt.promedio !== 0 ? (promedio - stAnioAnt.promedio) / stAnioAnt.promedio * 100 : 0;
    compHtml += '<p>La comparación interanual: en ' + mesAnioAntNombre.toLowerCase() +
      (stAnioAnt.dias < 15 ? ' (promedio parcial de ' + stAnioAnt.dias + ' días con dato en nuestra serie)' : '') +
      ' el ' + cfg.nombre.toLowerCase() + ' promedió $' + fmtDecimales(stAnioAnt.promedio, 2) +
      ', es decir, un año después el promedio está <strong>' + fmtVarPct(dAnio) + '</strong> ' +
      (dAnio >= 0 ? 'por encima' : 'por debajo') + ' de esa referencia.</p>';
  }
  var rango = max.valor - min.valor;
  var rangoPct = promedio !== 0 ? rango / promedio * 100 : 0;
  compHtml += '<p>La amplitud del mes' + (enCurso || incompleto ? ' con los días disponibles' : '') +
    ': entre el día más bajo ($' + fmtDecimales(min.valor, 2) + ' el ' + fechaCorta(min.fecha) +
    ') y el más alto ($' + fmtDecimales(max.valor, 2) + ' el ' + fechaCorta(max.fecha) +
    ') hubo una diferencia de <strong>$' + fmtDecimales(rango, 2) + '</strong>, equivalente al ' +
    fmtDecimales(rangoPct, 1).replace('.', ',') + '% del promedio. En total el Banco Central publicó ' +
    rows.length + ' valores del ' + cfg.queEs + ' en el período (solo días hábiles: el valor del ' +
    'viernes rige también sábado, domingo y festivos).</p>';

  // FAQ visible (mismo contenido que el JSON-LD FAQPage, requisito de Google
  // para rich results) — respuestas 100% derivadas de la serie
  var faqCierre = enCurso
    ? ('Va en $' + fmtDecimales(ultimo.valor, 2) + ' al ' + fechaCorta(ultimo.fecha) +
       ' (mes en curso). Partió en $' + fmtDecimales(primero.valor, 2) + ' el ' + fechaCorta(primero.fecha) +
       ', una variación de ' + fmtVarPct(varMes) + ' hasta ahora.')
    : ('Cerró en $' + fmtDecimales(ultimo.valor, 2) + ' el ' + fechaCorta(ultimo.fecha) +
       (incompleto ? ' (último día con dato disponible)' : '') +
       '. Partió en $' + fmtDecimales(primero.valor, 2) + ' el ' + fechaCorta(primero.fecha) +
       ', una variación de ' + fmtVarPct(varMes) + ' entre ambos días.');
  var faqPromedio = incompleto
    ? ('El ' + cfg.nombre.toLowerCase() + ' promedió $' + fmtDecimales(promedio, 2) +
       ' en los últimos ' + rows.length + ' días de ' + mesAnio.toLowerCase() +
       ' con dato disponible (desde el ' + desdeCorta + '), según el Banco Central de Chile.')
    : ('El ' + cfg.nombre.toLowerCase() + ' promedió $' + fmtDecimales(promedio, 2) +
       ' en ' + mesAnio.toLowerCase() + ', según el Banco Central de Chile.');
  var faqMinMax = 'El mínimo fue $' + fmtDecimales(min.valor, 2) + ' (' + fechaCorta(min.fecha) +
    ') y el máximo $' + fmtDecimales(max.valor, 2) + ' (' + fechaCorta(max.fecha) +
    '), una variación de ' + fmtVarPct(varMes) +
    (incompleto ? ' entre los días con dato disponible.' : ' en el mes.');
  var faqHtml =
    '<section class="section"><h2>Preguntas frecuentes — ' + cfg.nombre.toLowerCase() + ' ' + mesAnio.toLowerCase() + '</h2>' +
    '<details open><summary>¿Cuál fue el valor promedio del ' + cfg.nombre.toLowerCase() + ' en ' + mesAnio.toLowerCase() + '?</summary>' +
    '<p>' + faqPromedio + '</p></details>' +
    '<details><summary>¿Cuál fue el valor mínimo y máximo del ' + cfg.nombre.toLowerCase() + ' en ' + mesAnio.toLowerCase() + '?</summary>' +
    '<p>' + faqMinMax + '</p></details>' +
    '<details><summary>¿En cuánto ' + (enCurso ? 'va' : 'cerró') + ' el ' + cfg.nombre.toLowerCase() +
    ' en ' + mesAnio.toLowerCase() + '?</summary><p>' + faqCierre + '</p></details>' +
    '</section>';

  // Orden cronologico ascendente (1 del mes primero)
  var tabla = '<table class="table"><thead><tr><th>Fecha</th><th>Valor</th></tr></thead><tbody>';
  for (var r = 0; r < rows.length; r++) {
    tabla += '<tr><td>' + esc(fechaCorta(rows[r].fecha)) + '</td><td>$' + fmtDecimales(rows[r].valor, 2) + '</td></tr>';
  }
  tabla += '</tbody></table>';

  // Etiquetas honestas para promedio/variacion segun cobertura del mes
  var promedioLabel = incompleto
    ? 'Promedio de los últimos ' + rows.length + ' días de ' + mesAnio + ' (datos disponibles desde el ' + desdeCorta + ')'
    : 'Promedio ' + mesAnio;

  var title = cfg.nombre + ' ' + mesAnio + ' en Chile: Promedio, Mínimo y Máximo';
  var desc = incompleto
    ? (cfg.nombre + ' observado en ' + mesAnio.toLowerCase() + ' (' + rows.length + ' días con dato, desde el ' +
       desdeCorta + '): promedio $' + fmtMiles(promedio) + ', mínimo $' + fmtMiles(min.valor) +
       ', máximo $' + fmtMiles(max.valor) + '. Valores del Banco Central.')
    : (cfg.nombre + ' observado en ' + mesAnio.toLowerCase() + ': promedio $' + fmtMiles(promedio) +
       ', mínimo $' + fmtMiles(min.valor) + ', máximo $' + fmtMiles(max.valor) +
       ' (' + fmtVarPct(varMes) + ' en el mes). Valores diarios del Banco Central.');
  var canonical = 'https://dolaruf.cl' + cfg.base + '/' + p.slug;

  var introP = incompleto
    ? ('<p>Para <strong>' + mesAnio.toLowerCase() + '</strong> solo hay <strong>' + rows.length +
       ' días hábiles con dato</strong> disponibles, desde el ' + fechaLarga(primero.fecha) + '. ' +
       'En esos días el ' + cfg.queEs + ' promedió <strong>$' + fmtDecimales(promedio, 2) + '</strong> pesos chilenos: ' +
       'el primer dato disponible fue $' + fmtDecimales(primero.valor, 2) + ' (' + fechaCorta(primero.fecha) + ') y ' +
       'el último $' + fmtDecimales(ultimo.valor, 2) + ' (' + fechaCorta(ultimo.fecha) + '), ' +
       'una variación de <strong>' + fmtVarPct(varMes) + '</strong> entre esos días. Fuente: Banco Central de Chile.</p>')
    : ('<p>El ' + cfg.queEs + ' en <strong>' + mesAnio.toLowerCase() + '</strong>' +
       (enCurso ? ' (mes en curso, datos al ' + fechaLarga(ultimo.fecha) + ')' : '') +
       ' promedió <strong>$' + fmtDecimales(promedio, 2) + '</strong> pesos chilenos. ' +
       'Partió el mes en $' + fmtDecimales(primero.valor, 2) + ' (' + fechaCorta(primero.fecha) + ') y ' +
       (enCurso ? 'va en' : 'cerró en') + ' $' + fmtDecimales(ultimo.valor, 2) + ' (' + fechaCorta(ultimo.fecha) + '), ' +
       'una variación de <strong>' + fmtVarPct(varMes) + '</strong>. Fuente: Banco Central de Chile.</p>');

  var resumenP = incompleto
    ? ('<p>De ' + mesAnio.toLowerCase() + ' solo se dispone de los últimos ' + rows.length +
       ' días hábiles (desde el ' + desdeCorta + '), por lo que las cifras no representan el mes completo. ' +
       'En esos días el ' + cfg.nombre.toLowerCase() + ' promedió <strong>$' + fmtDecimales(promedio, 2) +
       '</strong>, con un mínimo de $' + fmtDecimales(min.valor, 2) + ' (' + fechaCorta(min.fecha) + ') y un máximo de $' +
       fmtDecimales(max.valor, 2) + ' (' + fechaCorta(max.fecha) + '). ')
    : ('<p>Durante ' + mesAnio.toLowerCase() + ' el ' + cfg.nombre.toLowerCase() + ' ' +
       (varMes > 0.3 ? 'subió' : (varMes < -0.3 ? 'bajó' : 'se mantuvo estable')) +
       ' un <strong>' + fmtVarPct(varMes) + '</strong>, con un promedio de <strong>$' + fmtDecimales(promedio, 2) +
       '</strong>. El valor más bajo del mes fue $' + fmtDecimales(min.valor, 2) + ' (' + fechaCorta(min.fecha) + ') y el más alto $' +
       fmtDecimales(max.valor, 2) + ' (' + fechaCorta(max.fecha) + '). ');

  var main =
    '<h1>' + cfg.nombre + ' en ' + mesAnio + '</h1>' +
    introP +
    '<section class="section"><div class="card card--highlight">' +
    '<p class="card__meta">' + promedioLabel + '</p>' +
    '<p class="card__value">$' + fmtDecimales(promedio, 2) + '</p>' +
    '<p class="card__meta">Mínimo: $' + fmtDecimales(min.valor, 2) + ' (' + fechaCorta(min.fecha) + ') · ' +
    'Máximo: $' + fmtDecimales(max.valor, 2) + ' (' + fechaCorta(max.fecha) + ')</p>' +
    '</div></section>' +
    nav +
    '<section class="section"><h2>Valor diario — ' + mesAnio + '</h2>' + tabla + '</section>' +
    '<section class="section"><h2>¿Qué pasó con el ' + cfg.nombre.toLowerCase() + ' en ' + mesAnio.toLowerCase() + '?</h2>' +
    resumenP +
    'El ' + cfg.queEs + ' lo publica el Banco Central de Chile cada día hábil. ' +
    'Para convertir cualquier monto usa la <a href="/calculadora">calculadora</a>, ' +
    'o revisa <a href="' + cfg.base + '">' + cfg.nombre.toLowerCase() + ' hoy</a>.</p></section>' +
    '<section class="section"><h2>' + cfg.nombre + ' de ' + mesAnio.toLowerCase() +
    ' comparado con otros meses</h2>' + compHtml + '</section>' +
    faqHtml +
    '<p class="card__meta">Ver también: <a href="' + cfg.base + '">' + cfg.nombre + ' hoy</a> · ' +
    '<a href="/calculadora">Calculadora</a> · <a href="/comparador-dolar">Dónde cambiar más barato</a></p>';

  var html = htmlShell({
    title: title,
    desc: desc,
    canonical: canonical,
    breadcrumb: '<a href="/">Inicio</a> <span>&rsaquo;</span> <a href="' + cfg.base + '">' +
      cfg.nombre + '</a> <span>&rsaquo;</span> ' + mesAnio,
    main: main,
    jsonld: [{
      '@type': 'BreadcrumbList',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Inicio', 'item': 'https://dolaruf.cl/' },
        { '@type': 'ListItem', 'position': 2, 'name': cfg.nombre, 'item': 'https://dolaruf.cl' + cfg.base },
        { '@type': 'ListItem', 'position': 3, 'name': mesAnio, 'item': canonical }
      ]
    }, {
      // Mismo contenido que la FAQ visible (faqHtml) — requisito de Google
      '@type': 'FAQPage',
      'mainEntity': [{
        '@type': 'Question',
        'name': '¿Cuál fue el valor promedio del ' + cfg.nombre.toLowerCase() + ' en ' + mesAnio.toLowerCase() + '?',
        'acceptedAnswer': { '@type': 'Answer', 'text': faqPromedio }
      }, {
        '@type': 'Question',
        'name': '¿Cuál fue el valor mínimo y máximo del ' + cfg.nombre.toLowerCase() + ' en ' + mesAnio.toLowerCase() + '?',
        'acceptedAnswer': { '@type': 'Answer', 'text': faqMinMax }
      }, {
        '@type': 'Question',
        'name': '¿En cuánto ' + (enCurso ? 'va' : 'cerró') + ' el ' + cfg.nombre.toLowerCase() + ' en ' + mesAnio.toLowerCase() + '?',
        'acceptedAnswer': { '@type': 'Answer', 'text': faqCierre }
      }]
    }]
  });
  return htmlResponse(html);
}
