/* utm-page.js — Pagina dedicada UTM (dolaruf.cl/utm.html)
   Tabla 12 meses, grafico barras */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  UTMPage.init();
});

var UTMPage = (function () {
  var utmValue = null;

  var MULTAS = [
    { infraccion: 'Exceso leve de velocidad (hasta 20 km/h)', min: 1, max: 1.5 },
    { infraccion: 'No respetar disco PARE o CEDA', min: 1, max: 1.5 },
    { infraccion: 'Conducir con licencia vencida', min: 1, max: 3 },
    { infraccion: 'No usar cinturón de seguridad', min: 1, max: 1.5 },
    { infraccion: 'Uso de celular al conducir', min: 1, max: 2 },
    { infraccion: 'Estacionar en lugar prohibido', min: 0.5, max: 1 },
    { infraccion: 'Exceso grave de velocidad (20-30 km/h)', min: 1.5, max: 3 },
    { infraccion: 'No respetar semáforo en rojo', min: 1.5, max: 3 },
    { infraccion: 'Conducir sin licencia', min: 3, max: 5 },
    { infraccion: 'Conducir en estado de ebriedad', min: 3, max: 10 }
  ];

  function init() {
    /* E2 (v1.5): /api/data (key "latest") sirve utm SOLO con {valor, fecha}
       — sin serie — y la tabla 12 meses quedaba en "Cargando datos..."
       para siempre. La serie vive en /api/data?key=utm. */
    Promise.all([
      API.get('/api/data?key=utm'),
      API.get('/api/data?key=uf').catch(function () { return null; })
    ])
      .then(function (results) {
        var d = results[0] || {};
        var dUF = results[1];
        if (d.utm) renderHero(d.utm);
        /* VER-03: banner si el dato supera 40 dias o viene stale:true */
        if (d.utm && typeof DataAge !== 'undefined') DataAge.check('utm', d.utm);
        if (d.utm && d.utm.serie) renderTable(d.utm.serie);
        if (d.utm && d.utm.serie) renderTableStats(d.utm.serie);
        if (d.utm && d.utm.serie) renderChart(d.utm.serie);
        if (d.utm) initCalc(d.utm.valor, d.utm.fecha);
        if (d.utm) renderMultas(d.utm.valor);
        /* V7: ejemplos multa/UTA con el valor UTM real del mes vigente */
        if (d.utm) updateEjemplos(d.utm.valor, d.utm.fecha);
        // Item 2: Equivalencias cruzadas
        if (d.utm && dUF && dUF.uf) renderEquivUTM(d.utm.valor, dUF.uf.valor);
      })
      .catch(function () {
        var el = document.getElementById('utm-valor-hoy');
        if (el) el.textContent = 'Error al cargar';
      });
  }

  function renderHero(utm) {
    var valEl = document.getElementById('utm-valor-hoy');
    var fechaEl = document.getElementById('utm-fecha-hoy');
    if (valEl) valEl.textContent = Fmt.peso(utm.valor);
    if (fechaEl) {
      var d = Fmt.parseFecha(utm.fecha);
      fechaEl.textContent = 'Valor UTM ' + d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
    }
    // Item 3: Título dinámico
    var h1 = document.querySelector('h1');
    if (h1 && utm.fecha && utm.valor) {
      var d3 = Fmt.parseFecha(utm.fecha);
      var mesAnio = d3.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      mesAnio = mesAnio.charAt(0).toUpperCase() + mesAnio.slice(1);
      h1.textContent = 'Valor UTM ' + mesAnio + ' en Chile — ' + Fmt.peso(utm.valor);
      document.title = 'Valor UTM ' + mesAnio + ' Chile — ' + Fmt.peso(utm.valor) + ' | dolaruf.cl';
    }
  }

  function renderTable(serie) {
    var tbody = document.getElementById('utm-tbody-12');
    if (!tbody || !serie || !serie.length) return;

    var rows = '';
    for (var i = 0; i < Math.min(serie.length, 12); i++) {
      var item = serie[i];
      var d = Fmt.parseFecha(item.fecha);
      var mesStr = d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      mesStr = mesStr.charAt(0).toUpperCase() + mesStr.slice(1);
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
      rows += '<tr><td>' + mesStr + '</td><td>' + Fmt.peso(item.valor) + '</td><td>' + varHtml + '</td></tr>';
    }
    tbody.innerHTML = rows;
  }

  function renderChart(serie) {
    if (!serie || !serie.length) return;
    var labels = [];
    var values = [];
    var limit = Math.min(serie.length, 12);
    for (var i = limit - 1; i >= 0; i--) {
      var d = Fmt.parseFecha(serie[i].fecha);
      labels.push(d.toLocaleDateString('es-CL', { month: 'short', year: '2-digit' }));
      values.push(serie[i].valor);
    }

    ChartLoader.loadWhenVisible('utm-chart-12').then(function (Chart) {
      var ctx = document.getElementById('utm-chart-12');
      if (!ctx) return;
      new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [{
            data: values,
            backgroundColor: '#059669',
            borderRadius: 4
          }]
        },
        options: {
          responsive: true,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false } },
            y: { display: true, grid: { color: '#e5e7eb' } }
          }
        }
      });
    });
  }

  function initCalc(valor, fecha) {
    utmValue = valor;
    var calcUtm = document.getElementById('utm-calc-utm');
    var calcClp = document.getElementById('utm-calc-clp');
    var calcInfo = document.getElementById('utm-calc-info');

    if (calcInfo) {
      var d = Fmt.parseFecha(fecha);
      calcInfo.textContent = 'Valor UTM: ' + Fmt.peso(utmValue) + ' (' + d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' }) + ')';
    }

    /* F8 (v1.5): 'input' en vez de 'keyup' — keyup ignoraba paste/autofill */
    if (calcUtm) {
      calcUtm.addEventListener('input', function () {
        var val = Fmt.parseInput(calcUtm.value);
        if (!isNaN(val) && val >= 0) {
          calcClp.value = Fmt.clp(val * utmValue, 0);
        } else { calcClp.value = ''; }
      });
    }
    if (calcClp) {
      calcClp.addEventListener('input', function () {
        var val = Fmt.parseInput(calcClp.value);
        if (!isNaN(val) && val >= 0) {
          calcUtm.value = Fmt.clp(val / utmValue, 2);
        } else { calcUtm.value = ''; }
      });
    }
  }

  function renderTableStats(serie) {
    /* C1: monthly=true — fechas "ago 2025" en vez de "1 ago" */
    var stats = Insights.computeTableStats(serie, 12, true);
    Insights.enrichTable('utm-tabla-12', 'utm-tbody-12', stats, Fmt.peso, '', 'Resumen 12m');
  }

  function renderMultas(valor) {
    var tbody = document.getElementById('utm-multas-tbody');
    if (!tbody) return;

    /* Formato chileno: "1,5" y no "1.5" en los rangos UTM */
    function numCL(n) { return String(n).replace('.', ','); }

    var rows = '';
    for (var i = 0; i < MULTAS.length; i++) {
      var m = MULTAS[i];
      var minPesos = Fmt.peso(m.min * valor);
      var maxPesos = Fmt.peso(m.max * valor);
      var utmStr = m.min === m.max ? numCL(m.min) + ' UTM' : numCL(m.min) + ' a ' + numCL(m.max) + ' UTM';
      var pesosStr = m.min === m.max ? minPesos : minPesos + ' a ' + maxPesos;
      rows += '<tr><td>' + m.infraccion + '</td><td>' + utmStr + '</td><td>' + pesosStr + '</td></tr>';
    }
    tbody.innerHTML = rows;
    // Item 7: Actualizar valores en FAQ de multas
    updateFaqMultas(valor);
  }

  /* V7 (v1.5): rellena los ejemplos estaticos de utm.html (multa 2 UTM y
     FAQ UTA) con el valor UTM real del mes — antes habia cifras falsas
     hardcodeadas ("$68.306 junio 2026"). Si el JS no corre, el HTML trae
     un fallback generico sin cifras. */
  function updateEjemplos(valor, fecha) {
    if (!valor) return;
    var mesStr = '';
    if (fecha) {
      var d = Fmt.parseFecha(fecha);
      if (!isNaN(d.getTime())) {
        mesStr = d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      }
    }
    var ejValor = document.getElementById('utm-ej-valor');
    var ejTotal = document.getElementById('utm-ej-total');
    if (ejValor) ejValor.textContent = Fmt.peso(valor) + (mesStr ? ' (' + mesStr + ')' : '');
    if (ejTotal) ejTotal.textContent = Fmt.peso(2 * valor);
    var utaMes = document.getElementById('utm-uta-mes');
    var utaValor = document.getElementById('utm-uta-valor');
    var utaTotal = document.getElementById('utm-uta-total');
    if (utaMes && mesStr) utaMes.textContent = mesStr;
    if (utaValor) utaValor.textContent = Fmt.peso(valor);
    if (utaTotal) utaTotal.textContent = Fmt.peso(12 * valor);
  }

  // Item 2: Equivalencia UTM en UF
  function renderEquivUTM(utmValor, ufValor) {
    var el = document.getElementById('utm-equiv-uf');
    if (!el || !ufValor || ufValor <= 0) return;
    var utmEnUF = utmValor / ufValor;
    el.textContent = '1 UTM = ' + Fmt.clp(utmEnUF, 3) + ' UF';
  }

  // Item 7: Actualizar valores dinámicos en FAQ de multas
  function updateFaqMultas(valor) {
    var faqMap = {
      'faq-multa-semaforo':  { min: 1.5, max: 3 },
      'faq-multa-vel-leve':  { min: 1,   max: 1.5 },
      'faq-multa-vel-grave': { min: 1.5, max: 3 },
      'faq-multa-celular':   { min: 1,   max: 2 },
      'faq-multa-cinturon':  { min: 1,   max: 1.5 }
    };
    var ids = Object.keys(faqMap);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var el = document.getElementById(id);
      if (!el) continue;
      var m = faqMap[id];
      el.textContent = Fmt.peso(m.min * valor) + ' a ' + Fmt.peso(m.max * valor);
    }
  }

  return { init: init };
})();

