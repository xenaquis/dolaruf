/* dolar-page.js — Pagina dedicada Dolar (dolaruf.cl/dolar.html)
   Tabla 30 dias, grafico 365 dias, insights, thermometer */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  DolarPage.init();
});

var DolarPage = (function () {
  var dolarValue = null;

  function init() {
    Promise.all([
      API.get('/api/data?key=dolar'),
      API.get('/api/data?key=dolar_mercado').catch(function () { return null; })
    ])
      .then(function (results) {
        var d = results[0];
        var mercado = results[1];
        /* Veracidad: la serie de prod puede traer un punto con fecha FUTURA
           (p.ej. "17-jul" servido el 16) que contaminaba el grafico, los
           promedios 30/90d y los insights. Solo se muestran dias <= hoy. */
        if (d.dolar) {
          d.dolar.serie = sinDiasFuturos(d.dolar.serie);
          d.dolar.serie365 = sinDiasFuturos(d.dolar.serie365);
        }
        if (d.dolar) renderHero(d.dolar);
        /* VER-03: banner si el dato supera 26h habil (72h viernes) o stale:true */
        if (d.dolar && typeof DataAge !== 'undefined') DataAge.check('dolar', d.dolar);
        if (d.dolar && d.dolar.serie) renderTable(d.dolar.serie);
        if (d.dolar && d.dolar.serie365) renderChart(d.dolar.serie365);
        if (d.dolar) initCalc(d.dolar.valor, d.dolar.fecha);
        if (d.dolar && d.dolar.serie365) renderTendencia(d.dolar.valor, d.dolar.serie365);
        if (d.dolar) renderComparador(d.dolar, mercado);
        // New features
        if (d.dolar && d.dolar.serie365) renderThermometer(d.dolar.valor, d.dolar.serie365);
        if (d.dolar && d.dolar.serie && d.dolar.serie365) renderInsights(d.dolar.serie, d.dolar.serie365);
        if (d.dolar && d.dolar.serie) renderTableStats(d.dolar.serie);
        // Item 1: Búsqueda por fecha
        if (d.dolar) initDolarDateLookup(d.dolar.serie365, d.dolar.valor);
        // v1.4: enlaces internos a páginas mensuales /dolar/[mes] (distribuye autoridad)
        if (d.dolar && d.dolar.serie365) renderMesLinks(d.dolar.serie365);
      })
      .catch(function () {
        var el = document.getElementById('dolar-valor-hoy');
        if (el) el.textContent = 'Error al cargar';
      });
  }

  function sinDiasFuturos(serie) {
    if (!serie || !serie.length) return serie;
    var hoy = Fmt.fechaISO(new Date());
    return serie.filter(function (p) { return String(p.fecha).slice(0, 10) <= hoy; });
  }

  function renderHero(dolar) {
    var valEl = document.getElementById('dolar-valor-hoy');
    var fechaEl = document.getElementById('dolar-fecha-hoy');
    var varEl = document.getElementById('dolar-variacion');

    if (valEl) valEl.textContent = Fmt.peso(dolar.valor);
    if (fechaEl) {
      var d = Fmt.parseFecha(dolar.fecha);
      fechaEl.textContent = d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }
    if (varEl && dolar.variacion != null) {
      /* C1: direccion segun el valor MOSTRADO (redondeado a 2 decimales) */
      var vR = Math.round(dolar.variacion * 100) / 100;
      var isUp = vR > 0;
      var isDown = vR < 0;
      var arrow = isUp ? '\u25B2' : (isDown ? '\u25BC' : '\u25C6');
      var cls = isUp ? 'badge badge--danger' : (isDown ? 'badge badge--success' : 'badge badge--info');
      varEl.className = 'card__variation ' + cls;
      varEl.textContent = arrow + ' ' + Fmt.pct(vR) + ' vs ayer';
    }
    // CONTENT-03: populate temporal prose paragraph
    var proseValEl = document.getElementById('dolar-prose-valor');
    var proseFechaEl = document.getElementById('dolar-prose-fecha');
    /* E4: el HTML ya antepone '$' al span — Fmt.peso agregaba otro ("$$925") */
    if (proseValEl) proseValEl.textContent = Fmt.clp(Math.round(dolar.valor), 0);
    if (proseFechaEl) {
      var dp = Fmt.parseFecha(dolar.fecha);
      proseFechaEl.textContent = dp.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
      proseFechaEl.setAttribute('datetime', dolar.fecha.slice(0, 10));
    }
    // Item 3: Título dinámico
    var h1 = document.querySelector('h1');
    if (h1 && dolar.fecha && dolar.valor) {
      var d3 = Fmt.parseFecha(dolar.fecha);
      var mesAnio = d3.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      mesAnio = mesAnio.charAt(0).toUpperCase() + mesAnio.slice(1);
      h1.textContent = 'Dólar Observado Chile, ' + mesAnio + ' — ' + Fmt.peso(dolar.valor);
      document.title = 'Dólar Observado Chile ' + mesAnio + ' — ' + Fmt.peso(dolar.valor) + ' | dolaruf.cl';
    }
  }

  function renderTable(serie) {
    var tbody = document.getElementById('dolar-tbody-30');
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
    ChartLoader.createLine('dolar-chart-365', labels, values, { color: '#0284c7' });
  }

  function initCalc(valor, fecha) {
    dolarValue = valor;
    var calcUsd = document.getElementById('dolar-calc-usd');
    var calcClp = document.getElementById('dolar-calc-clp');
    var calcInfo = document.getElementById('dolar-calc-info');

    if (calcInfo) {
      calcInfo.textContent = 'Dólar observado: ' + Fmt.peso(dolarValue) + ' (' + Fmt.parseFecha(fecha).toLocaleDateString('es-CL') + ')';
    }

    if (calcUsd) {
      calcUsd.addEventListener('input', function () {
        var val = Fmt.parseInput(calcUsd.value);
        if (!isNaN(val) && val >= 0) {
          calcClp.value = Fmt.clp(val * dolarValue, 0);
        } else { calcClp.value = ''; }
      });
    }
    if (calcClp) {
      calcClp.addEventListener('input', function () {
        var val = Fmt.parseInput(calcClp.value);
        if (!isNaN(val) && val >= 0) {
          calcUsd.value = Fmt.clp(val / dolarValue, 2);
        } else { calcUsd.value = ''; }
      });
    }
  }

  function renderTendencia(valorHoy, serie365) {
    if (!serie365 || serie365.length < 30) return;

    var sum30 = 0, count30 = Math.min(serie365.length, 30);
    var sum90 = 0, count90 = Math.min(serie365.length, 90);

    for (var i = 0; i < count90; i++) {
      sum90 += serie365[i].valor;
      if (i < count30) sum30 += serie365[i].valor;
    }

    var prom30 = sum30 / count30;
    var prom90 = sum90 / count90;

    var prom30El = document.getElementById('dolar-prom-30');
    var prom90El = document.getElementById('dolar-prom-90');
    var var30El = document.getElementById('dolar-prom-30-var');
    var var90El = document.getElementById('dolar-prom-90-var');
    var senalEl = document.getElementById('dolar-senal');
    var senalDetEl = document.getElementById('dolar-senal-det');

    if (prom30El) prom30El.textContent = Fmt.peso(prom30);
    if (prom90El) prom90El.textContent = Fmt.peso(prom90);

    function setVar(el, actual, prom, label) {
      if (!el) return;
      var diff = ((actual - prom) / prom) * 100;
      var isUp = diff > 0;
      var isDown = diff < 0;
      var arrow = isUp ? '\u25B2' : (isDown ? '\u25BC' : '\u25C6');
      var cls = isUp ? 'badge badge--danger' : (isDown ? 'badge badge--success' : 'badge badge--info');
      el.className = 'card__variation ' + cls;
      el.textContent = arrow + ' ' + Fmt.pct(diff) + ' ' + label;
    }

    setVar(var30El, valorHoy, prom30, 'vs prom 30d');
    setVar(var90El, valorHoy, prom90, 'vs prom 90d');

    if (senalEl && senalDetEl) {
      var diffProms = ((prom30 - prom90) / prom90) * 100;
      if (prom30 > prom90 * 1.01) {
        senalEl.textContent = 'Tendencia alcista';
        senalEl.style.color = 'var(--color-down)';
        senalDetEl.textContent = 'Prom. 30d ' + Fmt.pct(diffProms) + ' sobre 90d. El dólar viene subiendo.';
      } else if (prom30 < prom90 * 0.99) {
        senalEl.textContent = 'Tendencia bajista';
        senalEl.style.color = 'var(--color-up)';
        senalDetEl.textContent = 'Prom. 30d ' + Fmt.pct(diffProms) + ' bajo 90d. El dólar viene bajando.';
      } else {
        senalEl.textContent = 'Estable';
        senalEl.style.color = 'var(--color-text-secondary)';
        senalDetEl.textContent = 'Promedios 30d y 90d similares. Sin tendencia clara.';
      }
    }
  }

  function renderComparador(dolar, mercado) {
    var obsEl = document.getElementById('dolar-comp-obs');
    var tbody = document.getElementById('dolar-comp-tbody');
    var fechaEl = document.getElementById('dolar-comp-fecha');
    var winnerEl = document.getElementById('dolar-comp-winner');
    var montoInput = document.getElementById('dolar-comp-monto');
    var thCosto = document.getElementById('dolar-comp-th-costo');
    var semaforoEl = document.getElementById('dolar-comp-semaforo');
    if (!obsEl || !tbody) return;

    var obs = dolar.valor;
    obsEl.textContent = Fmt.peso(obs);

    // Build channels from real data only
    var channels = [];
    var hasBuda = mercado && mercado.buda && mercado.buda.compra && mercado.buda.venta;
    if (hasBuda) {
      channels.push({ name: 'Buda.com (USDC)', note: 'Fintech — stablecoin 1:1 USD', venta: mercado.buda.venta });
    }
    var hasBudaUsdt = mercado && mercado.buda_usdt && mercado.buda_usdt.compra && mercado.buda_usdt.venta;
    if (hasBudaUsdt) {
      channels.push({ name: 'Buda.com (USDT)', note: 'Fintech — mercado más líquido', venta: mercado.buda_usdt.venta });
    }
    // Casas de cambio individuales (datos reales scrapeados)
    if (mercado && mercado.casas && mercado.casas.length > 0) {
      for (var ci = 0; ci < mercado.casas.length; ci++) {
        var casa = mercado.casas[ci];
        if (casa.compra && casa.venta) {
          channels.push({
            name: casa.nombre,
            note: 'Casa de cambio — efectivo, presencial',
            venta: casa.venta,
            url: casa.url
          });
        }
      }
    }
    // Fallback: si no hay casas individuales, usar dato genérico de dolarapi
    if ((!mercado || !mercado.casas || mercado.casas.length === 0) && mercado && mercado.compra && mercado.venta) {
      channels.push({ name: 'Casas de cambio', note: 'Efectivo, presencial', venta: mercado.venta });
    }

    // Sort by cheapest venta first
    channels.sort(function (a, b) { return a.venta - b.venta; });

    // Banco: rango estimado (no datos reales)
    var bancoMin = Math.round(obs * 1.03);
    var bancoMax = Math.round(obs * 1.05);
    var bancoMid = Math.round((bancoMin + bancoMax) / 2);

    var monto = 1000;
    var posClasses = ['tag--position tag--position-1', 'tag--position tag--position-2', 'tag--position tag--position-3'];

    function renderRows(m) {
      var rows = '';
      var cheapest = channels.length > 0 ? channels[0] : null;

      for (var i = 0; i < channels.length; i++) {
        var ch = channels[i];
        var spread = ((ch.venta - obs) / obs * 100);
        var cost = Math.round(ch.venta * m);
        var isFirst = i === 0;
        var posTag = i < 3 ? '<span class="' + posClasses[i] + '">#' + (i + 1) + '</span> ' : '';
        var spreadColor = spread < 0.5 ? 'var(--color-up)' : (spread < 2 ? 'inherit' : 'var(--color-down)');

        rows += '<tr' + (isFirst ? ' class="comparador-row--winner"' : '') + '>';
        var nameHtml = ch.url
          ? '<a href="' + ch.url + '" target="_blank" rel="noopener">' + ch.name + '</a>'
          : ch.name;
        rows += '<td>' + posTag + '<strong>' + nameHtml + '</strong>';
        if (isFirst) rows += ' <span class="tag--best">Más barato</span>';
        rows += '<span class="dolar-ref__note-inline">' + ch.note + '</span></td>';
        rows += '<td>' + Fmt.peso(ch.venta) + '</td>';
        rows += '<td style="color:' + spreadColor + '">' + Fmt.pct(spread) + '</td>';
        rows += '<td><strong>' + Fmt.peso(cost) + '</strong></td>';
        rows += '</tr>';
      }

      // Banco row (estimated range)
      var sBMin = ((bancoMin - obs) / obs * 100);
      var sBMax = ((bancoMax - obs) / obs * 100);
      rows += '<tr style="opacity:0.65">';
      rows += '<td>Bancos <span class="dolar-ref__note-inline">Estimado — no publican tasas oficiales</span></td>';
      rows += '<td>' + Fmt.peso(bancoMin) + ' – ' + Fmt.peso(bancoMax) + '</td>';
      rows += '<td>' + Fmt.pct(sBMin) + ' a ' + Fmt.pct(sBMax) + '</td>';
      rows += '<td>~' + Fmt.peso(Math.round(bancoMin * m)) + ' – ' + Fmt.peso(Math.round(bancoMax * m)) + '</td>';
      rows += '</tr>';

      // Observado reference
      rows += '<tr style="opacity:0.4;font-size:var(--text-xs)">';
      rows += '<td>Dólar observado BCCh <span class="dolar-ref__note-inline">Referencia — no se puede comprar a este precio</span></td>';
      rows += '<td>' + Fmt.peso(obs) + '</td>';
      rows += '<td>—</td>';
      rows += '<td>' + Fmt.peso(Math.round(obs * m)) + '</td>';
      rows += '</tr>';

      tbody.innerHTML = rows;

      // Winner banner
      if (winnerEl && cheapest) {
        var savings = Math.round(bancoMid * m) - Math.round(cheapest.venta * m);
        if (savings > 0) {
          winnerEl.innerHTML = '<div class="comparador-winner">'
            + '<strong>Hoy la opción más barata es ' + cheapest.name + '</strong>'
            + ' — te ahorras <strong>' + Fmt.peso(savings) + '</strong> vs el precio estimado de un banco por cada USD ' + Fmt.clp(m, 0)
            + '</div>';
          winnerEl.style.display = '';
        }
      }

      if (thCosto) thCosto.textContent = 'Por USD ' + Fmt.clp(m, 0);
    }

    renderRows(monto);

    // Live update on monto change
    if (montoInput) {
      montoInput.addEventListener('input', function () {
        var val = Fmt.parseInput(montoInput.value);
        if (!isNaN(val) && val > 0) {
          monto = val;
          renderRows(monto);
        }
      });
    }

    // Semaforo de spread
    if (semaforoEl && channels.length > 0) {
      var bestSpread = ((channels[0].venta - obs) / obs * 100);
      var nivel, texto;
      if (bestSpread < 0.5) {
        nivel = 'verde';
        texto = 'Spread bajo — buen momento para comprar dólares';
      } else if (bestSpread < 1.5) {
        nivel = 'amarillo';
        texto = 'Spread moderado — precio normal de mercado';
      } else {
        nivel = 'rojo';
        texto = 'Spread alto — considera esperar si no es urgente';
      }
      semaforoEl.innerHTML = '<div class="comparador-semaforo comparador-semaforo--' + nivel + '">'
        + '<span class="comparador-semaforo__dot"></span>'
        + '<span>' + texto + '</span>'
        + '</div>';
      semaforoEl.style.display = '';
    }

    // Notes with data sources
    if (fechaEl) {
      var parts = [];
      if (mercado && mercado.casas && mercado.casas.length > 0) {
        var casaNames = mercado.casas.map(function(c) { return c.nombre; }).join(', ');
        parts.push('Casas de cambio: ' + casaNames + ' (datos en vivo)');
      } else if (mercado && mercado.compra && mercado.venta && mercado.fecha) {
        var mf = new Date(mercado.fecha);
        /* hora sin "a. m." — el punto final duplicaba el separador (". .") */
        parts.push('Casas de cambio: ' + mf.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })
          + ', ' + mf.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false }) + ' h');
      }
      if (hasBuda) parts.push('Buda USDC/CLP: tiempo real');
      if (hasBudaUsdt) parts.push('Buda USDT/CLP: tiempo real');
      if (mercado && mercado.ultimoCierre) {
        parts.push('Cierre ayer: ' + Fmt.peso(mercado.ultimoCierre));
      }
      parts.push('Bancos: rango estimado (no publican tasas)');
      fechaEl.textContent = parts.join('. ') + '. Verificar antes de operar.';
    }
  }

  // ─── New features ──────────────────────────────────────────────────────────

  // v1.4: lista de enlaces a /dolar/[mes] desde los meses presentes en serie365.
  // Data-driven (cero mantenimiento); replica el patrón del calendario UF.
  var MESES_SLUG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function renderMesLinks(serie365) {
    var ul = document.getElementById('dolar-meses-links');
    if (!ul || !serie365 || !serie365.length) return;
    var seen = {};
    var meses = [];
    for (var i = 0; i < serie365.length; i++) {
      var f = serie365[i].fecha;
      if (!f || serie365[i].valor == null) continue;
      var ym = f.slice(0, 7);
      if (seen[ym]) continue;
      seen[ym] = true;
      meses.push(ym);
    }
    meses.sort().reverse(); // más reciente primero
    var html = '';
    for (var j = 0; j < meses.length; j++) {
      var anio = meses[j].slice(0, 4);
      var mesIdx = parseInt(meses[j].slice(5, 7), 10) - 1;
      var nombre = MESES_SLUG[mesIdx].charAt(0).toUpperCase() + MESES_SLUG[mesIdx].slice(1);
      html += '<li><a href="/dolar/' + MESES_SLUG[mesIdx] + '-' + anio + '">Dólar ' + nombre + ' ' + anio + '</a></li>';
    }
    ul.innerHTML = html;
  }

  function renderThermometer(valorHoy, serie365) {
    var el = document.getElementById('dolar-thermometer');
    var data = Insights.computePercentile(serie365, valorHoy);
    Insights.renderThermometer(el, data, 'dolar', valorHoy, { formatFn: Fmt.peso, invertColor: true });
  }

  function renderInsights(serie, serie365) {
    var el = document.getElementById('dolar-insights');
    var items = Insights.generateInsights(serie, serie365, 'Dolar', { invertColor: true });
    Insights.renderInsights(el, items, { invertColor: true });
  }

  function renderTableStats(serie) {
    var stats = Insights.computeTableStats(serie, 30);
    Insights.enrichTable('dolar-tabla-30', 'dolar-tbody-30', stats, Fmt.peso, '', 'Resumen 30d');
  }

  // Item 1: Búsqueda dólar por fecha exacta
  function initDolarDateLookup(serie365, valorHoy) {
    var input = document.getElementById('dolar-fecha-lookup');
    var result = document.getElementById('dolar-fecha-lookup-result');
    if (!input || !result) return;

    var today = Fmt.fechaISO(new Date());
    input.max = today;

    var lookup = {};
    if (serie365) {
      for (var i = 0; i < serie365.length; i++) {
        var f = serie365[i].fecha.split('T')[0];
        lookup[f] = serie365[i].valor;
      }
    }

    input.addEventListener('change', function () {
      var dateISO = input.value;
      if (!dateISO) return;

      if (lookup[dateISO] != null) {
        showDolarResult(dateISO, lookup[dateISO], valorHoy, result);
        return;
      }

      // E1 (v1.5): via proxy /api/historico (el CSP bloquea mindicador.cl directo)
      var anio = dateISO.split('-')[0];
      result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-text-secondary)">Consultando...</p>';
      result.style.display = '';

      fetch('/api/historico?ind=dolar&year=' + encodeURIComponent(anio))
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
            showDolarResult(dateISO, valor, valorHoy, result);
          } else {
            result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-text-secondary)">No hay dato para esa fecha (puede ser fin de semana, feriado o fuera de rango).</p>';
          }
        })
        .catch(function () {
          result.innerHTML = '<p style="padding:var(--space-3);color:var(--color-down)">La fuente de datos (mindicador.cl) no respondió. Vuelve a intentarlo más tarde.</p>';
        });
    });
  }

  function showDolarResult(dateISO, valor, valorHoy, el) {
    var d = new Date(dateISO + 'T12:00:00');
    var fechaStr = d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    var diff = (valorHoy && valor) ? valorHoy - valor : null;
    var diffStr = '';
    if (diff !== null) {
      var color = diff >= 0 ? 'var(--color-down)' : 'var(--color-up)';
      /* signo ANTES del $ — Fmt.peso(-80) daba "$-80" */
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
