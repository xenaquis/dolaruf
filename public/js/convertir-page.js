/* convertir-page.js — Conversor cross UF/USD/EUR/UTM/CLP (dolaruf.cl/convertir)
   Objetivo SEO: cluster conversión (usd a uf, dolar a uf, uf a dolar, euro a uf).
   Datos: /api/data (latest). Cero mantenimiento — todo auto-poblado. */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  ConvertirPage.init();
});

var ConvertirPage = (function () {
  var rates = null; // valores en CLP por unidad
  var LABEL = { uf: 'UF', usd: 'USD', eur: 'EUR', utm: 'UTM', clp: 'CLP' };

  function init() {
    API.get('/api/data')
      .then(function (d) {
        rates = {
          uf: d.uf && d.uf.valor ? d.uf.valor : null,
          usd: d.dolar && d.dolar.valor ? d.dolar.valor : null,
          eur: d.euro && d.euro.valor ? d.euro.valor : null,
          utm: d.utm && d.utm.valor ? d.utm.valor : null,
          clp: 1
        };
        bind();
        update();
        renderTabla();
        renderFechas(d);
      })
      .catch(function () {
        var detail = document.getElementById('conv-detail');
        if (detail) detail.textContent = 'No se pudieron cargar los valores. Intenta recargar la página.';
      });
  }

  /* "16-07-2026" para indicadores diarios; "julio de 2026" para la UTM (mensual) */
  function fechaCorta(ind) {
    if (!ind || !ind.fecha) return '';
    var f = Fmt.parseFecha(ind.fecha);
    return isNaN(f) ? '' : f.toLocaleDateString('es-CL');
  }
  function fechaMes(ind) {
    if (!ind || !ind.fecha) return '';
    var f = Fmt.parseFecha(ind.fecha);
    return isNaN(f) ? '' : f.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
  }

  /* SIM-03: valores EXACTOS usados en el calculo + fecha de cada uno,
     visibles bajo el conversor y bajo la tabla de equivalencias. */
  function renderFechas(d) {
    var partes = [];
    if (rates.uf != null)  partes.push('1 UF = $' + Fmt.clp(rates.uf, 2) + ' (' + fechaCorta(d.uf) + ')');
    if (rates.usd != null) partes.push('1 dólar = $' + Fmt.clp(rates.usd, 2) + ' (' + fechaCorta(d.dolar) + ')');
    if (rates.eur != null) partes.push('1 euro = $' + Fmt.clp(rates.eur, 2) + ' (' + fechaCorta(d.euro) + ')');
    if (rates.utm != null) partes.push('1 UTM = $' + Fmt.clp(rates.utm, 0) + ' (' + fechaMes(d.utm) + ')');

    var detail = document.getElementById('conv-detail');
    if (detail && partes.length) {
      detail.textContent = 'Valores usados: ' + partes.join(' · ') + '. Fuente: Banco Central de Chile.';
    }
    var fuente = document.getElementById('conv-tabla-fuente');
    if (fuente && partes.length) {
      fuente.textContent = 'Calculado con los valores oficiales del Banco Central de Chile (vía mindicador.cl): ' +
        'UF del ' + fechaCorta(d.uf) + ' · dólar del ' + fechaCorta(d.dolar) +
        ' · euro del ' + fechaCorta(d.euro) + ' · UTM de ' + fechaMes(d.utm) + '.';
    }
  }

  function bind() {
    var amount = document.getElementById('conv-amount');
    var from = document.getElementById('conv-from');
    var to = document.getElementById('conv-to');
    if (amount) amount.addEventListener('input', update);
    if (from) from.addEventListener('change', update);
    if (to) to.addEventListener('change', update);
  }

  // Decimales según magnitud para que las conversiones chicas (1 USD = 0,0226 UF)
  // y las cruzadas (1 UTM = 1,7542 UF; 1 EUR = 1,1422 USD) no pierdan precisión.
  // Se recortan ceros finales: "1,0000 UF" -> "1 UF", "44,1700" -> "44,17".
  function fmtUnit(value, code) {
    if (value == null || isNaN(value)) return '--';
    if (code === 'clp') return Fmt.peso(value);
    var dec = value >= 1000 ? 0 : (value >= 10 ? 2 : 4);
    var out = Fmt.clp(value, dec);
    if (dec > 0) out = out.replace(/(,\d*?)0+$/, '$1').replace(/,$/, '');
    return out + ' ' + LABEL[code];
  }

  function convert(amount, from, to) {
    if (rates[from] == null || rates[to] == null) return null;
    return amount * rates[from] / rates[to];
  }

  function update() {
    var amountEl = document.getElementById('conv-amount');
    var from = document.getElementById('conv-from').value;
    var to = document.getElementById('conv-to').value;
    var resultEl = document.getElementById('conv-result');
    if (!rates || !resultEl) return;

    var amount = Fmt.parseInput(amountEl.value);
    if (isNaN(amount) || amount < 0) { resultEl.textContent = '—'; return; }

    var res = convert(amount, from, to);
    if (res == null) { resultEl.textContent = 'Valor no disponible'; return; }

    resultEl.textContent = fmtUnit(amount, from) + ' = ' + fmtUnit(res, to);
  }

  function renderTabla() {
    var tbody = document.getElementById('conv-tabla');
    if (!tbody || !rates) return;
    // Pares más buscados (cluster conversión de Search Console)
    var pares = [
      [1, 'uf', 'usd'], [1, 'uf', 'eur'], [1, 'uf', 'clp'],
      [1, 'usd', 'uf'], [1, 'usd', 'clp'],
      [1, 'eur', 'uf'], [1, 'eur', 'clp'],
      [1, 'utm', 'clp'], [1000, 'usd', 'clp']
    ];
    var rows = '';
    for (var i = 0; i < pares.length; i++) {
      var amt = pares[i][0], from = pares[i][1], to = pares[i][2];
      var res = convert(amt, from, to);
      if (res == null) continue;
      rows += '<tr><td>' + fmtUnit(amt, from) + ' a ' + LABEL[to] + '</td><td>' + fmtUnit(res, to) + '</td></tr>';
    }
    tbody.innerHTML = rows || '<tr><td colspan="2">Valores no disponibles.</td></tr>';
  }

  return { init: init };
})();
