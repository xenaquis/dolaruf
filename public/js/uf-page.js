/* uf-page.js — Pagina dedicada UF (dolaruf.cl/uf.html)
   Tabla 30 dias, grafico 365 dias, calculadora, calendario, insights */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  UFPage.init();
});

var UFPage = (function () {
  var ufValue = null;
  var calendarSerie = null;
  var calendarMonth = null;
  var calendarYear = null;

  function init() {
    Promise.all([
      API.get('/api/data?key=uf'),
      API.get('/api/data?key=dolar').catch(function () { return null; })
    ])
      .then(function (results) {
        var d = results[0] || {};
        var dolarData = results[1];
        if (d.uf) renderHero(d.uf);
        /* VER-03: banner si el dato supera 26h o viene stale:true */
        if (d.uf && typeof DataAge !== 'undefined') DataAge.check('uf', d.uf);
        if (d.uf && d.uf.serie) renderTable(d.uf.serie);
        if (d.uf && d.uf.serie365) renderChart(d.uf.serie365);
        if (d.uf) initCalc(d.uf.valor, d.uf.fecha);
        if (d.uf) initArriendo(d.uf.valor, d.uf.fecha);
        if (d.uf && d.uf.serie365) renderThermometer(d.uf.valor, d.uf.serie365, d.uf.serie);
        if (d.uf && d.uf.serie && d.uf.serie365) renderInsights(d.uf.serie, d.uf.serie365);
        if (d.uf && d.uf.serie) renderTableStats(d.uf.serie);
        if (d.uf && d.uf.serie365) renderFutureDays(d.uf.serie365);
        if (d.uf && d.uf.serie365) initCalendar(d.uf.serie365);
        if (d.uf && dolarData && dolarData.dolar && d.uf.serie365) renderEquivalencias(d.uf, dolarData.dolar);
        if (d.uf) initDateLookup(d.uf.serie365, d.uf.valor);
      })
      .catch(function () {
        var el = document.getElementById('uf-valor-hoy');
        if (el) el.textContent = 'Error al cargar';
      });
  }

  function renderHero(uf) {
    var valEl = document.getElementById('uf-valor-hoy');
    var fechaEl = document.getElementById('uf-fecha-hoy');
    var varEl = document.getElementById('uf-variacion');

    if (valEl) valEl.textContent = '$' + Fmt.uf(uf.valor);
    if (fechaEl) {
      var d = Fmt.parseFecha(uf.fecha);
      fechaEl.textContent = d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }
    if (varEl && uf.variacion != null) {
      /* C1: direccion segun el valor MOSTRADO (redondeado a 2 decimales) */
      var vR = Math.round(uf.variacion * 100) / 100;
      var isUp = vR > 0;
      var isDown = vR < 0;
      var arrow = isUp ? '\u25B2' : (isDown ? '\u25BC' : '\u25C6');
      var cls = isUp ? 'badge badge--success' : (isDown ? 'badge badge--danger' : 'badge badge--info');
      varEl.className = 'card__variation ' + cls;
      varEl.textContent = arrow + ' ' + Fmt.pct(vR) + ' vs ayer';
    }
    // CONTENT-03: populate temporal prose paragraph
    var proseValEl = document.getElementById('uf-prose-valor');
    var proseFechaEl = document.getElementById('uf-prose-fecha');
    if (proseValEl) proseValEl.textContent = Fmt.uf(uf.valor);
    if (proseFechaEl) {
      var dp = Fmt.parseFecha(uf.fecha);
      proseFechaEl.textContent = dp.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
      proseFechaEl.setAttribute('datetime', uf.fecha.slice(0, 10));
    }
    // Item 3: Título dinámico
    var h1 = document.querySelector('h1');
    if (h1 && uf.fecha && uf.valor) {
      var d3 = Fmt.parseFecha(uf.fecha);
      var mesAnio = d3.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      mesAnio = mesAnio.charAt(0).toUpperCase() + mesAnio.slice(1);
      h1.textContent = 'Valor UF ' + mesAnio + ' Chile — $' + Fmt.uf(uf.valor);
      document.title = 'Valor UF ' + mesAnio + ' Chile — $' + Fmt.uf(uf.valor) + ' | dolaruf.cl';
    }
  }

  function renderTable(serie) {
    var tbody = document.getElementById('uf-tbody-30');
    if (!tbody || !serie || !serie.length) return;

    var rows = '';
    for (var i = 0; i < Math.min(serie.length, 30); i++) {
      var item = serie[i];
      var d = Fmt.parseFecha(item.fecha);
      var fechaStr = d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
      var varHtml = '';
      if (i < serie.length - 1) {
        var prev = serie[i + 1].valor;
        var diff = item.valor - prev;
        var pct = prev ? ((diff / prev) * 100) : 0;
        /* C1: flecha segun el valor MOSTRADO (redondeado) \u2014 "\u25B2 +0,00%" mentia */
        var pctR = Math.round(pct * 100) / 100;
        var arrow = pctR > 0 ? '\u25B2' : (pctR < 0 ? '\u25BC' : '\u25C6');
        var color = pctR > 0 ? 'var(--color-up)' : (pctR < 0 ? 'var(--color-down)' : 'inherit');
        varHtml = '<span style="color:' + color + '">' + arrow + ' ' + Fmt.pct(pctR) + '</span>';
      }
      rows += '<tr><td>' + fechaStr + '</td><td>$' + Fmt.uf(item.valor) + '</td><td>' + varHtml + '</td></tr>';
    }
    tbody.innerHTML = rows;
  }

  function renderChart(serie365) {
    if (!serie365 || !serie365.length) return;
    var labels = [];
    var values = [];
    for (var i = serie365.length - 1; i >= 0; i--) {
      var d = Fmt.parseFecha(serie365[i].fecha);
      labels.push(d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }));
      values.push(serie365[i].valor);
    }
    ChartLoader.createLine('uf-chart-365', labels, values, { color: '#059669' });
  }

  function initCalc(valor, fecha) {
    ufValue = valor;
    var calcUf = document.getElementById('uf-calc-uf');
    var calcClp = document.getElementById('uf-calc-clp');
    var calcInfo = document.getElementById('uf-calc-info');

    if (calcInfo) {
      calcInfo.textContent = 'Valor UF usado: $' + Fmt.uf(ufValue) + ' (' + Fmt.parseFecha(fecha).toLocaleDateString('es-CL') + ')';
    }

    /* 'input' y no 'keyup': keyup no se dispara al pegar con el mouse
       ni con autocompletado movil (la home ya usaba 'input'). */
    if (calcUf) {
      calcUf.addEventListener('input', function () {
        var val = Fmt.parseInput(calcUf.value);
        if (!isNaN(val) && val >= 0) {
          calcClp.value = Fmt.clp(val * ufValue, 0);
        } else { calcClp.value = ''; }
      });
    }
    if (calcClp) {
      calcClp.addEventListener('input', function () {
        var val = Fmt.parseInput(calcClp.value);
        if (!isNaN(val) && val >= 0) {
          calcUf.value = Fmt.uf(val / ufValue);
        } else { calcUf.value = ''; }
      });
    }
  }

  function initArriendo(valor, fecha) {
    var input = document.getElementById('uf-arriendo-uf');
    var resultEl = document.getElementById('uf-arriendo-clp');
    var extrasEl = document.getElementById('uf-arriendo-extras');
    var infoEl = document.getElementById('uf-arriendo-info');

    if (infoEl) {
      infoEl.textContent = 'UF del día: $' + Fmt.uf(valor) + ' (' + Fmt.parseFecha(fecha).toLocaleDateString('es-CL') + ')';
    }

    if (!input) return;
    input.addEventListener('input', function () {
      var uf = Fmt.parseInput(input.value);
      if (isNaN(uf) || uf <= 0) {
        if (resultEl) resultEl.textContent = '--';
        if (extrasEl) extrasEl.innerHTML = '';
        return;
      }
      var mensual = uf * valor;
      if (resultEl) resultEl.textContent = Fmt.peso(mensual);
      if (extrasEl) {
        var gastos = Math.round(mensual * 0.10);
        extrasEl.innerHTML = '<div>Gastos comunes (~10%): <strong>' + Fmt.peso(gastos) + '</strong></div>'
          + '<div>Total estimado: <strong>' + Fmt.peso(mensual + gastos) + '</strong></div>'
          + '<div>Costo anual: <strong>' + Fmt.peso(mensual * 12) + '</strong></div>';
      }
    });
  }

  // ─── New features ──────────────────────────────────────────────────────────

  function renderThermometer(valorHoy, serie365, serie) {
    var el = document.getElementById('uf-thermometer');
    var data = Insights.computePercentile(serie365, valorHoy);
    /* C1: el percentil no informa nada para la UF (casi siempre sube:
       "mas alto que el 91% del año" es trivial). Se reemplaza por la
       variacion de los ultimos 30 dias, que si es util. */
    var textoIntro = null;
    if (serie && serie.length >= 2) {
      var n = Math.min(serie.length, 30);
      var vAntes = serie[n - 1].valor;
      var diff = valorHoy - vAntes;
      var pct = vAntes ? (diff / vAntes) * 100 : 0;
      var diffR = Math.round(diff * 100) / 100;
      var ventana = n >= 28 ? 'en los últimos 30 días' : 'en los últimos ' + n + ' días';
      if (diffR === 0) {
        textoIntro = 'La UF se mantiene <strong>sin variación</strong> ' + ventana + '.';
      } else if (diffR > 0) {
        textoIntro = 'La UF ha subido <strong>$' + Fmt.uf(diff) + ' (' + Fmt.pct(pct) + ')</strong> ' + ventana + '.';
      } else {
        textoIntro = 'La UF ha bajado <strong>$' + Fmt.uf(Math.abs(diff)) + ' (' + Fmt.pct(pct) + ')</strong> ' + ventana + ' — algo poco habitual.';
      }
    }
    Insights.renderThermometer(el, data, 'UF', valorHoy, { formatFn: Fmt.uf, invertColor: false, textoIntro: textoIntro });
  }

  function renderInsights(serie, serie365) {
    var el = document.getElementById('uf-insights');
    var items = Insights.generateInsights(serie, serie365, 'UF', { invertColor: false });
    Insights.renderInsights(el, items, { invertColor: false });
  }

  function renderTableStats(serie) {
    var stats = Insights.computeTableStats(serie, 30);
    Insights.enrichTable('uf-tabla-30', 'uf-tbody-30', stats, Fmt.uf, '$', 'Resumen 30d');
  }

  function renderFutureDays(serie365) {
    var section = document.getElementById('uf-manana');
    var container = document.getElementById('uf-future-container');
    if (!section || !container) return;

    var future = Insights.extractFutureUF(serie365);
    /* La seccion es visible por defecto con min-height reservado (anti-CLS);
       solo se oculta si el BCCh no tiene valores futuros publicados. */
    if (!future.length) { section.style.display = 'none'; return; }

    section.style.display = '';

    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    var tomorrowStr = Fmt.fechaISO(tomorrow);

    var html = '<div class="uf-future">';
    html += '<p class="uf-future__title">Valores UF ya publicados por el Banco Central</p>';
    html += '<p class="uf-future__subtitle">El BCCh publica valores UF del 10 al 9 del mes siguiente. Estos valores ya están confirmados.</p>';
    html += '<div class="uf-future__grid">';
    for (var i = 0; i < future.length; i++) {
      var item = future[i];
      var d = Fmt.parseFecha(item.fecha);
      var dateStr = d.toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' });
      var isTomorrow = item.fecha === tomorrowStr;
      var cls = 'uf-future__item' + (isTomorrow ? ' uf-future__item--tomorrow' : '');
      var label = isTomorrow ? 'MAÑANA' : dateStr;
      html += '<div class="' + cls + '">';
      html += '<span class="uf-future__item-date">' + label + '</span>';
      html += '<span class="uf-future__item-val">$' + Fmt.uf(item.valor) + '</span>';
      html += '</div>';
    }
    html += '</div></div>';
    container.innerHTML = html;
  }

  function initCalendar(serie365) {
    calendarSerie = serie365;
    var now = new Date();
    calendarMonth = now.getMonth();
    calendarYear = now.getFullYear();
    renderCalendarView();
  }

  function renderCalendarView() {
    var container = document.getElementById('uf-calendar-container');
    var navEl = document.getElementById('uf-calendar-nav');
    if (!container || !calendarSerie) return;

    var calData = Insights.buildCalendarMonth(calendarSerie, calendarYear, calendarMonth);
    if (!calData) return;

    // Update nav
    if (navEl) {
      navEl.innerHTML =
        '<button type="button" class="uf-calendar__nav-btn" id="uf-cal-prev">&larr; Anterior</button>' +
        '<span class="uf-calendar__nav-title">' + calData.monthName + '</span>' +
        '<button type="button" class="uf-calendar__nav-btn" id="uf-cal-next">Siguiente &rarr;</button>';

      // Disable next if already at current month
      var now = new Date();
      var nextBtn = document.getElementById('uf-cal-next');
      if (nextBtn && calendarYear === now.getFullYear() && calendarMonth >= now.getMonth()) {
        nextBtn.disabled = true;
      }

      // Disable prev al primer mes CON datos: la serie cubre 365 dias, asi que
      // el mes (now-12) solo tiene datos parciales y (now-13) queda vacio.
      var prevBtn = document.getElementById('uf-cal-prev');
      var minDate = new Date(now.getFullYear() - 1, now.getMonth() + 1, 1);
      if (prevBtn && new Date(calendarYear, calendarMonth, 1) <= minDate) {
        prevBtn.disabled = true;
      }

      setupCalendarNav();
    }

    Insights.renderCalendar(container, calData);
  }

  function setupCalendarNav() {
    var prevBtn = document.getElementById('uf-cal-prev');
    var nextBtn = document.getElementById('uf-cal-next');

    if (prevBtn) {
      prevBtn.onclick = function () {
        calendarMonth--;
        if (calendarMonth < 0) { calendarMonth = 11; calendarYear--; }
        renderCalendarView();
      };
    }
    if (nextBtn) {
      nextBtn.onclick = function () {
        calendarMonth++;
        if (calendarMonth > 11) { calendarMonth = 0; calendarYear++; }
        renderCalendarView();
      };
    }
  }

  // Item 2: Equivalencias cruzadas
  function renderEquivalencias(uf, dolar) {
    var ufEnUSDEl = document.getElementById('uf-equiv-usd');
    var ufVarAnioEl = document.getElementById('uf-equiv-var-anio');

    if (ufEnUSDEl && dolar && dolar.valor > 0) {
      var ufEnUSD = uf.valor / dolar.valor;
      ufEnUSDEl.textContent = '1 UF = ' + Fmt.clp(ufEnUSD, 2) + ' USD';
    }

    if (ufVarAnioEl && uf.serie365) {
      // Buscar el primer valor del año actual en serie365
      var anioActual = new Date().getFullYear();
      var ufEnero = null;
      for (var i = uf.serie365.length - 1; i >= 0; i--) {
        var f = Fmt.parseFecha(uf.serie365[i].fecha);
        if (f.getFullYear() === anioActual && f.getMonth() === 0) {
          ufEnero = uf.serie365[i].valor;
          break;
        }
      }
      if (ufEnero && ufEnero > 0) {
        var varAnio = ((uf.valor / ufEnero) - 1) * 100;
        var sign = varAnio >= 0 ? '+' : '';
        ufVarAnioEl.textContent = 'UF ' + sign + Fmt.clp(varAnio, 2) + '% en ' + anioActual;
      }
    }
  }

  // Item 1: Búsqueda UF por fecha exacta
  function initDateLookup(serie365, valorHoy) {
    var input = document.getElementById('uf-fecha-lookup');
    var result = document.getElementById('uf-fecha-lookup-result');
    if (!input || !result) return;

    // Max = hoy
    var today = Fmt.fechaISO(new Date());
    input.max = today;

    // Construir lookup desde serie365
    var lookup = {};
    if (serie365) {
      for (var i = 0; i < serie365.length; i++) {
        var f = serie365[i].fecha.split('T')[0];
        lookup[f] = serie365[i].valor;
      }
    }

    input.addEventListener('change', function () {
      var dateISO = input.value; // YYYY-MM-DD
      if (!dateISO) return;

      // Cache local primero
      if (lookup[dateISO] != null) {
        showUFResult(dateISO, lookup[dateISO], valorHoy, result);
        return;
      }

      // E1 (v1.5): via proxy /api/historico (el CSP bloquea mindicador.cl directo)
      var anio = dateISO.split('-')[0];
      result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-text-secondary)">Consultando...</p>';
      result.style.display = '';

      fetch('/api/historico?ind=uf&year=' + encodeURIComponent(anio))
        .then(function (r) {
          if (!r.ok) throw new Error('historico ' + r.status);
          return r.json();
        })
        .then(function (d) {
          var valor = null;
          if (d.serie) {
            for (var k = 0; k < d.serie.length; k++) {
              if (String(d.serie[k].fecha).slice(0, 10) === dateISO) { valor = d.serie[k].valor; break; }
            }
          }
          if (valor != null) {
            showUFResult(dateISO, valor, valorHoy, result);
          } else {
            /* La UF SI tiene valor todos los dias (incluidos fines de semana):
               si falta, la fecha esta fuera del rango publicado. */
            result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-text-secondary)">No hay dato de UF para esa fecha: está fuera del rango publicado (desde el año 2000 y hasta el día 9 del mes siguiente al actual).</p>';
          }
        })
        .catch(function () {
          result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-down)">La fuente de datos (mindicador.cl) no respondió. Vuelve a intentarlo más tarde.</p>';
        });
    });
  }

  function showUFResult(dateISO, valor, valorHoy, el) {
    var d = new Date(dateISO + 'T12:00:00');
    var fechaStr = d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    var diff = (valorHoy && valor) ? valorHoy - valor : null;
    var diffStr = '';
    if (diff !== null) {
      var color = diff >= 0 ? 'var(--color-up)' : 'var(--color-down)';
      /* signo ANTES del $ — con diff negativo quedaba "$-..." */
      var sign = diff >= 0 ? '+' : '-';
      diffStr = '<p style="margin:var(--space-2) 0 0;font-size:var(--text-sm);color:var(--color-text-secondary)">Variación respecto a hoy: <strong style="color:' + color + '">' + sign + '$' + Fmt.uf(Math.abs(diff)) + '</strong> por UF</p>';
    }
    el.innerHTML =
      '<div style="padding:var(--space-4);background:var(--color-surface-alt);border-radius:var(--radius)">' +
        '<p style="margin:0 0 var(--space-1);font-size:var(--text-sm);color:var(--color-text-secondary)">' + fechaStr + '</p>' +
        '<p style="margin:0 0 var(--space-2);font-size:var(--text-xl);font-weight:700">$' + Fmt.uf(valor) + '</p>' +
        diffStr +
      '</div>';
    el.style.display = '';
  }

  return { init: init };
})();
