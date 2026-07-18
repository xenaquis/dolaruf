/* arriendo-page.js — Calculadora de Reajuste de Arriendo (dolaruf.cl/arriendo.html)
   Modo 1: Arriendo en pesos -> reajuste por IPC acumulado
   Modo 2: Arriendo en UF -> equivalencia en pesos de hoy */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  ArriendoPage.init();
});

var ArriendoPage = (function () {
  var ufValor = null;

  function init() {
    Promise.all([
      API.get('/api/data?key=ipc'),
      API.get('/api/data?key=uf').catch(function () { return null; })
    ]).then(function (results) {
      var dIPC = results[0];
      var dUF  = results[1];

      if (dUF && dUF.uf) {
        ufValor = dUF.uf.valor;
        initArriendoUF(dUF.uf.valor, dUF.uf.fecha);
      }
      if (dIPC && dIPC.ipc && dIPC.ipc.serie) {
        initReajusteIPC(dIPC.ipc.serie);
      }
    }).catch(function () {
      var el = document.getElementById('arriendo-error');
      if (el) {
        el.textContent = 'Error al cargar datos. Intenta recargar la pagina.';
        el.style.display = '';
      }
    });
  }

  /* Lee los meses IPC de la tabla estatica "IPC 2026" (data-mes/data-ipc,
     fuente INE verificada 16-jul-2026) y devuelve los que sean POSTERIORES
     al mes mas reciente de la serie de la API, ordenados del mas nuevo al
     mas viejo (mismo orden que la serie). Fuente unica: la tabla del HTML,
     que se actualiza a mano cada mes. */
  function readStaticIPCRows(serie) {
    var rows = document.querySelectorAll('#ipc-2026-tbody tr[data-mes]');
    if (!rows.length) return [];
    var lastAPI = serie.length ? String(serie[0].fecha).slice(0, 7) : '';
    var extra = [];
    for (var i = 0; i < rows.length; i++) {
      var mes = rows[i].getAttribute('data-mes');
      var val = parseFloat(rows[i].getAttribute('data-ipc'));
      if (!mes || isNaN(val)) continue;
      if (mes > lastAPI) extra.push({ fecha: mes + '-01', valor: val });
    }
    extra.sort(function (a, b) { return a.fecha < b.fecha ? 1 : -1; });
    return extra;
  }

  /* -- Modo 1: IPC acumulado ----------------------------------------------- */
  function initReajusteIPC(serie) {
    var selectEl = document.getElementById('arriendo-desde-mes');
    var montoEl  = document.getElementById('arriendo-monto');
    var resultEl = document.getElementById('arriendo-ipc-result');
    if (!selectEl || !montoEl || !resultEl) return;

    /* La serie de la API (mindicador/INE) viene detenida en dic-2025:
       se extiende con los meses 2026 de la tabla INE de esta misma pagina
       (una sola fuente de verdad, ver readStaticIPCRows). */
    var extra2026 = readStaticIPCRows(serie);
    if (extra2026.length) serie = extra2026.concat(serie);

    var options = Insights.buildIPCMonthOptions(serie);
    if (!options.length) return;

    var hastaLabel = options[0].label.toLowerCase();
    var avisoEl = document.getElementById('arriendo-ipc-hasta');
    if (avisoEl) {
      if (extra2026.length) {
        avisoEl.textContent = 'El cálculo compone la serie oficial de nuestra fuente (hasta diciembre de 2025) con los meses de 2026 de la tabla INE de esta página: cubre hasta ' + hastaLabel +
          '. Al componer variaciones mensuales redondeadas, el acumulado puede diferir en centésimas del oficial INE calculado sobre el índice.';
      } else {
        /* Honestidad del degradado si la tabla estatica desaparece */
        avisoEl.textContent = 'La serie de nuestra fuente llega hasta ' + hastaLabel +
          ': el reajuste calculado NO incluye meses posteriores. Si tu reajuste cubre meses de 2026, usa la tabla "IPC 2026" más abajo.';
      }
    }

    // Poblar select (incluye el mes mas reciente: acumulado 0%)
    var optHtml = '<option value="">Selecciona el mes del último reajuste...</option>';
    for (var i = 0; i < options.length; i++) {
      optHtml += '<option value="' + options[i].index + '">' + options[i].label + '</option>';
    }
    selectEl.innerHTML = optHtml;

    function calcular() {
      var fromIdx = parseInt(selectEl.value);
      var monto   = Fmt.parseInput(montoEl.value);

      if (isNaN(fromIdx) || fromIdx < 0) {
        resultEl.innerHTML = '';
        return;
      }

      var acum = Insights.computeIPCAccumulated(serie, fromIdx, 0);
      var acumR = Math.round(acum * 100) / 100;
      var acumColor = acumR > 0 ? 'var(--color-down)' : (acumR < 0 ? 'var(--color-up)' : 'inherit');
      var linea1 = '<p style="margin:0 0 var(--space-2);font-size:var(--text-sm);color:var(--color-text-secondary)">IPC acumulado entre ' + options[fromIdx].label.toLowerCase() + ' y ' + hastaLabel + ' (último dato disponible): <strong style="color:' + acumColor + '">' + Fmt.pct(acum) + '</strong></p>';

      if (isNaN(monto) || monto <= 0) {
        resultEl.innerHTML =
          '<div style="padding:var(--space-3) var(--space-4);background:var(--color-surface-alt);border-radius:var(--radius)">' + linea1 + '</div>';
        return;
      }

      var nuevoArriendo = Math.round(monto * (1 + acum / 100));
      var diferencia    = nuevoArriendo - monto;
      var lineaDif;
      if (diferencia > 0) {
        lineaDif = '<p style="margin:0;font-size:var(--text-sm);color:var(--color-down)">Diferencia: <strong>+' + Fmt.peso(diferencia) + '</strong> al mes</p>';
      } else if (diferencia < 0) {
        lineaDif = '<p style="margin:0;font-size:var(--text-sm);color:var(--color-up)">El IPC acumulado del período es negativo (deflación): el arriendo reajustado sería <strong>' + Fmt.peso(-diferencia) + '</strong> más bajo.</p>';
      } else {
        lineaDif = '<p style="margin:0;font-size:var(--text-sm)">Sin variación de IPC registrada en el período: el arriendo se mantiene.</p>';
      }

      resultEl.innerHTML =
        '<div style="padding:var(--space-4);background:var(--color-surface-alt);border-radius:var(--radius)">' +
          linea1 +
          '<p style="margin:0 0 var(--space-1);font-size:var(--text-sm)">Arriendo actual:</p>' +
          '<p style="margin:0 0 var(--space-2);font-size:var(--text-xl);font-weight:700">' + Fmt.peso(monto) + '</p>' +
          '<p style="margin:0 0 var(--space-1);font-size:var(--text-sm)">Arriendo sugerido con reajuste IPC:</p>' +
          '<p style="margin:0 0 var(--space-2);font-size:var(--text-xl);font-weight:700;color:var(--color-primary)">' + Fmt.peso(nuevoArriendo) + '</p>' +
          lineaDif +
        '</div>';
    }

    selectEl.addEventListener('change', calcular);
    montoEl.addEventListener('input', calcular);
  }

  /* -- Modo 2: UF a pesos (+ gastos comunes opcionales y total anual) ------- */
  function initArriendoUF(valor, fecha) {
    var input    = document.getElementById('arriendo-uf-monto');
    var gcInput  = document.getElementById('arriendo-uf-gc');
    var resultEl = document.getElementById('arriendo-uf-result');
    var infoEl   = document.getElementById('arriendo-uf-info');

    var fechaStr = Fmt.parseFecha(fecha).toLocaleDateString('es-CL');
    if (infoEl) {
      infoEl.textContent = 'UF del día: $' + Fmt.uf(valor) + ' (' + fechaStr + ')';
    }
    if (!input || !resultEl) return;

    function calcular() {
      var uf = Fmt.parseInput(input.value);
      if (isNaN(uf) || uf <= 0) {
        resultEl.innerHTML = '';
        return;
      }
      var gc = gcInput ? Fmt.parseInput(gcInput.value) : NaN;
      if (isNaN(gc) || gc < 0) gc = 0;

      var pesos = uf * valor;
      /* Desglose reproducible: el total mensual y el anual (x12) se calculan
         sobre el arriendo redondeado a peso, igual que se muestra */
      var arriendoRed = Math.round(pesos);
      var totalMes = arriendoRed + Math.round(gc);
      var totalAnual = totalMes * 12;

      var html =
        '<div style="padding:var(--space-4);background:var(--color-surface-alt);border-radius:var(--radius)">' +
          '<p style="margin:0 0 var(--space-1);font-size:var(--text-sm);color:var(--color-text-secondary)">' +
            Fmt.clp(uf, 2) + ' UF × $' + Fmt.uf(valor) + ' (UF del ' + fechaStr + '):</p>' +
          '<p style="margin:0;font-size:var(--text-xl);font-weight:700;color:var(--color-primary)">' + Fmt.peso(pesos) + '</p>';
      if (gc > 0) {
        html +=
          '<p style="margin:var(--space-2) 0 var(--space-1);font-size:var(--text-sm);color:var(--color-text-secondary)">+ Gastos comunes: ' + Fmt.peso(gc) + '</p>' +
          '<p style="margin:0 0 var(--space-1);font-size:var(--text-sm)">Total mensual (arriendo + gastos comunes):</p>' +
          '<p style="margin:0;font-size:var(--text-xl);font-weight:700">' + Fmt.peso(totalMes) + '</p>';
      }
      html +=
        '<p style="margin:var(--space-2) 0 0;font-size:var(--text-sm);color:var(--color-text-secondary)">Total anual (×12, al valor UF de hoy): <strong>' + Fmt.peso(totalAnual) + '</strong></p>' +
        '</div>';
      resultEl.innerHTML = html;
    }

    input.addEventListener('input', calcular);
    if (gcInput) gcInput.addEventListener('input', calcular);
  }

  return { init: init };
})();
