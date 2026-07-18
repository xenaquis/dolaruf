/* hipotecas-page.js — Simulador hipotecario completo (dolaruf.cl/hipotecas.html)
   Sistema frances: cuota fija en UF, tabla amortizacion, calc sueldo necesario */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  HipotecaPage.init();
});

var HipotecaPage = (function () {
  var ufValue = null;
  var tasaAnual = 4.12;  // default — se sobreescribe con /api/config
  var tasaFecha = '2026';
  var plazoAnos = 20;

  function init() {
    bindPlazoButtons();
    bindInputs();

    Promise.all([
      API.get('/api/data?key=uf'),
      API.get('/api/config', 60 * 60 * 1000).catch(function () { return {}; })
    ])
    .then(function (results) {
      var d = results[0];
      var cfg = results[1] || {};

      if (d.uf) ufValue = d.uf.valor;
      if (typeof cfg.hipo_tasa_anual === 'number') tasaAnual = cfg.hipo_tasa_anual;
      if (cfg.hipo_tasa_fecha) tasaFecha = String(cfg.hipo_tasa_fecha);

      // Pre-fill tasa input with config value
      var tasaInput = document.getElementById('hipo-tasa');
      if (tasaInput && !tasaInput.value) {
        tasaInput.value = Fmt.clp(tasaAnual, 2);
      }

      updateInfo();
      recalculate();
      initComprarArrendar();
    })
    .catch(function () {
      var info = document.getElementById('hipo-info-full');
      if (info) info.textContent = 'Error al cargar datos';
    });
  }

  function updateInfo() {
    var info = document.getElementById('hipo-info-full');
    if (!info) return;
    var parts = [];
    parts.push('Tasa referencial BCCh (' + tasaFecha + '): ' + Fmt.clp(tasaAnual, 2) + '%');
    if (ufValue) parts.push('UF: $' + Fmt.uf(ufValue));
    info.textContent = parts.join(' | ');
  }

  function bindPlazoButtons() {
    var btns = document.querySelectorAll('.hipoteca-plazo-btn');
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          for (var j = 0; j < btns.length; j++) btns[j].classList.remove('active');
          btn.classList.add('active');
          plazoAnos = parseInt(btn.getAttribute('data-anos'), 10);
          recalculate();
        });
      })(btns[i]);
    }
  }

  function bindInputs() {
    var ids = ['hipo-monto-full', 'hipo-pie', 'hipo-tasa'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) el.addEventListener('input', recalculate);
    }
  }

  function recalculate() {
    var montoInput = document.getElementById('hipo-monto-full');
    var pieInput = document.getElementById('hipo-pie');
    var tasaInput = document.getElementById('hipo-tasa');

    var precio = Fmt.parseInput(montoInput ? montoInput.value : '');
    var piePct = Fmt.parseInput(pieInput ? pieInput.value : '') / 100;
    var tasa = Fmt.parseInput(tasaInput ? tasaInput.value : '');

    var financiarEl = document.getElementById('hipo-financiar');
    var cuotaUfEl = document.getElementById('hipo-cuota-uf-full');
    var cuotaClpEl = document.getElementById('hipo-cuota-clp-full');

    if (isNaN(precio) || precio <= 0 || isNaN(piePct) || piePct < 0 || piePct >= 1 || isNaN(tasa) || tasa < 0) {
      if (financiarEl) financiarEl.textContent = '--';
      if (cuotaUfEl) cuotaUfEl.textContent = '--';
      if (cuotaClpEl) cuotaClpEl.textContent = '--';
      resetAmortizacion();
      resetSueldo();
      return;
    }

    var montoUF = precio * (1 - piePct);
    /* Convencion declarada en la pagina: tasa mensual = tasa anual / 12 (nominal).
       Con tasa 0% la formula francesa divide por cero: cuota lineal monto/n. */
    var r = tasa / 12 / 100;
    var n = plazoAnos * 12;
    var cuotaUF = r === 0 ? montoUF / n : montoUF * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);

    if (financiarEl) financiarEl.textContent = Fmt.uf(montoUF) + ' UF';
    if (cuotaUfEl) cuotaUfEl.textContent = Fmt.uf(cuotaUF) + ' UF';
    if (cuotaClpEl && ufValue) {
      cuotaClpEl.textContent = Fmt.peso(cuotaUF * ufValue);
    } else if (cuotaClpEl) {
      cuotaClpEl.textContent = '--';
    }

    renderAmortizacion(montoUF, r, cuotaUF);
    renderSueldo(cuotaUF);
  }

  function renderAmortizacion(montoUF, r, cuotaUF) {
    var tbody = document.getElementById('hipo-amort-tbody');
    if (!tbody) return;

    var saldo = montoUF;
    var rows = '';
    for (var mes = 1; mes <= 12; mes++) {
      var interes = saldo * r;
      var capital = cuotaUF - interes;
      saldo = saldo - capital;
      if (saldo < 0) saldo = 0;

      rows += '<tr>';
      rows += '<td>' + mes + '</td>';
      rows += '<td>' + Fmt.uf(cuotaUF) + '</td>';
      rows += '<td>' + Fmt.uf(capital) + '</td>';
      rows += '<td>' + Fmt.uf(interes) + '</td>';
      rows += '<td>' + Fmt.uf(saldo) + '</td>';
      rows += '</tr>';
    }
    tbody.innerHTML = rows;
  }

  function resetAmortizacion() {
    var tbody = document.getElementById('hipo-amort-tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="5">Ingresa los datos del crédito para ver la tabla.</td></tr>';
  }

  function renderSueldo(cuotaUF) {
    var brutoEl = document.getElementById('hipo-sueldo-bruto');
    var detalleEl = document.getElementById('hipo-sueldo-detalle');
    var liquidoEl = document.getElementById('hipo-sueldo-liquido');

    if (!brutoEl || !ufValue) {
      if (brutoEl) brutoEl.textContent = '--';
      if (liquidoEl) liquidoEl.textContent = '--';
      return;
    }

    var cuotaCLP = cuotaUF * ufValue;
    // Regla 25%: cuota <= 25% sueldo bruto
    var sueldoBruto = cuotaCLP / 0.25;
    // Descuentos legales estimados: AFP 10% + Salud 7% + Cesantia 0.6% = 17.6%
    var sueldoLiquido = sueldoBruto * (1 - 0.176);

    brutoEl.textContent = Fmt.peso(sueldoBruto);
    if (detalleEl) {
      detalleEl.textContent = 'Cuota ' + Fmt.peso(cuotaCLP) + ' = 25% del bruto';
    }
    if (liquidoEl) liquidoEl.textContent = Fmt.peso(sueldoLiquido);
  }

  /* =========================================================
     Comprar o Arrendar — break-even
     Usa tasa y plazo del simulador principal
     ========================================================= */
  function initComprarArrendar() {
    var precioInput = document.getElementById('ca-precio');
    var arriendoInput = document.getElementById('ca-arriendo');
    if (!precioInput || !arriendoInput) return;

    precioInput.addEventListener('input', calcCA);
    arriendoInput.addEventListener('input', calcCA);
  }

  function calcCA() {
    var precioInput = document.getElementById('ca-precio');
    var arriendoInput = document.getElementById('ca-arriendo');
    var cuotaEl = document.getElementById('ca-cuota');
    var cuotaDetEl = document.getElementById('ca-cuota-det');
    var arrValEl = document.getElementById('ca-arriendo-val');
    var arrDetEl = document.getElementById('ca-arriendo-det');
    var veredEl = document.getElementById('ca-veredicto');
    var veredDetEl = document.getElementById('ca-veredicto-det');
    var infoEl = document.getElementById('ca-info');

    var precio = Fmt.parseInput(precioInput ? precioInput.value : '');
    var arriendo = Fmt.parseInput(arriendoInput ? arriendoInput.value : '');

    if (isNaN(precio) || precio <= 0 || isNaN(arriendo) || arriendo <= 0) {
      if (cuotaEl) cuotaEl.textContent = '--';
      if (arrValEl) arrValEl.textContent = '--';
      if (veredEl) { veredEl.textContent = '--'; veredEl.style.color = ''; }
      if (cuotaDetEl) cuotaDetEl.textContent = '';
      if (arrDetEl) arrDetEl.textContent = '';
      if (veredDetEl) veredDetEl.textContent = '';
      return;
    }

    /* Leer tasa del input principal del simulador */
    var tasaInput = document.getElementById('hipo-tasa');
    var tasa = tasaInput ? Fmt.parseInput(tasaInput.value) : tasaAnual;
    if (isNaN(tasa) || tasa <= 0) tasa = tasaAnual;

    var piePct = 0.20; /* 20% pie standard */
    var montoUF = precio * (1 - piePct);
    var r = tasa / 12 / 100;
    var n = plazoAnos * 12;
    var cuotaUF = montoUF * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);

    if (cuotaEl) cuotaEl.textContent = Fmt.uf(cuotaUF) + ' UF';
    /* 2 decimales: consistencia con la tasa declarada arriba (4,12%, no "4,1%") */
    if (cuotaDetEl) cuotaDetEl.textContent = 'Con 20% pie, tasa ' + Fmt.clp(tasa, 2) + '%, ' + plazoAnos + ' años';
    if (arrValEl) arrValEl.textContent = Fmt.uf(arriendo) + ' UF';

    var diff = cuotaUF - arriendo;
    var ratio = (arriendo * 12 / precio * 100);

    if (arrDetEl) {
      arrDetEl.textContent = 'El arriendo anual equivale al ' + Fmt.clp(ratio, 1) + '% del precio';
    }

    if (veredEl && veredDetEl) {
      if (diff > 0) {
        var diffPeso = ufValue ? Fmt.peso(diff * ufValue) : '';
        veredEl.textContent = 'Arrendar es más barato';
        veredEl.style.color = 'var(--color-up)';
        veredDetEl.textContent = 'Diferencia: ' + Fmt.uf(diff) + ' UF/mes' + (diffPeso ? ' (' + diffPeso + ')' : '');
      } else {
        veredEl.textContent = 'Comprar puede convenir';
        veredEl.style.color = 'var(--color-primary)';
        veredDetEl.textContent = 'Cuota similar o menor al arriendo + generas patrimonio';
      }
    }

    if (infoEl) {
      infoEl.textContent = 'Cálculo con tasa ' + Fmt.clp(tasa, 2) + '%, plazo ' + plazoAnos + ' años, pie 20%.';
    }
  }

  function resetSueldo() {
    var ids = ['hipo-sueldo-bruto', 'hipo-sueldo-liquido'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) el.textContent = '--';
    }
    var det = document.getElementById('hipo-sueldo-detalle');
    if (det) det.textContent = '';
  }

  return { init: init };
})();

