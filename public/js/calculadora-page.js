/* calculadora-page.js — Hub de calculadoras (dolaruf.cl/calculadora.html)
   Mini-calcs funcionales con datos live */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  CalcHub.init();
});

var CalcHub = (function () {
  var rates = {};

  function init() {
    API.get('/api/data')
      .then(function (d) {
        if (d.uf)    rates.uf    = d.uf.valor;
        if (d.dolar) rates.dolar = d.dolar.valor;
        if (d.euro)  rates.euro  = d.euro.valor;
        if (d.utm)   rates.utm   = d.utm.valor;

        updateInfo('hub-uf-info',  'UF',            d.uf,    2, false);
        updateInfo('hub-usd-info', 'dólar',    d.dolar, 2, false);
        updateInfo('hub-eur-info', 'euro',          d.euro,  2, false);
        updateInfo('hub-utm-info', 'UTM',           d.utm,   0, true);

        bindMiniCalc('hub-uf',  'hub-uf-clp',  'uf');
        bindMiniCalc('hub-usd', 'hub-usd-clp', 'dolar');
        bindMiniCalc('hub-eur', 'hub-eur-clp', 'euro');
        bindMiniCalc('hub-utm', 'hub-utm-clp', 'utm');
        initHonorarios();
      })
      .catch(function () {
        var ids = ['hub-uf-info', 'hub-usd-info', 'hub-eur-info', 'hub-utm-info'];
        for (var i = 0; i < ids.length; i++) {
          var el = document.getElementById(ids[i]);
          if (el) el.textContent = 'Error al cargar datos';
        }
      });
  }

  /* Linea explicativa bajo cada conversor: valor EXACTO usado en el calculo
     + fecha del dato (SIM-03: el usuario entiende por que da ese numero).
     La UTM es mensual: se muestra el mes, no el dia 01. */
  function updateInfo(id, unidad, indicator, dec, esMensual) {
    var el = document.getElementById(id);
    if (!el || !indicator || indicator.valor == null) return;
    var cuando = '';
    if (indicator.fecha) {
      var f = Fmt.parseFecha(indicator.fecha);
      cuando = esMensual
        ? ' · valor de ' + f.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' })
        : ' · valor del ' + f.toLocaleDateString('es-CL');
    }
    el.textContent = '1 ' + unidad + ' = $' + Fmt.clp(indicator.valor, dec) + cuando;
  }

  /* Bidireccional: unidad -> CLP y CLP -> unidad (mismo patron que la home).
     'input' (no 'keyup') para que responda a pegar/autocompletar. */
  function bindMiniCalc(unitId, clpId, rateKey) {
    var unitEl = document.getElementById(unitId);
    var clpEl = document.getElementById(clpId);
    if (!unitEl || !clpEl) return;

    unitEl.addEventListener('input', function () {
      var val = Fmt.parseInput(unitEl.value);
      if (!isNaN(val) && val >= 0 && rates[rateKey]) {
        clpEl.value = Fmt.clp(val * rates[rateKey], 0);
      } else {
        clpEl.value = '';
      }
    });

    clpEl.addEventListener('input', function () {
      var val = Fmt.parseInput(clpEl.value);
      if (!isNaN(val) && val >= 0 && rates[rateKey]) {
        unitEl.value = Fmt.clp(val / rates[rateKey], 2);
      } else {
        unitEl.value = '';
      }
    });
  }

  var RETENCION_2026 = 0.1525; // Ley 21.133 Art. 74 N°2 — verificar en sii.cl cada diciembre

  function initHonorarios() {
    var brutoEl   = document.getElementById('hon-bruto');
    var liquidoEl = document.getElementById('hon-liquido');
    var detalleEl = document.getElementById('hon-detalle');
    if (!brutoEl || !liquidoEl) return;

    function desdebruto() {
      var bruto = Fmt.parseInput(brutoEl.value);
      if (isNaN(bruto) || bruto <= 0) {
        liquidoEl.value = '';
        if (detalleEl) detalleEl.innerHTML = '';
        return;
      }
      var retencion = Math.round(bruto * RETENCION_2026);
      var liquido = bruto - retencion;
      liquidoEl.value = Fmt.clp(liquido, 0);
      mostrarDetalle(bruto, retencion, liquido);
    }

    function desdeliquido() {
      var liquido = Fmt.parseInput(liquidoEl.value);
      if (isNaN(liquido) || liquido <= 0) {
        brutoEl.value = '';
        if (detalleEl) detalleEl.innerHTML = '';
        return;
      }
      var bruto = Math.round(liquido / (1 - RETENCION_2026));
      var retencion = bruto - liquido;
      brutoEl.value = Fmt.clp(bruto, 0);
      mostrarDetalle(bruto, retencion, liquido);
    }

    function mostrarDetalle(bruto, retencion, liquido) {
      if (!detalleEl) return;
      detalleEl.innerHTML =
        '<div style="display:grid;gap:var(--space-1);padding:var(--space-3);background:var(--color-surface-alt);border-radius:var(--radius)">' +
          '<div>Monto bruto (boleta): <strong>' + Fmt.peso(bruto) + '</strong></div>' +
          '<div style="color:var(--color-down)">Retención 15,25%: <strong>&minus;' + Fmt.peso(retencion) + '</strong></div>' +
          '<div style="color:var(--color-primary)">Líquido a recibir: <strong>' + Fmt.peso(liquido) + '</strong></div>' +
        '</div>';
    }

    brutoEl.addEventListener('input', function () { desdebruto(); });
    liquidoEl.addEventListener('input', function () { desdeliquido(); });
  }

  return { init: init };
})();

