/* insights.js — Shared analytics: percentile, table enrichment, auto-insights
   Loaded before each page JS via <script defer> */

var Insights = (function () {

  /* C1 (v1.5): genero y articulo por indicador — "El UF" era incorrecto
     (la UF es femenino) y los textos iban sin tildes. */
  var INDICADORES = {
    uf:    { sujeto: 'La UF',    adjAlto: 'alta',  adjBajo: 'baja',
             adjCaro: 'cara',    adjBarato: 'barata' },
    dolar: { sujeto: 'El dólar', adjAlto: 'alto',  adjBajo: 'bajo',
             adjCaro: 'caro',    adjBarato: 'barato' },
    euro:  { sujeto: 'El euro',  adjAlto: 'alto',  adjBajo: 'bajo',
             adjCaro: 'caro',    adjBarato: 'barato' }
  };

  function infoIndicador(nombre) {
    var key = String(nombre || '').toLowerCase();
    return INDICADORES[key] || { sujeto: 'El ' + nombre, adjAlto: 'alto', adjBajo: 'bajo', adjCaro: 'caro', adjBarato: 'barato' };
  }

  /* "2025-08-09" -> "9 ago 2025" (SIEMPRE con año — min/max de 365 dias
     sin año se confundian con los de la tabla 30d) */
  function fechaCortaAnio(iso) {
    var d = Fmt.parseFecha(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  /* "2025-05-01" -> "may 2025" (indicadores mensuales: UTM, IPC) */
  function mesCortoAnio(iso) {
    var d = Fmt.parseFecha(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('es-CL', { month: 'short', year: 'numeric' });
  }

  // ─── Percentile (thermometer) ──────────────────────────────────────────────

  /**
   * Compute where valorHoy sits in serie365.
   * Returns { percentile: 0-100, min, max, minFecha, maxFecha, label, cls }
   */
  function computePercentile(serie365, valorHoy) {
    if (!serie365 || serie365.length < 30) return null;
    /* La serie UF trae hasta ~24 días FUTUROS ya publicados por el BCCh
       (hasta el 9 del mes siguiente): sin filtro, el "Máx del último año"
       citaba una fecha futura. Percentil y mín/máx solo consideran hasta HOY. */
    var hoyISO = (typeof Fmt !== 'undefined' && Fmt.fechaISO) ? Fmt.fechaISO(new Date()) : null;
    var values = [];
    var minVal = Infinity, maxVal = -Infinity;
    var minFecha = '', maxFecha = '';
    for (var i = 0; i < serie365.length; i++) {
      if (hoyISO && String(serie365[i].fecha).slice(0, 10) > hoyISO) continue;
      var v = serie365[i].valor;
      values.push(v);
      if (v < minVal) { minVal = v; minFecha = serie365[i].fecha; }
      if (v > maxVal) { maxVal = v; maxFecha = serie365[i].fecha; }
    }
    if (values.length < 30) return null;
    var below = 0;
    for (var j = 0; j < values.length; j++) {
      if (values[j] < valorHoy) below++;
    }
    var pct = Math.round((below / values.length) * 100);
    var label, cls;
    if (pct >= 80) { label = 'Muy alto'; cls = 'thermo--high'; }
    else if (pct >= 60) { label = 'Alto'; cls = 'thermo--medium-high'; }
    else if (pct >= 40) { label = 'Normal'; cls = 'thermo--normal'; }
    else if (pct >= 20) { label = 'Bajo'; cls = 'thermo--medium-low'; }
    else { label = 'Muy bajo'; cls = 'thermo--low'; }

    return {
      percentile: pct, min: minVal, max: maxVal,
      minFecha: minFecha, maxFecha: maxFecha,
      label: label, cls: cls
    };
  }

  /**
   * Render thermometer bar into a container element.
   * @param {HTMLElement} el — container div
   * @param {object} data — from computePercentile
   * @param {string} indicador — "UF", "dolar", "euro"
   * @param {number} valorHoy
   * @param {object} opts — { formatFn: Fmt.uf|Fmt.peso, invertColor: boolean }
   */
  function renderThermometer(el, data, indicador, valorHoy, opts) {
    if (!el || !data) return;
    var fmt = (opts && opts.formatFn) || Fmt.peso;
    var invertLabel = opts && opts.invertColor;
    var info = infoIndicador(indicador);

    /* C1: frase coherente con la direccion de la comparacion.
       Antes: "esta barato hoy — mas alto que el 40%..." (contradictorio). */
    var frase;
    if (data.percentile >= 60) {
      var adjAlto = invertLabel ? info.adjCaro : info.adjAlto;
      frase = info.sujeto + ' está <strong>' + adjAlto + '</strong> hoy — más alto que el <strong>' +
        data.percentile + '%</strong> de los días del último año.';
    } else if (data.percentile <= 40) {
      var adjBajo = invertLabel ? info.adjBarato : info.adjBajo;
      frase = info.sujeto + ' está <strong>' + adjBajo + '</strong> hoy — más bajo que el <strong>' +
        (100 - data.percentile) + '%</strong> de los días del último año.';
    } else {
      frase = info.sujeto + ' está <strong>en su rango normal</strong> del último año (percentil ' +
        data.percentile + ').';
    }
    /* C1: para la UF el percentil no informa nada (la UF casi siempre sube):
       el caller puede pasar opts.textoIntro con algo util (variacion 30d). */
    if (opts && opts.textoIntro) frase = opts.textoIntro;

    var minStr = fechaCortaAnio(data.minFecha);
    var maxStr = fechaCortaAnio(data.maxFecha);

    el.innerHTML =
      '<div class="thermo">' +
        '<p class="thermo__text">' + frase + '</p>' +
        '<div class="thermo__bar-wrap">' +
          '<div class="thermo__labels">' +
            '<span>Mín del último año: ' + fmt(data.min) + ' <small>(' + minStr + ')</small></span>' +
            '<span>Máx del último año: ' + fmt(data.max) + ' <small>(' + maxStr + ')</small></span>' +
          '</div>' +
          '<div class="thermo__bar">' +
            '<div class="thermo__fill ' + data.cls + '" style="width:' + data.percentile + '%"></div>' +
            '<div class="thermo__marker" style="left:' + data.percentile + '%">' +
              '<span class="thermo__marker-label">Hoy</span>' +
            '</div>' +
          '</div>' +
          '<div class="thermo__pct">' +
            '<span>0%</span><span>Percentil ' + data.percentile + '</span><span>100%</span>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  // ─── Table enrichment (summary row + highlight min/max) ────────────────────

  /**
   * Compute table stats from serie array.
   * @param {Array} serie — [{fecha, valor}, ...]
   * @param {number} limit — max rows
   * @param {boolean} monthly — true para series mensuales (UTM/IPC): fechas "may 2025"
   * @returns {object} { avg, min, max, minIdx, maxIdx, minFecha, maxFecha, range }
   */
  function computeTableStats(serie, limit, monthly) {
    if (!serie || !serie.length) return null;
    var n = Math.min(serie.length, limit || 30);
    var sum = 0, minVal = Infinity, maxVal = -Infinity;
    var minIdx = 0, maxIdx = 0;
    for (var i = 0; i < n; i++) {
      var v = serie[i].valor;
      sum += v;
      if (v < minVal) { minVal = v; minIdx = i; }
      if (v > maxVal) { maxVal = v; maxIdx = i; }
    }
    /* C1: siempre con año — "Max: 8 ago" (termometro, 365d) vs "Max: 15 jul"
       (tabla 30d) parecian contradictorios sin el año ni la ventana */
    var fmtFecha = monthly ? mesCortoAnio : fechaCortaAnio;
    return {
      avg: sum / n,
      min: minVal, max: maxVal,
      minIdx: minIdx, maxIdx: maxIdx,
      minFecha: fmtFecha(serie[minIdx].fecha),
      maxFecha: fmtFecha(serie[maxIdx].fecha),
      range: maxVal - minVal
    };
  }

  /**
   * Add tfoot summary row and highlight min/max rows.
   * @param {string} tableId — table element id
   * @param {string} tbodyId — tbody element id
   * @param {object} stats — from computeTableStats
   * @param {function} fmtFn — Fmt.uf or Fmt.peso
   * @param {string} prefix — "$" or ""
   * @param {string} label — etiqueta con ventana, p.ej. "Resumen 30d" (C1)
   */
  function enrichTable(tableId, tbodyId, stats, fmtFn, prefix, label) {
    if (!stats) return;
    var table = document.getElementById(tableId);
    var tbody = document.getElementById(tbodyId);
    if (!table || !tbody) return;
    prefix = prefix || '';

    // Highlight min/max rows
    var rows = tbody.querySelectorAll('tr');
    if (rows[stats.minIdx]) rows[stats.minIdx].classList.add('table-row--min');
    if (rows[stats.maxIdx]) rows[stats.maxIdx].classList.add('table-row--max');

    // Add tfoot
    var tfoot = document.createElement('tfoot');
    tfoot.innerHTML =
      '<tr class="table-summary">' +
        '<td><strong>' + (label || 'Resumen') + '</strong></td>' +
        '<td>Prom: ' + prefix + fmtFn(stats.avg) + '</td>' +
        '<td>' +
          '<span class="table-summary__extremes">' +
            '<span class="table-summary__min">Min: ' + prefix + fmtFn(stats.min) + ' (' + stats.minFecha + ')</span> ' +
            '<span class="table-summary__max">Max: ' + prefix + fmtFn(stats.max) + ' (' + stats.maxFecha + ')</span>' +
          '</span>' +
        '</td>' +
      '</tr>';
    table.appendChild(tfoot);
  }

  // ─── Auto-insights ("lo notable de hoy") ──────────────────────────────────

  /**
   * Generate insight strings based on recent data patterns.
   * Returns array of { text, type } or empty array.
   * @param {Array} serie — recent ~30 items (most recent first)
   * @param {Array} serie365 — full year
   * @param {string} nombre — "UF", "dolar", "euro"
   * @param {object} opts — { invertColor: boolean }
   */
  function generateInsights(serie, serie365, nombre, opts) {
    if (!serie || serie.length < 5) return [];
    var results = [];
    var info = infoIndicador(nombre);
    /* C1: la UF sube casi siempre — "lleva N dias subiendo" y "alcanzo su
       maximo de 30 dias" son trivialmente ciertos y no informan nada.
       Para la UF solo se reportan movimientos ANOMALOS (bajas, z-score). */
    var esUF = String(nombre || '').toLowerCase() === 'uf';

    // 1. Streak: >=3 consecutive days same direction
    var streak = 1;
    var dir = 0;
    for (var i = 0; i < Math.min(serie.length - 1, 15); i++) {
      var diff = serie[i].valor - serie[i + 1].valor;
      var curDir = diff > 0 ? 1 : (diff < 0 ? -1 : 0);
      if (i === 0) { dir = curDir; }
      else if (curDir === dir && curDir !== 0) { streak++; }
      else { break; }
    }
    if (streak >= 3 && dir !== 0 && !(esUF && dir > 0)) {
      var dirWord = dir > 0 ? 'subiendo' : 'bajando';
      results.push({
        text: info.sujeto + ' lleva ' + streak + ' días consecutivos ' + dirWord + '.',
        type: dir > 0 ? 'up' : 'down'
      });
    }

    // 2. New 30-day extreme
    if (serie.length >= 10) {
      var val = serie[0].valor;
      var is30Max = true, is30Min = true;
      var limit30 = Math.min(serie.length, 30);
      for (var k = 1; k < limit30; k++) {
        if (serie[k].valor >= val) is30Max = false;
        if (serie[k].valor <= val) is30Min = false;
      }
      if (is30Max && !esUF) {
        results.push({ text: info.sujeto + ' alcanzó su máximo de 30 días.', type: 'up' });
      } else if (is30Min) {
        results.push({ text: info.sujeto + ' alcanzó su mínimo de 30 días.', type: 'down' });
      }
    }

    // 3. Unusual movement (> 1.5 std dev from recent mean)
    if (serie365 && serie365.length >= 30) {
      var n = Math.min(serie365.length, 90);
      var sum = 0;
      for (var m = 0; m < n; m++) sum += serie365[m].valor;
      var mean = sum / n;
      var sumSq = 0;
      for (var p = 0; p < n; p++) sumSq += Math.pow(serie365[p].valor - mean, 2);
      var std = Math.sqrt(sumSq / n);

      if (std > 0) {
        var zScore = (serie[0].valor - mean) / std;
        if (Math.abs(zScore) > 1.5) {
          var desc = zScore > 0 ? 'por encima' : 'por debajo';
          results.push({
            text: info.sujeto + ' está ' + Math.abs(zScore).toFixed(1) + ' desviaciones ' + desc + ' de su promedio de 90 días.',
            type: zScore > 0 ? 'up' : 'down'
          });
        }
      }
    }

    return results;
  }

  /**
   * Render insights into a container element. Only shows if there are insights.
   * @param {HTMLElement} el — container div
   * @param {Array} insights — from generateInsights
   * @param {object} opts — { invertColor: boolean }
   */
  function renderInsights(el, insights, opts) {
    if (!el || !insights || !insights.length) {
      if (el) el.style.display = 'none';
      return;
    }
    var invertColor = opts && opts.invertColor;
    var html = '<div class="insights">';
    html += '<p class="insights__title">Lo notable de hoy</p>';
    for (var i = 0; i < insights.length; i++) {
      var item = insights[i];
      var colorCls = '';
      if (invertColor) {
        colorCls = item.type === 'up' ? 'insights__item--bad' : 'insights__item--good';
      } else {
        colorCls = item.type === 'up' ? 'insights__item--good' : 'insights__item--bad';
      }
      html += '<p class="insights__item ' + colorCls + '">' + item.text + '</p>';
    }
    html += '</div>';
    el.innerHTML = html;
    el.style.display = '';
  }

  // ─── UF Future days ────────────────────────────────────────────────────────

  /**
   * Extract future UF values from serie365 (dates > today).
   * Returns array of { fecha, valor } sorted by date ascending, max 10 items.
   */
  function extractFutureUF(serie365) {
    if (!serie365 || !serie365.length) return [];
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var todayStr = Fmt.fechaISO(today);
    var future = [];
    for (var i = 0; i < serie365.length; i++) {
      var fecha = serie365[i].fecha;
      if (fecha > todayStr) {
        future.push(serie365[i]);
      }
    }
    // Sort ascending by date
    future.sort(function (a, b) {
      return a.fecha < b.fecha ? -1 : (a.fecha > b.fecha ? 1 : 0);
    });
    return future.slice(0, 10);
  }

  // ─── UF Calendar ───────────────────────────────────────────────────────────

  /**
   * Build month calendar data from serie365.
   * @param {Array} serie365
   * @param {number} year
   * @param {number} month — 0-indexed
   * @returns {object} { year, month, days: [{day, valor, isToday}], monthName }
   */
  function buildCalendarMonth(serie365, year, month) {
    if (!serie365 || !serie365.length) return null;

    // Build lookup: "YYYY-MM-DD" → valor
    var lookup = {};
    for (var i = 0; i < serie365.length; i++) {
      lookup[serie365[i].fecha] = serie365[i].valor;
    }

    var daysInMonth = new Date(year, month + 1, 0).getDate();
    var firstDow = new Date(year, month, 1).getDay(); // 0=Sun
    // Adjust to Mon=0: (dow + 6) % 7
    var startOffset = (firstDow + 6) % 7;

    var today = new Date();
    var todayStr = Fmt.fechaISO(today);

    var days = [];
    // Empty cells before first day
    for (var e = 0; e < startOffset; e++) {
      days.push(null);
    }

    for (var d = 1; d <= daysInMonth; d++) {
      var mm = (month + 1 < 10 ? '0' : '') + (month + 1);
      var dd = (d < 10 ? '0' : '') + d;
      var dateStr = year + '-' + mm + '-' + dd;
      days.push({
        day: d,
        valor: lookup[dateStr] || null,
        isToday: dateStr === todayStr,
        isFuture: dateStr > todayStr
      });
    }

    var monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

    return {
      year: year, month: month,
      days: days,
      monthName: monthNames[month] + ' ' + year
    };
  }

  /**
   * Render calendar grid into container.
   * @param {HTMLElement} el
   * @param {object} calData — from buildCalendarMonth
   */
  function renderCalendar(el, calData) {
    if (!el || !calData) return;
    var html = '<div class="uf-calendar">';
    html += '<div class="uf-calendar__header">';
    var dayNames = ['Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab', 'Dom'];
    for (var h = 0; h < 7; h++) {
      html += '<div class="uf-calendar__dow">' + dayNames[h] + '</div>';
    }
    html += '</div>';
    html += '<div class="uf-calendar__grid">';
    var mesesSlug = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
      'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    for (var i = 0; i < calData.days.length; i++) {
      var cell = calData.days[i];
      if (!cell) {
        html += '<div class="uf-calendar__cell uf-calendar__cell--empty"></div>';
      } else {
        var cls = 'uf-calendar__cell';
        if (cell.isToday) cls += ' uf-calendar__cell--today';
        if (cell.isFuture && cell.valor) cls += ' uf-calendar__cell--future';
        if (cell.valor) {
          // Celda con valor -> link a la pagina del dia (/uf/12-de-junio-2026)
          var href = '/uf/' + cell.day + '-de-' + mesesSlug[calData.month] + '-' + calData.year;
          html += '<a class="' + cls + '" href="' + href + '"' +
            ' style="text-decoration:none;color:inherit"' +
            ' title="Valor UF ' + cell.day + ' de ' + mesesSlug[calData.month] + ' ' + calData.year + '">';
          html += '<span class="uf-calendar__day">' + cell.day + '</span>';
          html += '<span class="uf-calendar__val">' + Fmt.uf(cell.valor) + '</span>';
          html += '</a>';
        } else {
          html += '<div class="' + cls + '">';
          html += '<span class="uf-calendar__day">' + cell.day + '</span>';
          html += '</div>';
        }
      }
    }
    html += '</div></div>';
    el.innerHTML = html;
  }

  // ─── IPC: compare between arbitrary dates ──────────────────────────────────

  /**
   * Build month options from IPC serie (up to 24 months).
   * Returns array of { label, fecha, valor, index }
   */
  function buildIPCMonthOptions(serie) {
    if (!serie || !serie.length) return [];
    var opts = [];
    var limit = Math.min(serie.length, 24);
    for (var i = 0; i < limit; i++) {
      var d = Fmt.parseFecha(serie[i].fecha);
      var label = d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
      label = label.charAt(0).toUpperCase() + label.slice(1);
      opts.push({ label: label, fecha: serie[i].fecha, valor: serie[i].valor, index: i });
    }
    return opts;
  }

  /**
   * Compute accumulated IPC between two indices in serie.
   * Serie is ordered most recent first. fromIdx > toIdx means fromIdx is older.
   * @param {Array} serie
   * @param {number} fromIdx — older month (higher index)
   * @param {number} toIdx — recent month (lower index, usually 0)
   * @returns {number} accumulated IPC as percentage
   */
  function computeIPCAccumulated(serie, fromIdx, toIdx) {
    if (!serie || fromIdx <= toIdx) return 0;
    var factor = 1;
    for (var i = toIdx; i < fromIdx; i++) {
      factor *= (1 + (serie[i].valor || 0) / 100);
    }
    return (factor - 1) * 100;
  }

  return {
    computePercentile: computePercentile,
    renderThermometer: renderThermometer,
    computeTableStats: computeTableStats,
    enrichTable: enrichTable,
    generateInsights: generateInsights,
    renderInsights: renderInsights,
    extractFutureUF: extractFutureUF,
    buildCalendarMonth: buildCalendarMonth,
    renderCalendar: renderCalendar,
    buildIPCMonthOptions: buildIPCMonthOptions,
    computeIPCAccumulated: computeIPCAccumulated
  };
})();
