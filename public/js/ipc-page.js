/* ipc-page.js — Pagina dedicada IPC (dolaruf.cl/ipc.html)
   Tabla 12 meses, grafico barras, calculadora poder adquisitivo, comparar fechas */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  IPCPage.init();
});

var IPCPage = (function () {
  var serieData = null;

  /* Año del ultimo dato IPC publicado (fallback: año calendario) */
  function anioDato(ipc) {
    if (ipc && ipc.fecha) {
      var y = parseInt(String(ipc.fecha).slice(0, 4), 10);
      if (!isNaN(y)) return y;
    }
    return new Date().getFullYear();
  }

  /* "diciembre de 2025" — mes y año del ultimo dato IPC disponible.
     Honestidad del degradado: la serie de la fuente esta detenida en
     dic-2025, asi que TODO resultado debe declarar hasta cuando llega. */
  function mesDato(fecha) {
    var d = Fmt.parseFecha(fecha);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
  }

  function init() {
    API.get('/api/data?key=ipc')
      .then(function (d) {
        if (d.ipc) renderHero(d.ipc);
        /* VER-03: banner si el dato supera 40 dias o viene stale:true */
        if (d.ipc && typeof DataAge !== 'undefined') DataAge.check('ipc', d.ipc);
        if (d.ipc) initCalcPoderAdquisitivo(d.ipc);
        if (d.ipc) initErosionSueldo(d.ipc);
        if (d.ipc && d.ipc.serie) renderTable(d.ipc.serie);
        if (d.ipc && d.ipc.serie) renderChart(d.ipc.serie);
        // New features
        if (d.ipc && d.ipc.serie) renderTableStats(d.ipc.serie);
        if (d.ipc && d.ipc.serie) renderIPCInsights(d.ipc.serie);
        if (d.ipc && d.ipc.serie) initDateComparison(d.ipc.serie);
      })
      .catch(function () {
        API.get('/api/data')
          .then(function (d) {
            if (d.ipc) renderHero(d.ipc);
            if (d.ipc && typeof DataAge !== 'undefined') DataAge.check('ipc', d.ipc);
            if (d.ipc) initCalcPoderAdquisitivo(d.ipc);
          })
          .catch(function () {
            var el = document.getElementById('ipc-valor-mes');
            if (el) el.textContent = 'Error al cargar';
          });
      });
  }

  function renderHero(ipc) {
    var mesEl = document.getElementById('ipc-valor-mes');
    var fechaMesEl = document.getElementById('ipc-fecha-mes');
    var acumEl = document.getElementById('ipc-valor-acum');
    var labelAcumEl = document.getElementById('ipc-label-acum');

    if (mesEl) mesEl.textContent = Fmt.pct(ipc.valor);
    if (fechaMesEl && ipc.fecha) {
      /* "IPC de diciembre de 2025" — el mes del DATO ("Publicado" era
         incorrecto: el IPC de un mes se publica al mes siguiente) */
      fechaMesEl.textContent = 'IPC de ' + mesDato(ipc.fecha);
    }
    if (acumEl && ipc.acumulado != null) acumEl.textContent = Fmt.pct(ipc.acumulado);
    /* E3/V3: el año de la etiqueta es el del DATO, no el del calendario —
       con la serie detenida en dic-2025 decia "acumulada 2026" con cifra 2025 */
    if (labelAcumEl) labelAcumEl.textContent = 'Inflación acumulada ' + anioDato(ipc);
    // CONTENT-03: populate temporal prose paragraph
    var proseValEl = document.getElementById('ipc-prose-valor');
    var proseFechaEl = document.getElementById('ipc-prose-fecha');
    if (proseValEl) proseValEl.textContent = Fmt.pct(ipc.valor);
    if (proseFechaEl && ipc.fecha) {
      var dp = Fmt.parseFecha(ipc.fecha);
      proseFechaEl.textContent = dp.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      proseFechaEl.setAttribute('datetime', ipc.fecha.slice(0, 10));
    }
  }

  function initCalcPoderAdquisitivo(ipc) {
    if (ipc.acumulado == null) return;

    var input = document.getElementById('ipc-calc-monto');
    var resultEl = document.getElementById('ipc-calc-resultado');
    var infoEl = document.getElementById('ipc-calc-info');
    var perdidaEl = document.getElementById('ipc-calc-perdida');

    if (infoEl) {
      infoEl.textContent = 'IPC acumulado ' + anioDato(ipc) + ': ' + Fmt.pct(ipc.acumulado)
        + ' — cálculo con datos hasta ' + mesDato(ipc.fecha) + ' (último IPC publicado por la fuente)';
    }

    function calcular() {
      if (!input) return;
      var monto = Fmt.parseInput(input.value);
      if (isNaN(monto) || monto <= 0) {
        if (resultEl) resultEl.textContent = '--';
        if (perdidaEl) perdidaEl.textContent = '';
        return;
      }
      var poder = monto / (1 + ipc.acumulado / 100);
      var erosion = monto - poder;
      if (resultEl) resultEl.textContent = Fmt.peso(poder);
      if (perdidaEl) {
        perdidaEl.textContent = 'Perdiste ' + Fmt.peso(erosion) + ' de poder de compra (erosión por inflación acumulada a ' + mesDato(ipc.fecha) + ')';
      }
    }

    if (input) {
      input.addEventListener('input', calcular);
      input.value = '1.000.000';
      calcular();
    }
  }

  function initErosionSueldo(ipc) {
    if (ipc.acumulado == null) return;
    var input = document.getElementById('ipc-sueldo');
    var resultEl = document.getElementById('ipc-sueldo-real');
    var detalleEl = document.getElementById('ipc-sueldo-detalle');
    var infoEl = document.getElementById('ipc-sueldo-info');

    if (infoEl) {
      infoEl.textContent = 'IPC acumulado ' + anioDato(ipc) + ': ' + Fmt.pct(ipc.acumulado)
        + ' — cálculo con datos hasta ' + mesDato(ipc.fecha) + ' (último IPC publicado por la fuente)';
    }

    function calcular() {
      if (!input) return;
      var sueldo = Fmt.parseInput(input.value);
      if (isNaN(sueldo) || sueldo <= 0) {
        if (resultEl) resultEl.textContent = '--';
        if (detalleEl) detalleEl.innerHTML = '';
        return;
      }
      var acum = ipc.acumulado / 100;
      var real = sueldo / (1 + acum);
      var perdidaMes = sueldo - real;
      var reajusteNecesario = sueldo * acum;

      /* Antes mostraba "Perdida anual acumulada" = sueldo x acum, el MISMO
         numero que "Reajuste necesario" con otra etiqueta (y semantica
         dudosa). Se muestra solo lo defendible: perdida mensual y reajuste. */
      if (resultEl) resultEl.textContent = Fmt.peso(real);
      if (detalleEl) {
        detalleEl.innerHTML = '<div style="color:var(--color-down)">Pérdida de poder de compra al mes: <strong>' + Fmt.peso(perdidaMes) + '</strong></div>'
          + '<div>Reajuste necesario para compensar: <strong>+' + Fmt.peso(reajusteNecesario) + '</strong> al mes</div>';
      }
    }

    if (input) {
      input.addEventListener('input', calcular);
    }
  }

  function renderTable(serie) {
    serieData = serie;
    var tbody = document.getElementById('ipc-tbody-12');
    if (!tbody || !serie || !serie.length) return;

    var rows = '';

    /* E3 (v1.5): "Acumulado año" = acumulado dentro del AÑO CALENDARIO de
       cada fila. Antes solo se calculaba para el año del reloj (2026) con
       getFullYear() sobre new Date("YYYY-MM-DD") (tz -1) — la serie termina
       en 2025 y TODAS las filas quedaban en "—". */
    var acumMap = {};
    var runningAcum = 0;
    var anioPrev = null;
    /* Serie is most-recent-first. Walk backwards to accumulate in order */
    for (var k = serie.length - 1; k >= 0; k--) {
      var anioK = parseInt(String(serie[k].fecha).slice(0, 4), 10);
      if (anioK !== anioPrev) { runningAcum = 0; anioPrev = anioK; }
      runningAcum = ((1 + runningAcum / 100) * (1 + (serie[k].valor || 0) / 100) - 1) * 100;
      acumMap[serie[k].fecha] = runningAcum;
    }

    for (var j = 0; j < Math.min(serie.length, 12); j++) {
      var item = serie[j];
      var d = Fmt.parseFecha(item.fecha);
      var mesStr = d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      mesStr = mesStr.charAt(0).toUpperCase() + mesStr.slice(1);

      var varHtml = '';
      var pct = item.valor;
      if (pct != null) {
        var arrow = pct > 0 ? '\u25B2' : (pct < 0 ? '\u25BC' : '\u25C6');
        var color = pct > 0 ? 'var(--color-down)' : (pct < 0 ? 'var(--color-up)' : 'inherit');
        varHtml = '<span style="color:' + color + '">' + arrow + ' ' + Fmt.pct(pct) + '</span>';
      }

      var acumHtml = '—';
      if (acumMap[item.fecha] != null) {
        acumHtml = Fmt.pct(acumMap[item.fecha]);
      }

      rows += '<tr><td>' + mesStr + '</td><td>' + varHtml + '</td><td>' + acumHtml + '</td></tr>';
    }
    tbody.innerHTML = rows;
  }

  function renderChart(serie) {
    if (!serie || !serie.length) return;
    var labels = [];
    var values = [];
    var colors = [];
    var limit = Math.min(serie.length, 12);

    for (var i = limit - 1; i >= 0; i--) {
      var d = Fmt.parseFecha(serie[i].fecha);
      labels.push(d.toLocaleDateString('es-CL', { month: 'short', year: '2-digit' }));
      values.push(serie[i].valor || 0);
      colors.push((serie[i].valor || 0) > 0 ? '#dc2626' : '#059669');
    }

    ChartLoader.loadWhenVisible('ipc-chart').then(function (Chart) {
      var ctx = document.getElementById('ipc-chart');
      if (!ctx) return;
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [{
            data: values,
            backgroundColor: colors,
            borderRadius: 4
          }]
        },
        options: {
          responsive: true,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false } },
            y: {
              display: true,
              grid: { color: '#e5e7eb' },
              ticks: { callback: function (v) { return v + '%'; } }
            }
          }
        }
      });
    });
  }

  // ─── New features ──────────────────────────────────────────────────────────

  function renderTableStats(serie) {
    /* C1: monthly=true — fechas "may 2025" en vez de dia suelto */
    var stats = Insights.computeTableStats(serie, 12, true);
    if (!stats) return;
    // For IPC the values are percentages — format differently
    var table = document.getElementById('ipc-tabla-12');
    var tbody = document.getElementById('ipc-tbody-12');
    if (!table || !tbody) return;

    var rows = tbody.querySelectorAll('tr');
    if (rows[stats.minIdx]) rows[stats.minIdx].classList.add('table-row--min');
    if (rows[stats.maxIdx]) rows[stats.maxIdx].classList.add('table-row--max');

    var tfoot = document.createElement('tfoot');
    tfoot.innerHTML =
      '<tr class="table-summary">' +
        '<td><strong>Resumen 12m</strong></td>' +
        '<td>Prom: ' + Fmt.pct(stats.avg) + '</td>' +
        '<td>' +
          '<span class="table-summary__extremes">' +
            '<span class="table-summary__min">Min: ' + Fmt.pct(stats.min) + ' (' + stats.minFecha + ')</span> ' +
            '<span class="table-summary__max">Max: ' + Fmt.pct(stats.max) + ' (' + stats.maxFecha + ')</span>' +
          '</span>' +
        '</td>' +
      '</tr>';
    table.appendChild(tfoot);
  }

  function renderIPCInsights(serie) {
    var el = document.getElementById('ipc-insights');
    if (!el || !serie || serie.length < 3) return;

    var items = [];

    // Streak of months with positive/negative IPC
    var streak = 1;
    var dir = serie[0].valor > 0 ? 1 : (serie[0].valor < 0 ? -1 : 0);
    for (var i = 1; i < Math.min(serie.length, 12); i++) {
      var curDir = serie[i].valor > 0 ? 1 : (serie[i].valor < 0 ? -1 : 0);
      if (curDir === dir && curDir !== 0) streak++;
      else break;
    }
    if (streak >= 3 && dir > 0) {
      items.push({ text: 'Inflación positiva por ' + streak + ' meses consecutivos.', type: 'up' });
    } else if (streak >= 2 && dir < 0) {
      items.push({ text: 'Deflación por ' + streak + ' meses consecutivos.', type: 'down' });
    }

    // Compare to previous month
    if (serie.length >= 2) {
      var curr = serie[0].valor;
      var prev = serie[1].valor;
      if (curr > prev * 1.5 && prev > 0) {
        items.push({ text: 'El IPC de este mes es significativamente mayor al mes anterior (' + Fmt.pct(curr) + ' vs ' + Fmt.pct(prev) + ').', type: 'up' });
      }
    }

    Insights.renderInsights(el, items, { invertColor: true });
  }

  function initDateComparison(serie) {
    var selectEl = document.getElementById('ipc-desde-mes');
    var montoEl = document.getElementById('ipc-compare-monto');
    var resultEl = document.getElementById('ipc-compare-result');
    if (!selectEl || !montoEl || !resultEl) return;

    var options = Insights.buildIPCMonthOptions(serie);
    if (!options.length) return;

    /* Mes de destino = ultimo dato disponible (dic-2025 mientras la serie
       este detenida). Se declara SIEMPRE en el resultado — "hoy" mentia. */
    var hastaLabel = options[0].label.toLowerCase();

    /* Incluye tambien el mes mas reciente (edge "misma fecha" → 0,00%) */
    var optHtml = '<option value="">Selecciona un mes...</option>';
    for (var i = 0; i < options.length; i++) {
      optHtml += '<option value="' + options[i].index + '">' + options[i].label + '</option>';
    }
    selectEl.innerHTML = optHtml;

    function calcular() {
      var fromIdx = parseInt(selectEl.value);
      var monto = Fmt.parseInput(montoEl.value);

      if (isNaN(fromIdx) || fromIdx < 0) {
        resultEl.innerHTML = '';
        return;
      }

      var acum = Insights.computeIPCAccumulated(serie, fromIdx, 0);
      var acumR = Math.round(acum * 100) / 100;
      var acumColor = acumR > 0 ? 'var(--color-down)' : (acumR < 0 ? 'var(--color-up)' : 'inherit');
      var linea1 = '<p style="margin:0 0 var(--space-2);font-size:var(--text-sm)">Variación del IPC entre ' + options[fromIdx].label.toLowerCase() + ' y ' + hastaLabel + ' (último dato disponible): <strong style="color:' + acumColor + '">' + Fmt.pct(acum) + '</strong></p>';

      if (isNaN(monto) || monto <= 0) {
        // Show accumulated IPC even without a specific amount
        resultEl.innerHTML =
          '<div style="padding:var(--space-3) var(--space-4);background:var(--color-surface-alt);border-radius:var(--radius)">' + linea1 + '</div>';
        return;
      }

      var valorReal = monto / (1 + acum / 100);
      var perdida = monto - valorReal;
      var cierre;
      if (acumR > 0) {
        cierre = '<p style="margin:0;font-size:var(--text-sm);color:var(--color-down)">Perdiste <strong>' + Fmt.peso(perdida) + '</strong> de poder adquisitivo. Para mantenerlo, tu sueldo debería ser <strong>' + Fmt.peso(monto * (1 + acum / 100)) + '</strong>.</p>';
      } else if (acumR < 0) {
        cierre = '<p style="margin:0;font-size:var(--text-sm);color:var(--color-up)">Hubo deflación en el período: tu dinero compra <strong>' + Fmt.peso(-perdida) + '</strong> más que entonces.</p>';
      } else {
        cierre = '<p style="margin:0;font-size:var(--text-sm)">Sin variación de IPC registrada en el período: tu poder de compra se mantiene.</p>';
      }

      resultEl.innerHTML =
        '<div style="padding:var(--space-4);background:var(--color-surface-alt);border-radius:var(--radius)">' +
          linea1 +
          '<p style="margin:0 0 var(--space-2);font-size:var(--text-sm)">Si en ' + options[fromIdx].label.toLowerCase() + ' tenías <strong>' + Fmt.peso(monto) + '</strong>, a ' + hastaLabel + ' su poder de compra real es:</p>' +
          '<p style="margin:0 0 var(--space-2);font-size:var(--text-xl);font-weight:700;color:var(--color-primary)">' + Fmt.peso(valorReal) + '</p>' +
          cierre +
        '</div>';
    }

    selectEl.addEventListener('change', calcular);
    montoEl.addEventListener('input', calcular);
  }

  return { init: init };
})();
