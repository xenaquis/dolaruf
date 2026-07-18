// CANON-01: www -> non-www redirect (manejado aqui porque _redirects
// no soporta matching de URL completo con hostname)
// Phase 7: inyeccion edge de title + meta description via HTMLRewriter + KV

var MONTHS_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

var TITLE_PAGES = ['/', '/dolar', '/uf', '/utm', '/euro', '/ipc', '/calculadora'];

// ── Helpers de formato inline (no se puede importar js/fmt.js — es IIFE client-side) ──

function fmtInt(n) {
  // Miles con punto: 985 -> "985", 1040 -> "1.040", 38250 -> "38.250"
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function fmtVariacion(n) {
  // +0,3% o -0,1% (1 decimal, coma, con signo)
  var abs = Math.abs(n).toFixed(1).replace('.', ',');
  return (n >= 0 ? '+' : '-') + abs + '%';
}

function varSeg(n) {
  // " (+0,3%)" o "" si variacion falta/invalida — evita "(-NaN%)" en la desc
  return (typeof n === 'number' && isFinite(n)) ? ' (' + fmtVariacion(n) + ')' : '';
}

function fmtIpc(n) {
  // 0,3% (1 decimal, coma, sin signo — ipc.valor ya es la variacion mensual)
  return n.toFixed(1).replace('.', ',') + '%';
}

function getFechaSantiago() {
  // Intl.DateTimeFormat con timeZone America/Santiago maneja DST automaticamente.
  // Devuelve {dia, mesIdx (0-11), anio} numericos para componer todas las variantes.
  var parts = new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric'
  }).formatToParts(new Date());
  var get = function(type) {
    var p = parts.find(function(x) { return x.type === type; });
    return p ? parseInt(p.value, 10) : NaN;
  };
  var dia = get('day'), mes = get('month'), anio = get('year');
  if (isNaN(dia) || isNaN(mes) || isNaN(anio)) {
    var now = new Date();
    return { dia: now.getDate(), mesIdx: now.getMonth(), anio: now.getFullYear() };
  }
  return { dia: dia, mesIdx: mes - 1, anio: anio };
}

function buildFechas(f) {
  // mesAnio: "Junio 2026" | fechaDia: "12 de Junio 2026" | mesAnterior: "Mayo 2026"
  var prevIdx = (f.mesIdx + 11) % 12;
  var prevAnio = f.mesIdx === 0 ? f.anio - 1 : f.anio;
  return {
    anio: f.anio,
    dia: f.dia,
    mesIdx: f.mesIdx,
    mesAnio: MONTHS_ES[f.mesIdx] + ' ' + f.anio,
    fechaDia: f.dia + ' de ' + MONTHS_ES[f.mesIdx] + ' ' + f.anio,
    mesAnterior: MONTHS_ES[prevIdx] + ' ' + prevAnio,
    ultimoDia: new Date(f.anio, f.mesIdx + 1, 0).getDate()
  };
}

// ── V9: fecha DEL DATO (campo fecha del KV), no la fecha de hoy ───────────────
// Antes: fechaDia = siempre hoy Santiago → Google indexaba "Dólar Hoy: $X | 16
// de Julio" con X del 14 (o IPC de hace 7 meses). Ahora title/desc/inyecciones
// usan la fecha que trae cada indicador. Parseo por split del string — NUNCA
// new Date("YYYY-MM-DD") + getDate() (interpreta UTC y resta un dia en Chile).

function parseFechaDato(iso) {
  if (!iso) return null;
  var p = String(iso).slice(0, 10).split('-');
  if (p.length !== 3) return null;
  var anio = parseInt(p[0], 10), mes = parseInt(p[1], 10), dia = parseInt(p[2], 10);
  if (isNaN(anio) || isNaN(mes) || isNaN(dia) || mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return { dia: dia, mesIdx: mes - 1, anio: anio };
}

/* Etiquetas de fecha para un indicador segun su dato:
   - esHoy  → dato fechado hoy Santiago
   - str    → "15 de Julio 2026" (fecha del dato)
   - tag    → "16 de Julio 2026" si es hoy, "al 15 de Julio 2026" si no
   - hoyOAl → "hoy 16 de julio 2026" / "al 15 de julio 2026" (para prosa/desc)
   Devuelve null si el indicador no trae fecha parseable (caller decide fallback). */
function fechaDato(ind, f) {
  var pf = parseFechaDato(ind && ind.fecha);
  if (!pf) return null;
  var esHoy = !ind.stale && pf.dia === f.dia && pf.mesIdx === f.mesIdx && pf.anio === f.anio;
  var str = pf.dia + ' de ' + MONTHS_ES[pf.mesIdx] + ' ' + pf.anio;
  return {
    esHoy: esHoy,
    stale: !!ind.stale,
    str: str,
    mesAnio: MONTHS_ES[pf.mesIdx] + ' ' + pf.anio,
    mesAbr: MONTHS_ES[pf.mesIdx].slice(0, 3) + ' ' + pf.anio,
    mesIdx: pf.mesIdx,
    anio: pf.anio,
    tag: esHoy ? str : 'al ' + str,
    hoyOAl: (esHoy ? 'hoy ' + str : 'al ' + str).toLowerCase()
  };
}

// ── Builders de title/description por ruta ────────────────────────────────────

function buildStrings(pathname, data, f) {
  if (!data) return null;
  var d = data.dolar, u = data.uf, e = data.euro, i = data.ipc, t = data.utm;
  var fd, fu, fe, fi, ft; // fechas del dato por indicador (pueden ser null)
  switch (pathname) {
    case '/':
      // Homepage mantiene intent comparador — NO duplicar title con /dolar
      if (!d || d.valor == null) return null;
      fd = fechaDato(d, f);
      return {
        title: (fd && fd.stale)
          ? 'Dólar Barato: $' + fmtInt(d.valor) + ' (al ' + fd.str + ') | Casas de Cambio'
          : 'Dólar Barato Hoy: $' + fmtInt(d.valor) + ' | Casas de Cambio ' + f.mesAnio,
        desc: 'Dólar a $' + fmtInt(d.valor) + (fd ? ' ' + fd.hoyOAl : '') +
              '. Compara casas de cambio, fintech y bancos con precios reales. ' +
              'UF, UTM e indicadores Chile.'
      };
    case '/dolar':
      if (!d || d.valor == null) return null;
      fd = fechaDato(d, f);
      if (!fd) return null; // sin fecha del dato no afirmamos "hoy"
      return {
        title: (fd.esHoy ? 'Dólar Hoy Chile: $' : 'Dólar Chile: $') + fmtInt(d.valor) + ' | ' + fd.tag,
        desc: 'Dólar observado $' + fmtInt(d.valor) +
              varSeg(d.variacion) + ' ' + fd.hoyOAl + ' según Banco Central. ' +
              'Tabla 30 días, gráfico y calculadora USD a pesos chilenos.',
        h1: fd.esHoy
          ? 'Dólar Observado Hoy en Chile — ' + fd.str
          : 'Dólar Observado en Chile — al ' + fd.str
      };
    case '/uf':
      if (!u || u.valor == null) return null;
      fu = fechaDato(u, f);
      if (!fu) return null;
      return {
        title: fu.esHoy
          ? 'Valor UF Hoy ' + fu.str + ': $' + fmtInt(u.valor)
          : 'Valor UF al ' + fu.str + ': $' + fmtInt(u.valor),
        desc: 'Valor UF ' + fu.hoyOAl + ' $' + fmtInt(u.valor) +
              varSeg(u.variacion) + '. ' +
              'UF de mañana y de cada día de ' + f.mesAnio.toLowerCase() +
              ' (1 al ' + f.ultimoDia + '), tabla 30 días y calculadora UF a pesos.',
        h1: fu.esHoy
          ? 'Valor UF Hoy en Chile — ' + fu.str
          : 'Valor UF en Chile — al ' + fu.str
      };
    case '/utm':
      if (!t || t.valor == null) return null;
      ft = fechaDato(t, f);
      // UTM rige por mes: usar SIEMPRE el mes/año del dato, no el de hoy
      var utmMesAnio = ft ? ft.mesAnio : f.mesAnio;
      var utmPrevIdx = ft ? (ft.mesIdx + 11) % 12 : null;
      var utmPrev = ft ? MONTHS_ES[utmPrevIdx] + ' ' + (ft.mesIdx === 0 ? ft.anio - 1 : ft.anio) : f.mesAnterior;
      return {
        title: 'Valor UTM ' + utmMesAnio + ': $' + fmtInt(t.valor) + ' | Calculadora',
        desc: 'UTM ' + utmMesAnio.toLowerCase() + ': $' + fmtInt(t.valor) +
              '. Valor UTM de ' + utmPrev.toLowerCase() +
              ' y últimos 12 meses, calculadora UTM a pesos y tabla de multas.',
        h1: 'Valor UTM ' + utmMesAnio + ' en Chile'
      };
    case '/euro':
      if (!e || e.valor == null) return null;
      fe = fechaDato(e, f);
      if (!fe) return null;
      return {
        title: (fe.esHoy ? 'Euro Hoy Chile: $' : 'Euro Chile: $') + fmtInt(e.valor) + ' | ' + fe.tag,
        desc: 'Euro $' + fmtInt(e.valor) +
              varSeg(e.variacion) + ' ' + fe.hoyOAl + '. ' +
              'Tipo de cambio euro a peso chileno, tabla 30 días y calculadora EUR a CLP.',
        h1: fe.esHoy
          ? 'Valor del Euro Hoy en Chile — ' + fe.str
          : 'Valor del Euro en Chile — al ' + fe.str
      };
    case '/ipc':
      if (!i || i.valor == null) return null;
      fi = fechaDato(i, f);
      // IPC: title/meta llevan el mes/año REAL del dato ("Dic 2025"), nunca
      // el año de hoy — con la fuente stale se presentaba un dato de hace 7
      // meses como actual.
      if (!fi) return null;
      return {
        title: 'IPC Chile: ' + fmtIpc(i.valor) + ' Mensual (' + fi.mesAbr + ') | Calculadora',
        desc: 'IPC Chile ' + fmtIpc(i.valor) + ' variación mensual de ' + fi.mesAnio.toLowerCase() +
              ' (último dato publicado). Tabla historial, comparador entre fechas ' +
              'y calculadora poder adquisitivo.'
      };
    case '/calculadora':
      // Cluster conversión (usd a uf, uf a dólar, euro a uf): title fresco con valores en vivo
      if (!u || u.valor == null || !d || d.valor == null) return null;
      fu = fechaDato(u, f);
      return {
        title: 'Calculadora UF a Pesos, Dólar y Euro | Convertir Hoy',
        desc: 'Convierte UF, dólar, euro y UTM a pesos chilenos: ' +
              'UF $' + fmtInt(u.valor) + ', dólar $' + fmtInt(d.valor) +
              '. Calculadora bidireccional en tiempo real.' +
              (fu ? ' Valores ' + (fu.esHoy ? 'de hoy ' + fu.str.toLowerCase() : 'al ' + fu.str.toLowerCase()) + '.' : '')
      };
    default:
      return null;
  }
}

// ── Inyección de valor en vivo en nodos above-the-fold/prose (para Googlebot sin JS) ──
// El JS de cada página sigue actualizándolos en cliente; esto solo robustece el render
// para el crawler, que hoy ve "--" o un valor estático viejo.

// S5 (v1.5 fase 4): formatos del strip del home — espejo exacto de
// renderIndicatorsStrip() en public/js/app.js (el JS cliente re-escribe
// los mismos nodos con las mismas reglas al cargar).
function fmtDec2(n) {
  // 40844.79 -> "40.844,79" (miles con punto, 2 decimales con coma)
  var p = Number(n).toFixed(2).split('.');
  return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1];
}

function fmtPct2(n) {
  // -0.2 -> "-0,20%" | 0.5 -> "+0,50%" (como Fmt.pct del cliente)
  return (n > 0 ? '+' : '') + fmtDec2(n) + '%';
}

var MESES_ABR = ['ene', 'feb', 'mar', 'abr', 'may', 'jun',
                 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function fechaStripDia(iso) {
  var p = String(iso || '').slice(0, 10).split('-');
  return p.length === 3 ? 'al ' + p[2] + '-' + p[1] : '';
}

function fechaStripMes(iso) {
  var p = String(iso || '').slice(0, 10).split('-');
  if (p.length !== 3) return '';
  var m = MESES_ABR[parseInt(p[1], 10) - 1];
  return m ? m + ' ' + p[0] : '';
}

function buildInjections(pathname, data, f) {
  var d = data.dolar, u = data.uf, e = data.euro, i = data.ipc, t = data.utm;
  var smi = data.sueldo_minimo;
  var out = [];
  var fx;
  function push(sel, val) { if (val != null && val !== '') out.push({ sel: sel, text: val }); }
  switch (pathname) {
    case '/':
      // S5: hero del home server-side — sin JS las cards quedaban en "--".
      // Solo nodos de texto existentes (patron push + fallback no-op).
      if (u && u.valor != null) {
        push('#strip-uf', '$' + fmtDec2(u.valor));
        push('#strip-uf-fecha', fechaStripDia(u.fecha));
      }
      if (t && t.valor != null) {
        push('#strip-utm', '$' + fmtInt(t.valor));
        push('#strip-utm-fecha', fechaStripMes(t.fecha));
      }
      if (d && d.valor != null) {
        push('#strip-dolar', '$' + fmtInt(d.valor));
        push('#strip-dolar-fecha', fechaStripDia(d.fecha));
        push('#home-hero-obs', '$' + fmtInt(d.valor));
        if (d.fecha) {
          push('#home-hero-obs-fecha', '(' + fechaStripDia(d.fecha) + '-' + String(d.fecha).slice(0, 4) + ')');
        }
      }
      if (e && e.valor != null) {
        push('#strip-euro', '$' + fmtInt(e.valor));
        push('#strip-euro-fecha', fechaStripDia(e.fecha));
      }
      if (i && i.valor != null) {
        push('#strip-ipc', fmtPct2(i.valor));
        push('#strip-ipc-fecha', fechaStripMes(i.fecha));
      }
      if (smi && smi.valor != null) {
        push('#strip-smi', '$' + fmtInt(smi.valor));
        if (smi.fecha) push('#strip-smi-fecha', 'desde ' + fechaStripMes(smi.fecha));
      }
      break;
    case '/dolar':
      if (d && d.valor != null) {
        fx = fechaDato(d, f);
        push('#dolar-valor-hoy', '$' + fmtInt(d.valor));
        push('#dolar-prose-valor', fmtInt(d.valor));
        push('#dolar-prose-fecha', fx ? fx.str : null);
      }
      break;
    case '/uf':
      if (u && u.valor != null) {
        fx = fechaDato(u, f);
        push('#uf-valor-hoy', '$' + fmtInt(u.valor));
        push('#uf-prose-valor', fmtInt(u.valor));
        push('#uf-prose-fecha', fx ? fx.str : null);
      }
      break;
    case '/euro':
      if (e && e.valor != null) {
        fx = fechaDato(e, f);
        push('#euro-valor-hoy', '$' + fmtInt(e.valor));
        push('#euro-prose-valor', fmtInt(e.valor));
        push('#euro-prose-fecha', fx ? fx.str : null);
      }
      break;
    case '/utm':
      if (t && t.valor != null) push('#utm-valor-hoy', '$' + fmtInt(t.valor));
      break;
    case '/ipc':
      if (i && i.valor != null) {
        fx = fechaDato(i, f);
        push('#ipc-prose-valor', fmtIpc(i.valor));
        push('#ipc-prose-fecha', fx ? fx.mesAnio.toLowerCase() : null);
      }
      break;
  }
  return out;
}

// ── Handlers HTMLRewriter (element-level, no text handler — evita chunk splitting) ──

function makeTitleHandler(text) {
  return {
    element: function(el) {
      el.setInnerContent(text); // plain text, auto-escapa < > & " — sin {html:true}
    }
  };
}

function makeMetaHandler(text) {
  return {
    element: function(el) {
      el.setAttribute('content', text);
    }
  };
}

function makeHtmlHandler(html) {
  // Solo para HTML construido AQUI a partir de fechas del KV (slugs
  // deterministas) — jamas pasar strings de origen externo.
  return {
    element: function(el) {
      el.setInnerContent(html, { html: true });
    }
  };
}

// ── Linking interno (v1.5 fase 4): archivo mensual server-side en los hubs ────
// Sin esto las ~415 paginas programaticas solo eran enlazables via JS: un
// crawler sin render quedaba a >3 clicks. Con estos <li> server-side:
// hub (1 click) -> mes (2) -> dia del mes (3, tabla de la pagina UF diaria).

var ARCHIVE_HUBS = {
  '/uf':    { key: 'uf',    ulId: 'uf-meses-links' },
  '/dolar': { key: 'dolar', ulId: 'dolar-meses-links' },
  '/euro':  { key: 'euro',  ulId: 'euro-meses-links' },
  '/utm':   { key: 'utm',   ulId: 'utm-meses-links' }
};

var MESES_SLUG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function nombreMes(ym) {
  var s = MESES_SLUG[parseInt(ym.slice(5, 7), 10) - 1];
  return s.charAt(0).toUpperCase() + s.slice(1) + ' ' + ym.slice(0, 4);
}

function buildArchiveLinks(pathname, serieData) {
  var cfg = ARCHIVE_HUBS[pathname];
  if (!cfg || !serieData || !serieData[cfg.key]) return null;
  var ind = serieData[cfg.key];
  var serie = ind.serie365 || ind.serie;
  if (!serie || !serie.length) return null;

  // Primer dia con dato de cada mes (para /uf el link va a esa pagina diaria;
  // para dolar/euro/utm el link es la pagina mensual)
  var primeroPorMes = {};
  for (var i = 0; i < serie.length; i++) {
    var fch = serie[i].fecha;
    if (!fch || serie[i].valor == null) continue;
    var ym = fch.slice(0, 7);
    if (!primeroPorMes[ym] || fch < primeroPorMes[ym]) primeroPorMes[ym] = fch.slice(0, 10);
  }
  var yms = Object.keys(primeroPorMes).sort().reverse(); // mas reciente primero
  if (!yms.length) return null;

  var html = '';
  for (var j = 0; j < yms.length; j++) {
    var mesIdx = parseInt(yms[j].slice(5, 7), 10) - 1;
    var anio = yms[j].slice(0, 4);
    var slugMes = MESES_SLUG[mesIdx] + '-' + anio;
    var href, label;
    if (pathname === '/uf') {
      var dia = parseInt(primeroPorMes[yms[j]].slice(8, 10), 10);
      href = '/uf/' + dia + '-de-' + slugMes;
      label = 'UF ' + nombreMes(yms[j]);
    } else {
      href = pathname + '/' + slugMes;
      label = (pathname === '/dolar' ? 'Dólar ' : pathname === '/euro' ? 'Euro ' : 'UTM ') + nombreMes(yms[j]);
    }
    html += '<li><a href="' + href + '">' + label + '</a></li>';
  }
  return html;
}

// ── Fase 20 (Performance): banner "dato stale" inyectado en el edge ───────────
// El cliente (DataAge en public/js/api.js) crea este banner tras el fetch, lo
// que empujaba el layout ~70px (CLS 0.06-0.08 en / e /ipc, donde el IPC
// atrasado lo hace casi permanente). Inyectado server-side queda en el primer
// paint; el JS cliente encuentra el id y solo actualiza el texto (cero salto).
// Umbrales y textos: espejo EXACTO de DataAge.isStale()/mensaje() de api.js.

var STALE_LABELS = { uf: 'UF', dolar: 'Dólar', euro: 'Euro', utm: 'UTM', ipc: 'IPC' };

function ahoraSantiagoMs() {
  // Epoch en eje "hora de pared Santiago como UTC". fechaDatoMs usa el mismo
  // eje (Date.UTC de la fecha del dato), por lo que los offsets se cancelan y
  // el resultado coincide con el calculo del cliente en hora chilena.
  var parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(new Date());
  var g = function(t) {
    var p = parts.find(function(x) { return x.type === t; });
    return p ? parseInt(p.value, 10) : NaN;
  };
  var ms = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
  return isNaN(ms) ? Date.now() : ms;
}

function esStale(key, ind, nowMs) {
  if (!ind) return false;
  if (ind.stale === true) return true;
  var pf = parseFechaDato(ind.fecha);
  if (!pf) return false;
  var ms = Date.UTC(pf.anio, pf.mesIdx, pf.dia);
  if (key === 'utm' || key === 'ipc') {
    return (nowMs - ms) / 86400000 > 40;
  }
  if (key === 'dolar' || key === 'euro') {
    var finDia = ms + 86400000; /* fin del dia del dato */
    var limiteH = new Date(ms).getUTCDay() === 5 ? 72 : 26; /* viernes -> lunes: 72h */
    return (nowMs - finDia) / 3600000 > limiteH;
  }
  /* uf (y por defecto): 26h desde la medianoche de la fecha del dato */
  return (nowMs - ms) / 3600000 > 26;
}

function fechaTextoStale(key, iso) {
  var pf = parseFechaDato(iso);
  if (!pf) return String(iso).slice(0, 10);
  var mes = MESES_SLUG[pf.mesIdx];
  /* mensual: "diciembre de 2025" · diario: "15 de julio de 2026" */
  return (key === 'utm' || key === 'ipc')
    ? mes + ' de ' + pf.anio
    : pf.dia + ' de ' + mes + ' de ' + pf.anio;
}

function buildStaleBannerHtml(pathname, data, nowMs) {
  function bannerDiv(id, text) {
    return '<div id="' + id + '" class="callout callout--warning data-stale-banner" role="status">' + text + '</div>';
  }
  if (pathname === '/') {
    var keys = ['uf', 'dolar', 'euro', 'utm', 'ipc'];
    var partes = [];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], ind = data[k];
      if (ind && esStale(k, ind, nowMs)) {
        partes.push(STALE_LABELS[k] + (ind.fecha ? ' (dato de ' + fechaTextoStale(k, ind.fecha) + ')' : ''));
      }
    }
    if (!partes.length) return null;
    return bannerDiv('data-stale-multi',
      '⚠ Sin valor más reciente publicado por la fuente oficial: ' + partes.join(' · ') + '.');
  }
  var key = pathname.slice(1); /* '/uf' -> 'uf' */
  if (!STALE_LABELS[key]) return null;
  var ind2 = data[key];
  if (!ind2 || !esStale(key, ind2, nowMs)) return null;
  var prep = (key === 'utm' || key === 'ipc') ? 'de ' : 'del ';
  var texto = ind2.fecha
    ? '⚠ Este dato es ' + prep + fechaTextoStale(key, ind2.fecha) + '. La fuente oficial no ha publicado un valor más reciente.'
    : '⚠ Este dato puede estar desactualizado. La fuente oficial no ha publicado un valor más reciente.';
  return bannerDiv('data-stale-' + key, texto);
}

function makeAfterHandler(html) {
  // Igual que makeHtmlHandler: solo HTML construido AQUI desde datos del KV.
  return {
    element: function(el) { el.after(html, { html: true }); }
  };
}

// ── Main onRequest ────────────────────────────────────────────────────────────

export async function onRequest(context) {
  var url = new URL(context.request.url);

  // CANON-01: www redirect (existente — debe ir primero)
  if (url.hostname === 'www.dolaruf.cl') {
    url.hostname = 'dolaruf.cl';
    return Response.redirect(url.toString(), 301);
  }

  // Phase 7: edge titles — solo para las 6 paginas hub (exact match;
  // las programaticas /uf/[fecha] etc. no entran aqui)
  if (TITLE_PAGES.indexOf(url.pathname) !== -1) {
    try {
      var data = await context.env.CACHE_KV.get('latest', { type: 'json' });
      if (data) {
        var fechas = buildFechas(getFechaSantiago());
        var strings = buildStrings(url.pathname, data, fechas);
        if (strings) {
          // >60 chars: Google trunca visualmente pero no penaliza — reescribir
          // igual es mejor que dejar el title estatico generico
          if (strings.title.length > 60) {
            console.warn('edge-titles: titulo excede 60 chars (' + strings.title.length + ') para ' + url.pathname + ': ' + strings.title);
          }
          var response = await context.next();
          var rewriter = new HTMLRewriter()
            .on('title', makeTitleHandler(strings.title))
            .on('meta[name="description"]', makeMetaHandler(strings.desc))
            .on('meta[property="og:title"]', makeMetaHandler(strings.title))
            .on('meta[property="og:description"]', makeMetaHandler(strings.desc));
          if (strings.h1) {
            rewriter.on('h1', makeTitleHandler(strings.h1));
          }
          // Inyectar valor en vivo en nodos del cuerpo (robustece render sin-JS para Googlebot)
          var injections = buildInjections(url.pathname, data, fechas);
          for (var k = 0; k < injections.length; k++) {
            rewriter.on(injections[k].sel, makeTitleHandler(injections[k].text));
          }
          // Banner stale server-side (anti-CLS): mismo id y texto que genera
          // DataAge en el cliente — el JS toma la rama "update" sin mover nada.
          var bannerHtml = buildStaleBannerHtml(url.pathname, data, ahoraSantiagoMs());
          if (bannerHtml) {
            rewriter.on('main h1', makeAfterHandler(bannerHtml));
          }
          // Archivo mensual server-side en hubs (linking interno <=3 clicks).
          // Falla suave: si el KV de la serie no responde, queda el <li> estatico.
          if (ARCHIVE_HUBS[url.pathname]) {
            try {
              var serieData = await context.env.CACHE_KV.get(ARCHIVE_HUBS[url.pathname].key, { type: 'json' });
              var archiveHtml = buildArchiveLinks(url.pathname, serieData);
              if (archiveHtml) {
                rewriter.on('#' + ARCHIVE_HUBS[url.pathname].ulId, makeHtmlHandler(archiveHtml));
              }
            } catch (e2) {
              console.error('archive-links KV error:', e2.message);
            }
          }
          return rewriter.transform(response);
        }
      }
    } catch (e) {
      // D-06: KV error -> no-op silencioso, servir HTML estatico
      console.error('edge-titles KV error:', e.message);
    }
  }

  return context.next();
}
