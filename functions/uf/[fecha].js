/* functions/uf/[fecha].js — pagina programatica por dia: /uf/12-de-junio-2026
   Lee KV "uf" (serie365 incluye valores futuros — la UF se publica adelantada).
   Variantes de slug (05-de-junio, 12-junio) redirigen 301 al canonico. */

import {
  MESES, mesSlug, parseFechaSlug, hoySantiago, diaSemana,
  fmtDecimales, fmtMiles, fmtVarPct, esc, htmlShell, htmlResponse, notFoundResponse
} from '../_lib/indicador.js';

function pad2(n) { return (n < 10 ? '0' : '') + n; }

export async function onRequestGet(context) {
  var slug = context.params.fecha;
  var p = parseFechaSlug(slug);
  if (!p) {
    return notFoundResponse('No existe esa página de UF. El formato es /uf/12-de-junio-2026.',
      '/uf', 'Ver valor UF hoy');
  }
  if (slug !== p.slug) {
    return Response.redirect('https://dolaruf.cl/uf/' + p.slug, 301);
  }

  var data = null;
  try {
    data = await context.env.CACHE_KV.get('uf', { type: 'json' });
  } catch (e) { /* KV abajo -> 404 suave */ }
  var serie = data && data.uf && data.uf.serie365 ? data.uf.serie365 : [];

  var valores = {};
  for (var i = 0; i < serie.length; i++) {
    if (serie[i].fecha && serie[i].valor != null) valores[serie[i].fecha] = serie[i].valor;
  }

  var valor = valores[p.iso];
  if (valor == null) {
    return notFoundResponse('El valor UF del ' + p.dia + ' de ' + mesSlug(p.mesIdx) + ' de ' + p.anio +
      ' aún no está publicado por el Banco Central (se publica el día 9 de cada mes para el período ' +
      'que va del 10 al 9 del mes siguiente).', '/uf', 'Ver valor UF hoy');
  }

  var hoy = hoySantiago();
  var esFuturo = p.iso > hoy;
  var esHoy = p.iso === hoy;
  var fechaLarga = p.dia + ' de ' + MESES[p.mesIdx] + ' ' + p.anio;
  var dow = diaSemana(p.iso);

  // Dia anterior / siguiente (calendario continuo)
  var dAnt = new Date(Date.UTC(p.anio, p.mesIdx, p.dia - 1));
  var dSig = new Date(Date.UTC(p.anio, p.mesIdx, p.dia + 1));
  var isoAnt = dAnt.getUTCFullYear() + '-' + pad2(dAnt.getUTCMonth() + 1) + '-' + pad2(dAnt.getUTCDate());
  var isoSig = dSig.getUTCFullYear() + '-' + pad2(dSig.getUTCMonth() + 1) + '-' + pad2(dSig.getUTCDate());
  var slugAnt = dAnt.getUTCDate() + '-de-' + mesSlug(dAnt.getUTCMonth()) + '-' + dAnt.getUTCFullYear();
  var slugSig = dSig.getUTCDate() + '-de-' + mesSlug(dSig.getUTCMonth()) + '-' + dSig.getUTCFullYear();
  var valorAnt = valores[isoAnt];

  var variacionHtml = '';
  if (valorAnt != null) {
    var dif = valor - valorAnt;
    var pct = valorAnt ? dif / valorAnt * 100 : 0;
    if (dif === 0) {
      variacionHtml = 'Respecto al día anterior se mantuvo en el mismo valor ($' +
        fmtDecimales(valorAnt, 2) + ', variación 0,00%).';
    } else {
      variacionHtml = 'Respecto al día anterior ($' + fmtDecimales(valorAnt, 2) + '), la UF ' +
        (dif > 0 ? 'subió' : 'bajó') + ' <strong>$' + fmtDecimales(Math.abs(dif), 2) +
        '</strong> (' + fmtVarPct(pct) + ').';
    }
  }

  // Conversiones rapidas del dia
  var montos = [1, 5, 10, 50, 100, 1000];
  var conv = '<table class="table"><thead><tr><th>UF</th><th>Pesos chilenos</th></tr></thead><tbody>';
  for (var c = 0; c < montos.length; c++) {
    conv += '<tr><td>' + fmtMiles(montos[c]) + ' UF</td><td>$' + fmtMiles(montos[c] * valor) + '</td></tr>';
  }
  conv += '</tbody></table>';

  // Tabla del mes completo con links a cada dia (malla interna)
  var diasMes = new Date(p.anio, p.mesIdx + 1, 0).getDate();
  var mesTabla = '<table class="table"><thead><tr><th>Día</th><th>Valor UF</th></tr></thead><tbody>';
  for (var d = 1; d <= diasMes; d++) {
    var isoD = p.anio + '-' + pad2(p.mesIdx + 1) + '-' + pad2(d);
    var v = valores[isoD];
    if (v == null) continue;
    var slugD = d + '-de-' + mesSlug(p.mesIdx) + '-' + p.anio;
    var celda = d === p.dia
      ? '<strong>' + d + ' de ' + MESES[p.mesIdx] + '</strong>'
      : '<a href="/uf/' + slugD + '">' + d + ' de ' + MESES[p.mesIdx] + '</a>';
    mesTabla += '<tr' + (d === p.dia ? ' style="background:var(--color-surface-2,rgba(5,150,105,.08))"' : '') + '>' +
      '<td>' + celda + '</td><td>$' + fmtDecimales(v, 2) + '</td></tr>';
  }
  mesTabla += '</tbody></table>';

  var navDias = '<p class="card__meta">';
  if (valores[isoAnt] != null) navDias += '<a href="/uf/' + slugAnt + '">&larr; UF ' + slugAnt.replace(/-/g, ' ') + '</a> &nbsp;·&nbsp; ';
  navDias += '<a href="/uf">UF hoy</a>';
  if (valores[isoSig] != null) navDias += ' &nbsp;·&nbsp; <a href="/uf/' + slugSig + '">UF ' + slugSig.replace(/-/g, ' ') + ' &rarr;</a>';
  navDias += '</p>';

  var badgeFuturo = esFuturo
    ? '<p class="card__meta"><strong>Valor oficial ya publicado:</strong> el Banco Central fija la UF ' +
      'por adelantado (el día 9 de cada mes publica los valores hasta el 9 del mes siguiente), ' +
      'por eso este valor futuro es definitivo y no una proyección.</p>'
    : '';

  var title = 'Valor UF ' + fechaLarga + ': $' + fmtDecimales(valor, 2);
  var desc = 'El valor de la UF del ' + dow + ' ' + p.dia + ' de ' + MESES[p.mesIdx].toLowerCase() +
    ' de ' + p.anio + ' es $' + fmtDecimales(valor, 2) +
    ', fijado por el Banco Central de Chile. Conversión UF a pesos y valores de todo el mes.';
  var canonical = 'https://dolaruf.cl/uf/' + p.slug;

  var main =
    '<h1>Valor UF ' + fechaLarga + '</h1>' +
    '<section class="section" aria-label="Valor UF del día"><div class="card card--highlight">' +
    '<p class="card__meta">UF del ' + dow + ' ' + p.dia + ' de ' + MESES[p.mesIdx].toLowerCase() + ' de ' + p.anio +
    (esHoy ? ' (hoy)' : '') + '</p>' +
    '<p class="card__value" style="font-size:var(--text-hero)">$' + fmtDecimales(valor, 2) + '</p>' +
    '</div></section>' +
    badgeFuturo +
    '<p>La Unidad de Fomento del <strong>' + dow + ' ' + p.dia + ' de ' + MESES[p.mesIdx].toLowerCase() +
    ' de ' + p.anio + '</strong> es de <strong>$' + fmtDecimales(valor, 2) +
    '</strong> pesos chilenos, según el Banco Central de Chile. ' + variacionHtml + '</p>' +
    navDias +
    '<section class="section"><h2>Conversión UF a pesos — ' + fechaLarga + '</h2>' + conv +
    '<p class="card__meta">¿Otro monto? Usa la <a href="/calculadora">calculadora UF a pesos</a>.</p></section>' +
    '<section class="section"><h2>Valor UF de cada día — ' + MESES[p.mesIdx] + ' ' + p.anio + '</h2>' +
    mesTabla + '</section>' +
    '<p class="card__meta">Ver también: <a href="/uf">UF hoy y tabla 30 días</a> · ' +
    '<a href="/arriendo">Reajuste de arriendo</a> · <a href="/hipotecas">Simulador hipotecario</a></p>';

  var html = htmlShell({
    title: title,
    desc: desc,
    canonical: canonical,
    breadcrumb: '<a href="/">Inicio</a> <span>&rsaquo;</span> <a href="/uf">UF</a> <span>&rsaquo;</span> ' + fechaLarga,
    main: main,
    jsonld: [{
      '@type': 'BreadcrumbList',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Inicio', 'item': 'https://dolaruf.cl/' },
        { '@type': 'ListItem', 'position': 2, 'name': 'UF', 'item': 'https://dolaruf.cl/uf' },
        { '@type': 'ListItem', 'position': 3, 'name': 'UF ' + fechaLarga, 'item': canonical }
      ]
    }, {
      '@type': 'FAQPage',
      'mainEntity': [{
        '@type': 'Question',
        'name': '¿Cuál es el valor de la UF el ' + p.dia + ' de ' + MESES[p.mesIdx].toLowerCase() + ' de ' + p.anio + '?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': 'El valor de la UF del ' + p.dia + ' de ' + MESES[p.mesIdx].toLowerCase() + ' de ' + p.anio +
            ' es $' + fmtDecimales(valor, 2) + ' pesos chilenos, fijado por el Banco Central de Chile.'
        }
      }]
    }]
  });
  return htmlResponse(html);
}
