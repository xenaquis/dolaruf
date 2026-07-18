/* comparador-dolar-page.js — /comparador-dolar.html page controller
   Fetches /api/data?key=dolar_casas, groups fuentes, renders ranked tables,
   reactive monto input, winner banner, semaforo, timestamps, badges.
   Dependencies: fmt.js (Fmt), api.js (API). No import/export. ES5 style. */

document.addEventListener('DOMContentLoaded', function () {
  if (typeof Theme !== 'undefined' && Theme.init) Theme.init();
  if (typeof Ads !== 'undefined' && Ads.init) Ads.init();
  if (typeof Analytics !== 'undefined' && Analytics.init) Analytics.init('G-XXXXXXXXXX');
  ComparadorDolarPage.init();
});

var ComparadorDolarPage = (function () {
  var monto = 1000;
  var showEffective = false;
  var groups = { fintech: [], casa_cambio: [], banco: [], unavailable: [] };
  var obs = null;
  var dolarapiVenta = null;
  var debounceTimer = null;

  // ─── helpers ───────────────────────────────────────────────────────────────

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function timeAgo(isoStr) {
    try {
      if (!isoStr) return 'Fecha desconocida';
      var then = new Date(isoStr);
      if (isNaN(then.getTime())) return 'Fecha desconocida';
      var diffMs = Date.now() - then.getTime();
      if (diffMs < 0) diffMs = 0;
      var mins = Math.floor(diffMs / 60000);
      if (mins < 1) return 'Hace un momento';
      if (mins < 60) return 'Hace ' + mins + ' min';
      var hrs = Math.floor(mins / 60);
      if (hrs < 24) return 'Hace ' + hrs + 'h';
      return 'Hace ' + Math.floor(hrs / 24) + 'd';
    } catch (e) {
      return 'Fecha desconocida';
    }
  }

  // ─── V5: edad honesta por fila (price_ts = timestamp declarado por la fuente) ──

  var MESES_ABR = ['ene', 'feb', 'mar', 'abr', 'may', 'jun',
                   'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  function esFilaVieja(f) {
    // Cinturon front del gate del Worker (que ya marca ok:false >48h)
    if (typeof DataAge !== 'undefined' && DataAge.filaCasasVieja) return DataAge.filaCasasVieja(f, 48);
    var ts = f && (f.price_ts || f.updated);
    if (!ts) return true;
    var t = new Date(ts).getTime();
    if (isNaN(t)) return true;
    return (Date.now() - t) / 3600000 > 48;
  }

  /* "2026-06-23..." -> "23-jun". Fecha-solo se parsea por split (evita el
     corrimiento -1 dia de new Date("YYYY-MM-DD") en Chile). */
  function fechaCortaTs(ts) {
    var s = String(ts);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s.slice(0, 10)) && s.length <= 10) {
      var p = s.split('-');
      return parseInt(p[2], 10) + '-' + (MESES_ABR[parseInt(p[1], 10) - 1] || p[1]);
    }
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.getDate() + '-' + MESES_ABR[d.getMonth()];
  }

  /* "13:15" hora de Chile para un ISO ts */
  function horaChile(ts) {
    try {
      return new Intl.DateTimeFormat('es-CL', {
        timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false
      }).format(new Date(ts));
    } catch (e) { return ''; }
  }

  /* Celda "Actualizado" — v1.6: honesta segun ts_class del Worker.
       declarado — la casa publica fecha-hora del precio -> "Precio de las 13:15"
       api_vivo  — cotizacion en tiempo real -> "Consultado hace X min"
       derivado  — timestamp del render (pipeline browser) -> "Leido hace X min"
       sin_ts    — sin hora publicada -> "Referencial - sin hora" (no compite)
     Fallback (KV antiguo sin ts_class): comportamiento previo. */
  function edadFila(f) {
    var ts = f && (f.price_ts || f.updated);
    if (f && f.ts_class === 'sin_ts' && f.tipo === 'casa_cambio') return 'Referencial · sin hora publicada';
    if (f && f.metodo === 'estimado') return 'Estimado (obs. + 4%)';
    if (!ts) return 'Fecha desconocida';
    var t = new Date(ts).getTime();
    if (isNaN(t)) return 'Fecha desconocida';
    var viejo = Date.now() - t > 24 * 3600000;
    if (f && f.ts_class === 'declarado') {
      if (viejo) {
        var fc0 = fechaCortaTs(ts);
        return fc0 ? 'Precio del ' + fc0 : 'Fecha desconocida';
      }
      var h = horaChile(ts);
      return h ? 'Precio de las ' + h : timeAgo(ts);
    }
    if (f && f.ts_class === 'api_vivo') {
      return viejo ? 'Consultado el ' + fechaCortaTs(ts) : 'Consultado ' + timeAgo(ts).toLowerCase();
    }
    if (f && f.ts_class === 'derivado') {
      return viejo ? 'Leído el ' + fechaCortaTs(ts) : 'Leído ' + timeAgo(ts).toLowerCase();
    }
    if (viejo) {
      var fc = fechaCortaTs(ts);
      return fc ? 'Precio del ' + fc : 'Fecha desconocida';
    }
    return timeAgo(ts);
  }

  /* v1.6: fila "referencial" = casa sin hora publicada — se muestra pero no
     compite en ranking ni winner (Principio 3 del milestone). */
  function esReferencial(f) {
    return f && f.ts_class === 'sin_ts' && f.tipo === 'casa_cambio';
  }

  function effectiveVenta(venta, fees, montoUsd) {
    // Contract: retorna el precio venta efectivo (CLP por USD) ajustado por fees.venta_pct.
    // Si fees.venta_pct === null (Buda API caida), retorna venta cruda — no podemos estimar.
    // montoUsd se mantiene como param para extension futura (v1 no lo usa en el calculo).
    if (venta == null) return null;
    if (!fees || typeof fees !== 'object') return venta;
    if (fees.venta_pct == null || typeof fees.venta_pct !== 'number') return venta;
    return Math.round(venta * (1 + fees.venta_pct / 100));
  }

  function getVenta(f) {
    if (!showEffective) return f.venta;
    // Preferir precomputed effective_venta del Worker cuando este disponible
    if (f.effective_venta != null) return f.effective_venta;
    return effectiveVenta(f.venta, f.fees, monto);
  }

  function spreadClass(spread_pct) {
    // Returns: 'verde' (<2%), 'amarillo' (2-4%), 'rojo' (>=4%), null if no data
    // CSS: comparador-semaforo--verde, comparador-semaforo--amarillo, comparador-semaforo--rojo
    if (spread_pct == null) return null;
    if (spread_pct < 2) return 'verde';
    if (spread_pct < 4) return 'amarillo';
    return 'rojo';
  }

  function groupFuentes(fuentes) {
    var g = { fintech: [], casa_cambio: [], cripto: [], banco: [], unavailable: [] };
    for (var i = 0; i < fuentes.length; i++) {
      var f = fuentes[i];
      // Skip internal reference entries
      if (f.id === 'dolarapi_compra') continue;
      if (f.id === 'dolarapi_venta') continue;
      // V5: precio con mas de 48h (por price_ts || updated) NUNCA entra al
      // ranking — el Worker ya lo marca ok:false; esto es el cinturon front.
      if (esFilaVieja(f)) { g.unavailable.push(f); continue; }
      // Banco rows always go to banco section regardless of ok
      if (f.tipo === 'banco') {
        g.banco.push(f);
        continue;
      }
      // Non-banco: route unavailable if !ok or no venta
      if (!f.ok) { g.unavailable.push(f); continue; }
      if (f.venta == null) { g.unavailable.push(f); continue; }
      if (f.tipo === 'fintech' || f.tipo === 'casa_cambio' || f.tipo === 'cripto') {
        g[f.tipo].push(f);
      }
      // unknown tipo: ignore
    }
    // Sort ranked groups ascending by venta; null-venta banco rows to end
    // v1.6: referenciales (sin hora publicada) al final de su grupo
    g.fintech.sort(function (a, b) { return a.venta - b.venta; });
    g.casa_cambio.sort(function (a, b) {
      var ra = esReferencial(a) ? 1 : 0, rb = esReferencial(b) ? 1 : 0;
      if (ra !== rb) return ra - rb;
      return a.venta - b.venta;
    });
    g.cripto.sort(function (a, b) { return a.venta - b.venta; });
    g.banco.sort(function (a, b) {
      if (a.venta == null && b.venta == null) return 0;
      if (a.venta == null) return 1;
      if (b.venta == null) return -1;
      return a.venta - b.venta;
    });
    return g;
  }

  function isSantiagoMarketOpen(now) {
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Santiago',
        hour: 'numeric', hour12: false,
        weekday: 'short'
      }).formatToParts(now);
      var h = 0, dow = -1;
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'hour') h = parseInt(parts[i].value, 10);
        if (parts[i].type === 'weekday') dow = days.indexOf(parts[i].value);
      }
      return dow >= 1 && dow <= 5 && h >= 9 && h < 14;
    } catch (e) {
      return false; // safe fallback
    }
  }

  function updateMarketHoursCallout() {
    var el = document.getElementById('comp-horario');
    if (!el) return;
    if (isSantiagoMarketOpen(new Date())) {
      el.textContent = 'El dólar se negocia entre 9:00 y 14:00 (hora de Chile). Los precios son de la última actualización automática.';
    } else {
      el.textContent = 'Mercado cerrado. Los precios corresponden al último día hábil de negociación.';
    }
  }

  // ─── init / main ───────────────────────────────────────────────────────────

  function init() {
    updateMarketHoursCallout();
    var montoEl = document.getElementById('comp-monto');
    if (montoEl) {
      monto = parseFloat(montoEl.value) || 1000;
      montoEl.addEventListener('input', onMontoInput);
    }
    var toggleEl = document.getElementById('comp-toggle-efectivo');
    if (toggleEl) {
      toggleEl.addEventListener('change', function() {
        showEffective = toggleEl.checked;
        renderAllSections();
        var live = document.getElementById('comp-live-announce');
        if (live) live.textContent = showEffective ? 'Mostrando precios con comisiones' : 'Mostrando precios sin comisiones';
      });
    }
    Promise.all([
      API.get('/api/data?key=dolar_casas'),
      API.get('/api/data?key=dolar').catch(function () { return null; })
    ]).then(function (results) {
      var casas = results[0] || {};
      var dolarData = results[1];
      obs = (casas.dolar_observado != null) ? casas.dolar_observado
          : (dolarData && dolarData.dolar ? dolarData.dolar.valor : null);
      var fuentes = Array.isArray(casas.fuentes) ? casas.fuentes : [];
      // Extract dolarapi_venta for observado ref hint
      var dv = null;
      for (var i = 0; i < fuentes.length; i++) {
        if (fuentes[i].id === 'dolarapi_venta' && fuentes[i].ok) { dv = fuentes[i].venta; break; }
      }
      dolarapiVenta = dv;
      groups = groupFuentes(fuentes);
      renderObservadoRef();
      renderAllSections();
    }).catch(function () { showError(); });
  }

  function onMontoInput(e) {
    var rawVal = e.target.value;  // leer inmediatamente — no dentro del timeout (evita e.target stale)
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      var val = parseFloat(rawVal);
      if (isNaN(val) || val <= 0 || val > 999999) return;
      monto = val;
      renderAllSections();
      var live = document.getElementById('comp-live-announce');
      if (live) live.textContent = 'Tabla actualizada para USD ' + Fmt.clp(monto, 0);
    }, 200);
  }

  function showError() {
    var tbodies = ['comp-tbody-fintech', 'comp-tbody-casa-cambio', 'comp-tbody-cripto', 'comp-tbody-banco'];
    for (var i = 0; i < tbodies.length; i++) {
      var el = document.getElementById(tbodies[i]);
      if (el) el.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--color-text-tertiary)">No se pudieron cargar los datos. Intenta recargar la página.</td></tr>';
    }
    var obsEl = document.getElementById('comp-obs-valor');
    if (obsEl) obsEl.textContent = '--';
    var winner = document.getElementById('comp-winner');
    if (winner) winner.style.display = 'none';
  }

  function renderObservadoRef() {
    var obsEl = document.getElementById('comp-obs-valor');
    if (obsEl) obsEl.textContent = (obs != null) ? Fmt.peso(obs) : 'Sin datos';
    var hintEl = document.getElementById('comp-interbancario-hint');
    if (hintEl) {
      hintEl.textContent = (dolarapiVenta != null)
        ? ' · Precio interbancario (dolarapi.com): ' + Fmt.peso(dolarapiVenta)
        : '';
    }
  }

  // ─── render ────────────────────────────────────────────────────────────────

  function badgeFor(f) {
    // D-19: badges por metodo de obtencion del precio
    //   api           → Wise, Buda USDC/USDT, dolarAPI (APIs publicas oficiales)
    //   scraping_html → extraccion HTML por regex (etiquetada HTML)
    //   json          → Guinazu (endpoint JSON custom publicado por la casa)
    //   manual        → AFEX, Cambios Chile (ingresado via Google Sheet)
    //   estimado      → bancos (dolar observado x 1.04, sin scraping)
    var badges = {
      'api':           ' <span class="badge badge--api" aria-label="Fuente: API pública oficial" title="Precio obtenido desde la API pública oficial del proveedor">API</span>',
      'api_rest':      ' <span class="badge badge--api" aria-label="Fuente: API pública oficial" title="Precio obtenido desde API pública oficial (CoinGecko)">API</span>',
      'scraping_html': ' <span class="badge badge--llm" aria-label="Fuente: scraping HTML" title="Precio extraído del sitio web público. Puede estar desactualizado si la página cambia.">HTML</span>',
      'json':          ' <span class="badge badge--json" aria-label="Fuente: endpoint JSON custom" title="Precio obtenido desde un archivo de datos publicado por la propia casa de cambio">JSON</span>',
      'manual':        ' <span class="badge badge--manual" aria-label="Fuente: ingresado manualmente" title="Precio ingresado manualmente. La columna Actualizado indica cuándo.">MAN</span>',
      'estimado':      ' <span class="badge badge--estimado" aria-label="Fuente: precio estimado" title="Los bancos no publican sus precios en tiempo real. Precio estimado: dólar observado × 1,04">EST</span>',
      'browser':       ' <span class="badge badge--api" aria-label="Fuente: navegador automatizado" title="Precio leído del sitio de la casa con un navegador automatizado (la página requiere JavaScript)">WEB</span>'
    };
    return badges[f.metodo] || '';
  }

  /* v1.6: nombre de la casa como link a su pagina de precios (publicidad
     gratuita, win-win) — solo https, target _blank + rel noopener. */
  function nombreConLink(f) {
    var nombre = escapeHtml(f.nombre);
    if (f.url && /^https:\/\//.test(f.url)) {
      nombre = '<a class="comp-casa-link" href="' + escapeHtml(f.url)
        + '" target="_blank" rel="noopener">' + nombre
        + '<span aria-hidden="true" class="comp-casa-link__ext">&#8599;</span></a>';
    }
    if (f.sucursal) {
      nombre += '<br><span class="comp-casa-sucursal">' + escapeHtml(f.sucursal) + '</span>';
    }
    return nombre;
  }

  function makeRow(f, isWinner) {
    var cls = isWinner ? ' class="comparador-row--winner" aria-label="Opción más económica"' : '';
    var ventaRaw = getVenta(f);
    var ventaStr = (ventaRaw != null) ? Fmt.peso(ventaRaw) : '&mdash;';
    var costStr = (ventaRaw != null) ? Fmt.peso(ventaRaw * monto) : '&mdash;';
    var spreadCls = spreadClass(f.spread_pct);
    var spreadHtml = spreadCls
      ? '<span class="comparador-semaforo comparador-semaforo--' + spreadCls + '"><span class="comparador-semaforo__dot"></span>' + Fmt.pct(f.spread_pct) + '</span>'
      : '&mdash;';
    var badge = badgeFor(f);
    var row = '<tr' + cls + '>'
      + '<td>' + nombreConLink(f) + badge + '</td>'
      + '<td>' + ventaStr + '</td>'
      + '<td>' + spreadHtml + '</td>'
      + '<td>' + costStr + '</td>'
      + '<td style="font-size:var(--text-xs)">' + escapeHtml(edadFila(f)) + '</td>'
      + '</tr>';
    return row;
  }

  function renderGroup(tbodyId, headerId, key, winnerId) {
    var headerEl = document.getElementById(headerId);
    if (headerEl) headerEl.textContent = 'Por USD ' + Fmt.clp(monto, 0);
    var tbody = document.getElementById(tbodyId);
    if (!tbody) return;
    var rows = groups[key];
    if (!rows || rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--color-text-tertiary)">Sin datos para esta categoría</td></tr>';
      return;
    }
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      html += makeRow(rows[i], winnerId && rows[i].id === winnerId);
    }
    tbody.innerHTML = html;
  }

  function renderUnavailable() {
    var ul = document.getElementById('comp-unavailable-list');
    if (!ul) return;
    /* C2: la seccion va colapsada (details); el summary muestra cuantas son */
    var countEl = document.getElementById('comp-unavailable-count');
    if (countEl) {
      countEl.textContent = groups.unavailable.length ? ' (' + groups.unavailable.length + ')' : ' (0)';
    }
    if (groups.unavailable.length === 0) {
      ul.innerHTML = '<li class="source-row--unavailable">Todas las fuentes están disponibles</li>';
      return;
    }
    var html = '';
    for (var i = 0; i < groups.unavailable.length; i++) {
      var f = groups.unavailable[i];
      // V5: si la fila tiene precio pero fue descartada por antiguedad,
      // decirlo con la fecha real en vez de "Sin datos disponibles"
      var motivo = (f.venta != null && esFilaVieja(f))
        ? ' &mdash; ' + escapeHtml(edadFila(f)) + ', descartado por antigüedad (&gt;48h)'
        : ' &mdash; Sin datos disponibles';
      html += '<li class="source-row--unavailable"><span>' + escapeHtml(f.nombre) + badgeFor(f) + '</span><span>' + motivo + '</span></li>';
    }
    ul.innerHTML = html;
  }

  function renderWinner() {
    var el = document.getElementById('comp-winner');
    if (!el) return null;
    // Combine fintech + casa_cambio, filter to rows with venta
    // v1.6: referenciales (sin hora publicada) NO compiten por el winner
    var combined = groups.fintech.concat(groups.casa_cambio).concat(groups.cripto);
    combined.sort(function (a, b) { return (getVenta(a) || Infinity) - (getVenta(b) || Infinity); });
    var cheapest = null;
    for (var i = 0; i < combined.length; i++) {
      if (esReferencial(combined[i])) continue;
      if (getVenta(combined[i]) != null) { cheapest = combined[i]; break; }
    }
    // First banco with venta
    var cheapestBanco = null;
    for (var j = 0; j < groups.banco.length; j++) {
      if (getVenta(groups.banco[j]) != null) { cheapestBanco = groups.banco[j]; break; }
    }
    if (!cheapest || !cheapestBanco) { el.style.display = 'none'; return null; }
    var savings = Math.round((getVenta(cheapestBanco) - getVenta(cheapest)) * monto);
    if (savings <= 0) { el.style.display = 'none'; return null; }
    el.style.display = '';
    // v1.6: winner con link directo a la casa
    var winnerNombre = escapeHtml(cheapest.nombre);
    if (cheapest.url && /^https:\/\//.test(cheapest.url)) {
      winnerNombre = '<a class="comp-casa-link" href="' + escapeHtml(cheapest.url)
        + '" target="_blank" rel="noopener">' + winnerNombre + '<span aria-hidden="true" class="comp-casa-link__ext">&#8599;</span></a>';
    }
    var winnerSucursal = cheapest.sucursal ? ' (' + escapeHtml(cheapest.sucursal) + ')' : '';
    el.innerHTML = '<div class="comparador-winner">Con <strong>' + winnerNombre + '</strong>' + winnerSucursal + ' ahorras <strong>$' + Fmt.clp(savings, 0) + '</strong> vs banco (precio estimado) para USD ' + Fmt.clp(monto, 0) + '</div>';
    return cheapest.id;
  }

  /* D-16: si el toggle esta activo pero la comision de Buda no esta disponible
     (fees.venta_pct null y sin effective_venta precomputado), decirlo en vez de
     mostrar el precio crudo como si incluyera comision. */
  function renderFeesNota() {
    var el = document.getElementById('comp-fees-nota');
    if (!el) return;
    var faltantes = [];
    if (showEffective) {
      for (var i = 0; i < groups.cripto.length; i++) {
        var f = groups.cripto[i];
        var sinFee = !f.fees || f.fees.venta_pct == null;
        if (sinFee && f.effective_venta == null) faltantes.push(f.nombre);
      }
    }
    if (faltantes.length) {
      el.textContent = 'La comisión de ' + faltantes.join(' y ') + ' no está disponible en este momento: esas filas muestran el precio sin comisión.';
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  function renderAllSections() {
    var winnerId = renderWinner();
    renderGroup('comp-tbody-fintech', 'comp-th-por-usd-fintech', 'fintech', winnerId);
    renderGroup('comp-tbody-casa-cambio', 'comp-th-por-usd-casa-cambio', 'casa_cambio', winnerId);
    renderGroup('comp-tbody-cripto', 'comp-th-por-usd-cripto', 'cripto', winnerId);
    renderGroup('comp-tbody-banco', 'comp-th-por-usd-banco', 'banco', winnerId);
    renderFeesNota();
    renderUnavailable();
  }

  return { init: init };
})();
