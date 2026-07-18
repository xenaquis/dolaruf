/* historical-page.js — Páginas de históricos anuales (UF/UTM/Dólar)
   Uso: HistoricalPage.init({ indicador: 'uf', anio: 2025 }) */

var HistoricalPage = (function () {

  function init(opts) {
    var indicador = opts.indicador; // 'uf', 'utm', 'dolar'
    var anio      = opts.anio;
    var esUTM     = indicador === 'utm';
    var decimales = (indicador === 'uf') ? 2 : 0;

    /* E1 (v1.5): via proxy propio /api/historico — el CSP (connect-src 'self')
       bloqueaba el fetch directo a mindicador.cl y estas paginas morian. */
    var url = '/api/historico?ind=' + encodeURIComponent(indicador) + '&year=' + encodeURIComponent(anio);

    fetch(url)
      .then(function (r) {
        if (!r.ok) throw new Error('historico ' + r.status);
        return r.json();
      })
      .then(function (d) {
        if (!d.serie || !d.serie.length) {
          showError('No hay datos disponibles para ' + indicador.toUpperCase() + ' ' + anio + '.');
          return;
        }
        // Serie viene DESC → invertir para cronológico
        var serie = d.serie.slice().reverse();
        renderStats(serie, decimales);
        renderTable(serie, esUTM, decimales);
      })
      .catch(function () {
        showError('No pudimos obtener la serie ' + indicador.toUpperCase() + ' ' + anio +
          ' desde la fuente (mindicador.cl) en este momento. El problema es de la fuente de datos, no de tu conexión — vuelve a intentarlo más tarde.');
      });
  }

  function renderStats(serie, decimales) {
    if (!serie.length) return;
    var stats = Insights.computeTableStats(serie, serie.length);
    if (!stats) return;
    var fmtFn  = decimales === 2 ? Fmt.uf : Fmt.peso;
    var prefix = decimales === 2 ? '$' : '';

    var avgEl = document.getElementById('hist-avg');
    var minEl = document.getElementById('hist-min');
    var maxEl = document.getElementById('hist-max');

    if (avgEl) avgEl.textContent = prefix + fmtFn(stats.avg);
    if (minEl) minEl.textContent = prefix + fmtFn(stats.min) + ' (' + stats.minFecha + ')';
    if (maxEl) maxEl.textContent = prefix + fmtFn(stats.max) + ' (' + stats.maxFecha + ')';
  }

  function renderTable(serie, esUTM, decimales) {
    var tbody = document.getElementById('hist-tbody');
    if (!tbody) return;
    var fmtFn  = decimales === 2 ? Fmt.uf : Fmt.peso;
    var prefix = decimales === 2 ? '$' : '';

    var rows = '';
    for (var i = 0; i < serie.length; i++) {
      var item = serie[i];
      var d = Fmt.parseFecha(item.fecha);
      var fechaStr = esUTM
        ? d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' })
        : d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
      fechaStr = fechaStr.charAt(0).toUpperCase() + fechaStr.slice(1);

      var varHtml = '';
      if (i > 0) {
        var prev = serie[i - 1].valor;
        var diff = item.valor - prev;
        var pct  = prev ? (diff / prev) * 100 : 0;
        var arrow = diff > 0 ? '\u25B2' : (diff < 0 ? '\u25BC' : '\u25C6');
        var color = diff > 0 ? 'var(--color-up)' : (diff < 0 ? 'var(--color-down)' : 'inherit');
        varHtml = '<span style="color:' + color + '">' + arrow + ' ' + Fmt.pct(pct) + '</span>';
      }

      rows += '<tr><td>' + fechaStr + '</td><td>' + prefix + fmtFn(item.valor) + '</td><td>' + varHtml + '</td></tr>';
    }
    tbody.innerHTML = rows;

    var loadingEl = document.getElementById('hist-loading');
    if (loadingEl) loadingEl.style.display = 'none';
  }

  function showError(msg) {
    var el = document.getElementById('hist-tbody');
    if (el) el.innerHTML = '<tr><td colspan="3" style="color:var(--color-down)">' + msg + '</td></tr>';
    var loadingEl = document.getElementById('hist-loading');
    if (loadingEl) loadingEl.style.display = 'none';
  }

  return { init: init };
})();
