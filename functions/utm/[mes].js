/* functions/utm/[mes].js — pagina programatica mensual: /utm/junio-2026
   Lee KV "utm" (serie 12 meses). La gente busca tambien el mes anterior
   ("utm mayo 2026"), por eso cada mes tiene su URL. */

import {
  MESES, mesSlug, parseMesSlug, hoySantiago,
  fmtMiles, fmtVarPct, esc, htmlShell, htmlResponse, notFoundResponse
} from '../_lib/indicador.js';

function pad2(n) { return (n < 10 ? '0' : '') + n; }

export async function onRequestGet(context) {
  var slug = context.params.mes;
  var p = parseMesSlug(slug);
  if (!p) {
    return notFoundResponse('No existe esa página de UTM. El formato es /utm/junio-2026.',
      '/utm', 'Ver valor UTM hoy');
  }
  if (slug !== p.slug) {
    return Response.redirect('https://dolaruf.cl/utm/' + p.slug, 301);
  }

  var data = null;
  try {
    data = await context.env.CACHE_KV.get('utm', { type: 'json' });
  } catch (e) { /* KV abajo -> 404 suave */ }
  var serie = data && data.utm && data.utm.serie ? data.utm.serie : [];

  var valores = {};
  for (var i = 0; i < serie.length; i++) {
    if (serie[i].fecha && serie[i].valor != null) valores[serie[i].fecha.slice(0, 7)] = serie[i].valor;
  }

  var valor = valores[p.ym];
  if (valor == null) {
    return notFoundResponse('Aún no hay valor UTM publicado para ' + MESES[p.mesIdx] + ' ' + p.anio +
      '. La UTM de cada mes se publica a mediados del mes anterior.', '/utm', 'Ver valor UTM hoy');
  }

  var mesAnio = MESES[p.mesIdx] + ' ' + p.anio;
  var hoy = hoySantiago();
  var esActual = p.ym === hoy.slice(0, 7);

  var prevIdx = (p.mesIdx + 11) % 12, prevAnio = p.mesIdx === 0 ? p.anio - 1 : p.anio;
  var nextIdx = (p.mesIdx + 1) % 12, nextAnio = p.mesIdx === 11 ? p.anio + 1 : p.anio;
  var prevYm = prevAnio + '-' + pad2(prevIdx + 1);
  var nextYm = nextAnio + '-' + pad2(nextIdx + 1);
  var valorPrev = valores[prevYm];

  var variacionHtml = '';
  if (valorPrev != null) {
    var dif = valor - valorPrev;
    var pct = valorPrev ? dif / valorPrev * 100 : 0;
    variacionHtml = 'Respecto a ' + MESES[prevIdx].toLowerCase() + ' ($' + fmtMiles(valorPrev) + '), ' +
      (dif >= 0 ? 'subió' : 'bajó') + ' <strong>$' + fmtMiles(Math.abs(dif)) + '</strong> (' + fmtVarPct(pct) + ').';
  }

  // Conversiones del mes
  var montos = [0.5, 1, 2, 5, 10, 20];
  var conv = '<table class="table"><thead><tr><th>UTM</th><th>Pesos chilenos</th></tr></thead><tbody>';
  for (var c = 0; c < montos.length; c++) {
    var label = montos[c] === 0.5 ? '0,5' : String(montos[c]);
    conv += '<tr><td>' + label + ' UTM</td><td>$' + fmtMiles(montos[c] * valor) + '</td></tr>';
  }
  conv += '</tbody></table>';

  // Tabla 12 meses con links (malla interna)
  var tabla12 = '<table class="table"><thead><tr><th>Mes</th><th>Valor UTM</th></tr></thead><tbody>';
  for (var s = 0; s < serie.length; s++) {
    var ym = serie[s].fecha.slice(0, 7);
    var mIdx = parseInt(ym.slice(5, 7), 10) - 1;
    var anio = parseInt(ym.slice(0, 4), 10);
    var nombre = MESES[mIdx] + ' ' + anio;
    var celda = ym === p.ym
      ? '<strong>' + nombre + '</strong>'
      : '<a href="/utm/' + mesSlug(mIdx) + '-' + anio + '">' + nombre + '</a>';
    tabla12 += '<tr' + (ym === p.ym ? ' style="background:var(--color-surface-2,rgba(5,150,105,.08))"' : '') + '>' +
      '<td>' + celda + '</td><td>$' + fmtMiles(serie[s].valor) + '</td></tr>';
  }
  tabla12 += '</tbody></table>';

  var nav = '<p class="card__meta">';
  if (valores[prevYm] != null) nav += '<a href="/utm/' + mesSlug(prevIdx) + '-' + prevAnio + '">&larr; UTM ' + MESES[prevIdx] + ' ' + prevAnio + '</a> &nbsp;·&nbsp; ';
  nav += '<a href="/utm">UTM hoy</a>';
  if (valores[nextYm] != null) nav += ' &nbsp;·&nbsp; <a href="/utm/' + mesSlug(nextIdx) + '-' + nextAnio + '">UTM ' + MESES[nextIdx] + ' ' + nextAnio + ' &rarr;</a>';
  nav += '</p>';

  // S2 (v1.5 fase 4): contenido unico por mes contra el thin content.
  // Todo derivado de la serie de 12 meses en KV (aritmetica pura) — cero
  // hechos externos que no podamos verificar desde aqui.
  function nombreYm(ym) {
    return MESES[parseInt(ym.slice(5, 7), 10) - 1] + ' ' + ym.slice(0, 4);
  }
  var yms = Object.keys(valores).sort();
  var ymPrimero = yms[0], ymUltimo = yms[yms.length - 1];
  var ymMin = ymPrimero, ymMax = ymPrimero;
  for (var y = 0; y < yms.length; y++) {
    if (valores[yms[y]] < valores[ymMin]) ymMin = yms[y];
    if (valores[yms[y]] > valores[ymMax]) ymMax = yms[y];
  }
  var ymAnioAnt = (p.anio - 1) + '-' + pad2(p.mesIdx + 1);
  var vAnioAnt = valores[ymAnioAnt];

  var compHtml = '<p>La UTM no cambia día a día como el dólar: el SII publica un único valor ' +
    'para cada mes, y el de <strong>' + mesAnio.toLowerCase() + '</strong> ($' + fmtMiles(valor) +
    ') rige por igual del 1 al último día del mes para multas, impuestos, aranceles y ' +
    'umbrales tributarios expresados en UTM.</p>';
  if (vAnioAnt != null && ymAnioAnt !== p.ym) {
    var difAnio = valor - vAnioAnt;
    var pctAnio = vAnioAnt ? difAnio / vAnioAnt * 100 : 0;
    compHtml += '<p>Comparación interanual: en ' + nombreYm(ymAnioAnt).toLowerCase() +
      ' la UTM era de $' + fmtMiles(vAnioAnt) + ', así que en doce meses ' +
      (difAnio >= 0 ? 'subió' : 'bajó') + ' <strong>$' + fmtMiles(Math.abs(difAnio)) +
      '</strong> (' + fmtVarPct(pctAnio) + '), reflejo de la inflación acumulada del período: ' +
      'la UTM se reajusta cada mes según la variación del IPC.</p>';
  }
  compHtml += '<p>En los ' + yms.length + ' meses de nuestra serie (' +
    nombreYm(ymPrimero).toLowerCase() + ' a ' + nombreYm(ymUltimo).toLowerCase() +
    '), el valor más bajo fue $' + fmtMiles(valores[ymMin]) + ' en ' + nombreYm(ymMin).toLowerCase() +
    ' y el más alto $' + fmtMiles(valores[ymMax]) + ' en ' + nombreYm(ymMax).toLowerCase() + '.';
  if (p.ym !== ymPrimero) {
    var difAcum = valor - valores[ymPrimero];
    var pctAcum = valores[ymPrimero] ? difAcum / valores[ymPrimero] * 100 : 0;
    compHtml += ' Desde ' + nombreYm(ymPrimero).toLowerCase() + ' ($' + fmtMiles(valores[ymPrimero]) +
      ') hasta ' + mesAnio.toLowerCase() + ', la UTM acumula una variación de <strong>' +
      fmtVarPct(pctAcum) + '</strong> ($' + fmtMiles(Math.abs(difAcum)) + ' por unidad).';
  } else {
    var difAcum2 = valores[ymUltimo] - valor;
    var pctAcum2 = valor ? difAcum2 / valor * 100 : 0;
    compHtml += ' ' + mesAnio + ' es el mes más antiguo de la serie: de aquí a ' +
      nombreYm(ymUltimo).toLowerCase() + ' la UTM varió ' + fmtVarPct(pctAcum2) + '.';
  }
  compHtml += '</p>';

  // FAQ visible = mismo contenido que el JSON-LD FAQPage (requisito de Google)
  var faqQ1Name = '¿Cuál es el valor de la UTM en ' + MESES[p.mesIdx].toLowerCase() + ' de ' + p.anio + '?';
  var faqQ1Text = 'El valor de la UTM de ' + MESES[p.mesIdx].toLowerCase() + ' de ' + p.anio +
    ' es $' + fmtMiles(valor) + ' pesos chilenos, según el SII.';
  var faqQ2Name, faqQ2Text;
  if (valorPrev != null) {
    var difFaq = valor - valorPrev;
    var pctFaq = valorPrev ? difFaq / valorPrev * 100 : 0;
    faqQ2Name = '¿Cuánto varió la UTM en ' + mesAnio.toLowerCase() + ' respecto al mes anterior?';
    faqQ2Text = 'Respecto a ' + MESES[prevIdx].toLowerCase() + ' de ' + prevAnio + ' ($' + fmtMiles(valorPrev) +
      '), la UTM ' + (difFaq >= 0 ? 'subió' : 'bajó') + ' $' + fmtMiles(Math.abs(difFaq)) +
      ' (' + fmtVarPct(pctFaq) + '), quedando en $' + fmtMiles(valor) + '.';
  } else {
    faqQ2Name = '¿Entre qué valores se movió la UTM en los últimos 12 meses?';
    faqQ2Text = 'En nuestra serie de ' + yms.length + ' meses, el mínimo fue $' + fmtMiles(valores[ymMin]) +
      ' (' + nombreYm(ymMin).toLowerCase() + ') y el máximo $' + fmtMiles(valores[ymMax]) +
      ' (' + nombreYm(ymMax).toLowerCase() + ').';
  }
  var faqHtml =
    '<section class="section"><h2>Preguntas frecuentes — UTM ' + mesAnio.toLowerCase() + '</h2>' +
    '<details open><summary>' + faqQ1Name + '</summary><p>' + faqQ1Text + '</p></details>' +
    '<details><summary>' + faqQ2Name + '</summary><p>' + faqQ2Text + '</p></details>' +
    '</section>';

  var title = 'Valor UTM ' + mesAnio + ': $' + fmtMiles(valor);
  var desc = 'La UTM de ' + mesAnio.toLowerCase() + ' es $' + fmtMiles(valor) +
    ' según el SII. Conversión UTM a pesos, variación mensual y tabla últimos 12 meses.';
  var canonical = 'https://dolaruf.cl/utm/' + p.slug;

  var main =
    '<h1>Valor UTM ' + mesAnio + '</h1>' +
    '<section class="section" aria-label="Valor UTM del mes"><div class="card card--highlight">' +
    '<p class="card__meta">UTM ' + mesAnio + (esActual ? ' (mes actual)' : '') + '</p>' +
    '<p class="card__value" style="font-size:var(--text-hero)">$' + fmtMiles(valor) + '</p>' +
    '</div></section>' +
    '<p>La Unidad Tributaria Mensual de <strong>' + mesAnio.toLowerCase() +
    '</strong> es de <strong>$' + fmtMiles(valor) + '</strong> pesos chilenos. ' + variacionHtml +
    ' La UTM se usa para multas, impuestos y trámites; se reajusta cada mes según el IPC.</p>' +
    nav +
    '<section class="section"><h2>Conversión UTM a pesos — ' + mesAnio + '</h2>' + conv +
    '<p class="card__meta">Multas de tránsito y equivalencias completas en <a href="/utm">la página de UTM</a>.</p></section>' +
    '<section class="section"><h2>UTM últimos 12 meses</h2>' + tabla12 + '</section>' +
    '<section class="section"><h2>La UTM de ' + mesAnio.toLowerCase() + ' en contexto</h2>' +
    compHtml + '</section>' +
    faqHtml +
    '<p class="card__meta">Ver también: <a href="/utm">UTM hoy</a> · <a href="/ipc">IPC</a> · ' +
    '<a href="/calculadora">Calculadora</a></p>';

  var html = htmlShell({
    title: title,
    desc: desc,
    canonical: canonical,
    breadcrumb: '<a href="/">Inicio</a> <span>&rsaquo;</span> <a href="/utm">UTM</a> <span>&rsaquo;</span> ' + mesAnio,
    main: main,
    jsonld: [{
      '@type': 'BreadcrumbList',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Inicio', 'item': 'https://dolaruf.cl/' },
        { '@type': 'ListItem', 'position': 2, 'name': 'UTM', 'item': 'https://dolaruf.cl/utm' },
        { '@type': 'ListItem', 'position': 3, 'name': 'UTM ' + mesAnio, 'item': canonical }
      ]
    }, {
      // Mismo contenido que la FAQ visible (faqHtml) — requisito de Google
      '@type': 'FAQPage',
      'mainEntity': [{
        '@type': 'Question',
        'name': faqQ1Name,
        'acceptedAnswer': { '@type': 'Answer', 'text': faqQ1Text }
      }, {
        '@type': 'Question',
        'name': faqQ2Name,
        'acceptedAnswer': { '@type': 'Answer', 'text': faqQ2Text }
      }]
    }]
  });
  return htmlResponse(html);
}
