/* euro-page.js — Pagina dedicada Euro (dolaruf.cl/euro.html)
   Tabla 30 dias, grafico 365 dias, insights, thermometer */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  EuroPage.init();
});

var EuroPage = (function () {
  var euroValue = null;

  function init() {
    API.get('/api/data?key=euro')
      .then(function (d) {
        /* Veracidad: la serie de prod puede traer un punto con fecha FUTURA
           (p.ej. "17-jul" servido el 16) que contaminaba el grafico y los
           insights. Solo se muestran dias <= hoy. */
        if (d.euro) {
          d.euro.serie = sinDiasFuturos(d.euro.serie);
          d.euro.serie365 = sinDiasFuturos(d.euro.serie365);
        }
        if (d.euro) renderHero(d.euro);
        /* VER-03: banner si el dato supera 26h habil (72h viernes) o stale:true */
        if (d.euro && typeof DataAge !== 'undefined') DataAge.check('euro', d.euro);
        if (d.euro && d.euro.serie) renderTable(d.euro.serie);
        if (d.euro && d.euro.serie365) renderChart(d.euro.serie365);
        if (d.euro) initCalc(d.euro.valor, d.euro.fecha);
        // New features
        if (d.euro && d.euro.serie365) renderThermometer(d.euro.valor, d.euro.serie365);
        if (d.euro && d.euro.serie && d.euro.serie365) renderInsights(d.euro.serie, d.euro.serie365);
        if (d.euro && d.euro.serie) renderTableStats(d.euro.serie);
        // v1.5: búsqueda por fecha exacta (paridad con /dolar y /uf)
        if (d.euro) initEuroDateLookup(d.euro.serie365, d.euro.valor);
      })
      .catch(function () {
        var el = document.getElementById('euro-valor-hoy');
        if (el) el.textContent = 'Error al cargar';
      });
  }

  function sinDiasFuturos(serie) {
    if (!serie || !serie.length) return serie;
    var hoy = Fmt.fechaISO(new Date());
    return serie.filter(function (p) { return String(p.fecha).slice(0, 10) <= hoy; });
  }

  function renderHero(euro) {
    var valEl = document.getElementById('euro-valor-hoy');
    var fechaEl = document.getElementById('euro-fecha-hoy');
    var varEl = document.getElementById('euro-variacion');

    if (valEl) valEl.textContent = Fmt.peso(euro.valor);
    if (fechaEl) {
      var d = Fmt.parseFecha(euro.fecha);
      fechaEl.textContent = d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }
    if (varEl && euro.variacion != null) {
      /* C1: direccion segun el valor MOSTRADO (redondeado a 2 decimales) */
      var vR = Math.round(euro.variacion * 100) / 100;
      var isUp = vR > 0;
      var isDown = vR < 0;
      var arrow = isUp ? '\u25B2' : (isDown ? '\u25BC' : '\u25C6');
      var cls = isUp ? 'badge badge--danger' : (isDown ? 'badge badge--success' : 'badge badge--info');
      varEl.className = 'card__variation ' + cls;
      varEl.textContent = arrow + ' ' + Fmt.pct(vR) + ' vs ayer';
    }
    // CONTENT-03: populate temporal prose paragraph
    var proseValEl = document.getElementById('euro-prose-valor');
    var proseFechaEl = document.getElementById('euro-prose-fecha');
    /* E4: el HTML ya antepone '$' al span — Fmt.peso agregaba otro ("$$1.056") */
    if (proseValEl) proseValEl.textContent = Fmt.clp(Math.round(euro.valor), 0);
    if (proseFechaEl) {
      var dp = Fmt.parseFecha(euro.fecha);
      proseFechaEl.textContent = dp.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
      proseFechaEl.setAttribute('datetime', euro.fecha.slice(0, 10));
    }
    // Item 3: Título dinámico
    var h1 = document.querySelector('h1');
    if (h1 && euro.fecha && euro.valor) {
      var d3 = Fmt.parseFecha(euro.fecha);
      var mesAnio = d3.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      mesAnio = mesAnio.charAt(0).toUpperCase() + mesAnio.slice(1);
      h1.textContent = 'Euro Chile, ' + mesAnio + ' — ' + Fmt.peso(euro.valor);
      document.title = 'Euro Chile ' + mesAnio + ' — ' + Fmt.peso(euro.valor) + ' | dolaruf.cl';
    }
  }

  function renderTable(serie) {
    var tbody = document.getElementById('euro-tbody-30');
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
        var color = pctR > 0 ? 'var(--color-down)' : (pctR < 0 ? 'var(--color-up)' : 'inherit');
        varHtml = '<span style="color:' + color + '">' + arrow + ' ' + Fmt.pct(pctR) + '</span>';
      }
      rows += '<tr><td>' + fechaStr + '</td><td>' + Fmt.peso(item.valor) + '</td><td>' + varHtml + '</td></tr>';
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
    ChartLoader.createLine('euro-chart-365', labels, values, { color: '#0284c7' });
  }

  function initCalc(valor, fecha) {
    euroValue = valor;
    var calcEur = document.getElementById('euro-calc-eur');
    var calcClp = document.getElementById('euro-calc-clp');
    var calcInfo = document.getElementById('euro-calc-info');

    if (calcInfo) {
      calcInfo.textContent = 'Valor euro: ' + Fmt.peso(euroValue) + ' (' + Fmt.parseFecha(fecha).toLocaleDateString('es-CL') + ')';
    }

    if (calcEur) {
      calcEur.addEventListener('input', function () {
        var val = Fmt.parseInput(calcEur.value);
        if (!isNaN(val) && val >= 0) {
          calcClp.value = Fmt.clp(val * euroValue, 0);
        } else { calcClp.value = ''; }
      });
    }
    if (calcClp) {
      calcClp.addEventListener('input', function () {
        var val = Fmt.parseInput(calcClp.value);
        if (!isNaN(val) && val >= 0) {
          calcEur.value = Fmt.clp(val / euroValue, 2);
        } else { calcEur.value = ''; }
      });
    }
  }

  // ─── New features ──────────────────────────────────────────────────────────

  function renderThermometer(valorHoy, serie365) {
    var el = document.getElementById('euro-thermometer');
    var data = Insights.computePercentile(serie365, valorHoy);
    Insights.renderThermometer(el, data, 'euro', valorHoy, { formatFn: Fmt.peso, invertColor: true });
  }

  function renderInsights(serie, serie365) {
    var el = document.getElementById('euro-insights');
    var items = Insights.generateInsights(serie, serie365, 'Euro', { invertColor: true });
    Insights.renderInsights(el, items, { invertColor: true });
  }

  function renderTableStats(serie) {
    var stats = Insights.computeTableStats(serie, 30);
    Insights.enrichTable('euro-tabla-30', 'euro-tbody-30', stats, Fmt.peso, '', 'Resumen 30d');
  }

  // v1.5: búsqueda euro por fecha exacta — serie365 local, y si la fecha no
  // está, vía /api/historico (el CSP bloquea mindicador.cl directo)
  function initEuroDateLookup(serie365, valorHoy) {
    var input = document.getElementById('euro-fecha-lookup');
    var result = document.getElementById('euro-fecha-lookup-result');
    if (!input || !result) return;

    var today = Fmt.fechaISO(new Date());
    input.max = today;

    var lookup = {};
    if (serie365) {
      for (var i = 0; i < serie365.length; i++) {
        var f = String(serie365[i].fecha).split('T')[0];
        lookup[f] = serie365[i].valor;
      }
    }

    input.addEventListener('change', function () {
      var dateISO = input.value;
      if (!dateISO) return;

      if (lookup[dateISO] != null) {
        showEuroResult(dateISO, lookup[dateISO], valorHoy, result);
        return;
      }

      var anio = dateISO.split('-')[0];
      result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-text-secondary)">Consultando...</p>';
      result.style.display = '';

      fetch('/api/historico?ind=euro&year=' + encodeURIComponent(anio))
        .then(function (r) {
          if (!r.ok) throw new Error('historico ' + r.status);
          return r.json();
        })
        .then(function (data) {
          var valor = null;
          if (data.serie) {
            for (var k = 0; k < data.serie.length; k++) {
              if (String(data.serie[k].fecha).slice(0, 10) === dateISO) { valor = data.serie[k].valor; break; }
            }
          }
          if (valor != null) {
            showEuroResult(dateISO, valor, valorHoy, result);
          } else {
            result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-text-secondary)">No hay dato para esa fecha (puede ser fin de semana, feriado o fuera de rango).</p>';
          }
        })
        .catch(function () {
          result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-down)">La fuente de datos (mindicador.cl) no respondió. Vuelve a intentarlo más tarde.</p>';
        });
    });
  }

  function showEuroResult(dateISO, valor, valorHoy, el) {
    var d = new Date(dateISO + 'T12:00:00');
    var fechaStr = d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    var diff = (valorHoy && valor) ? valorHoy - valor : null;
    var diffStr = '';
    if (diff !== null) {
      var color = diff >= 0 ? 'var(--color-down)' : 'var(--color-up)';
      /* signo ANTES del $ — Fmt.peso(-80) daria "$-80" */
      var sign = diff >= 0 ? '+' : '-';
      diffStr = '<p style="margin:var(--space-2) 0 0;font-size:var(--text-sm);color:var(--color-text-secondary)">Variación respecto a hoy: <strong style="color:' + color + '">' + sign + Fmt.peso(Math.abs(diff)) + '</strong></p>';
    }
    el.innerHTML =
      '<div style="padding:var(--space-4);background:var(--color-surface-alt);border-radius:var(--radius)">' +
        '<p style="margin:0 0 var(--space-1);font-size:var(--text-sm);color:var(--color-text-secondary)">' + fechaStr + '</p>' +
        '<p style="margin:0 0 var(--space-2);font-size:var(--text-xl);font-weight:700">' + Fmt.peso(valor) + '</p>' +
        diffStr +
      '</div>';
    el.style.display = '';
  }

  return { init: init };
})();
