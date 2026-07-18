/* app.js — UF Hoy (dolaruf.cl)
   Dashboard de indicadores economicos de Chile.
   Fuente: mindicador.cl (Banco Central de Chile) */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  App.init();
});

/* Fmt cargado desde fmt.js */

/* App — logica principal */
var App = (function () {
  var data = null;
  var ufValue = null;
  var cfg = {}; // config dinamica desde /api/config (con fallback a defaults)

  /* Defaults locales para config — se sobreescriben al cargar /api/config.
     C5: mismo default que functions/api/config.js (4.12) — home decia 4,1%
     y /hipotecas 4,12% */
  var HIPO_TASA_ANUAL = 4.12;
  var HIPO_TASA_FECHA = '2026';
  var HIPO_PLAZO_ANOS = 20;

  function init() {
    setFechaHoy();
    initHipotecaButtons(); // setup handlers con valores default (se actualizan post-config)
    fetchAll();
  }

  function setFechaHoy() {
    var el = document.getElementById('fecha-hoy');
    if (!el) return;
    var now = new Date();
    var opciones = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    var fecha = now.toLocaleDateString('es-CL', opciones);
    el.textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1);
  }

  /* Fetch de datos, config, dolar mercado y dolar casas en paralelo */
  function fetchAll() {
    Promise.all([
      API.get('/api/data'),
      API.get('/api/config', 60 * 60 * 1000) // cache config 1 hora en cliente
        .catch(function () { return {}; }),   // config opcional: no bloquea si falla
      API.get('/api/data?key=dolar_mercado')  // compra/venta real del mercado
        .catch(function () { return null; }), // no critico: fallback a spreads
      API.get('/api/data?key=dolar_casas')    // comparador hero (Phase 4)
        .catch(function () { return null; })  // no critico: muestra error en hero
    ])
    .then(function (results) {
      data = results[0];
      cfg = results[1] || {};
      var dolarMercado = results[2];
      var dolarCasas   = results[3];

      // Aplicar config dinamica desde Sheet (si disponible)
      if (typeof cfg.hipo_tasa_anual === 'number') {
        HIPO_TASA_ANUAL = cfg.hipo_tasa_anual;
        var tasaLabel = document.getElementById('hipo-tasa-label');
        /* C5: 2 decimales como /hipotecas (Fmt.clp(x,1) mostraba "4,1%") */
        if (tasaLabel) tasaLabel.textContent = Fmt.clp(HIPO_TASA_ANUAL, 2) + '%';
      }
      if (cfg.hipo_tasa_fecha) {
        HIPO_TASA_FECHA = String(cfg.hipo_tasa_fecha);
        var fechaRef = document.getElementById('hipo-fecha-ref');
        if (fechaRef) fechaRef.textContent = HIPO_TASA_FECHA;
      }

      renderIndicatorsStrip(data);
      initCalculator(data);
      initSueldoCalc(data);
      initIPCCalc(data);
      updateHipotecaCalc();
      checkDataAge(data);
      /* VER-03: banner combinado si algun indicador viene stale o viejo */
      if (typeof DataAge !== 'undefined') {
        DataAge.checkAll(data, ['uf', 'dolar', 'euro', 'utm', 'ipc']);
      }

      if (dolarCasas && Array.isArray(dolarCasas.fuentes)) {
        renderHeroComparador(dolarCasas);
      } else {
        renderHeroError();
      }
    })
    .catch(function () {
      showError();
    });
  }

  /* Aviso visual si los datos tienen más de 6 horas sin actualizar */
  function checkDataAge(d) {
    if (!d || !d.updated) return;
    var ageH = (Date.now() - new Date(d.updated).getTime()) / (1000 * 3600);
    if (ageH < 6) return;
    var updateEl = document.getElementById('ultima-actualizacion');
    if (!updateEl) return;
    var horas = Math.round(ageH);
    updateEl.textContent = 'Datos de hace ' + horas + 'h — actualizando...';
    updateEl.style.color = 'var(--color-down, #dc2626)';
  }

  /* =========================================================
     renderIndicatorsStrip — popula los 6 items del strip compacto
     IDs: strip-uf, strip-utm, strip-dolar, strip-euro, strip-ipc, strip-smi
     ========================================================= */
  /* VER-02: fecha del dato visible junto a cada valor del strip.
     Parseo por split del string — new Date("YYYY-MM-DD") resta un dia en Chile. */
  var MESES_ABR = ['ene', 'feb', 'mar', 'abr', 'may', 'jun',
                   'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  function fechaStripDia(iso) {
    var p = String(iso || '').slice(0, 10).split('-');
    if (p.length !== 3) return '';
    return 'al ' + p[2] + '-' + p[1];
  }

  function fechaStripMes(iso) {
    var p = String(iso || '').slice(0, 10).split('-');
    if (p.length !== 3) return '';
    var m = MESES_ABR[parseInt(p[1], 10) - 1];
    return m ? m + ' ' + p[0] : '';
  }

  function setStripFecha(id, texto) {
    var el = document.getElementById(id);
    if (el) el.textContent = texto;
  }

  function renderIndicatorsStrip(d) {
    /* UF */
    if (d && d.uf && d.uf.valor != null) {
      ufValue = d.uf.valor;
      var el = document.getElementById('strip-uf');
      if (el) el.textContent = '$' + Fmt.uf(d.uf.valor);
      setStripFecha('strip-uf-fecha', fechaStripDia(d.uf.fecha));
    }
    /* UTM */
    if (d && d.utm && d.utm.valor != null) {
      var el = document.getElementById('strip-utm');
      if (el) el.textContent = Fmt.peso(d.utm.valor);
      setStripFecha('strip-utm-fecha', fechaStripMes(d.utm.fecha));
    }
    /* Dolar */
    if (d && d.dolar && d.dolar.valor != null) {
      var el = document.getElementById('strip-dolar');
      if (el) el.textContent = Fmt.peso(d.dolar.valor);
      setStripFecha('strip-dolar-fecha', fechaStripDia(d.dolar.fecha));
      /* Fecha del observado en el hero comparador */
      var obsFechaEl = document.getElementById('home-hero-obs-fecha');
      if (obsFechaEl && d.dolar.fecha) {
        obsFechaEl.textContent = '(' + fechaStripDia(d.dolar.fecha) + '-' + String(d.dolar.fecha).slice(0, 4) + ')';
      }
    }
    /* Euro */
    if (d && d.euro && d.euro.valor != null) {
      var el = document.getElementById('strip-euro');
      if (el) el.textContent = Fmt.peso(d.euro.valor);
      setStripFecha('strip-euro-fecha', fechaStripDia(d.euro.fecha));
    }
    /* IPC */
    if (d && d.ipc && d.ipc.valor != null) {
      var el = document.getElementById('strip-ipc');
      if (el) el.textContent = Fmt.pct(d.ipc.valor, 1);
      setStripFecha('strip-ipc-fecha', fechaStripMes(d.ipc.fecha));
    }
    /* Sueldo minimo */
    if (d && d.sueldo_minimo && d.sueldo_minimo.valor != null) {
      var el = document.getElementById('strip-smi');
      if (el) el.textContent = Fmt.peso(d.sueldo_minimo.valor);
      setStripFecha('strip-smi-fecha', d.sueldo_minimo.fecha ? 'desde ' + fechaStripMes(d.sueldo_minimo.fecha) : '');
    }

    /* Ultima actualizacion */
    var updateEl = document.getElementById('ultima-actualizacion');
    if (updateEl && d && d.updated) {
      var upd = new Date(d.updated);
      updateEl.textContent = 'Actualizado: ' + upd.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
    }
  }

  /* =========================================================
     Calculadora UF <-> CLP
     ========================================================= */
  function initCalculator(d) {
    if (!d.uf) return;
    ufValue = d.uf.valor;

    var calcUf = document.getElementById('calc-uf');
    var calcClp = document.getElementById('calc-clp');
    var calcInfo = document.getElementById('calc-info');

    if (calcInfo) {
      calcInfo.textContent = 'Valor UF usado: $' + Fmt.uf(ufValue) + ' (' + Fmt.parseFecha(d.uf.fecha).toLocaleDateString('es-CL') + ')';
    }

    if (calcUf) {
      calcUf.addEventListener('input', function () {
        if (!ufValue) return;
        var val = Fmt.parseInput(calcUf.value);
        if (!isNaN(val) && val >= 0) {
          calcClp.value = Fmt.clp(val * ufValue, 0);
        } else {
          calcClp.value = '';
        }
      });
    }

    if (calcClp) {
      calcClp.addEventListener('input', function () {
        if (!ufValue) return;
        var val = Fmt.parseInput(calcClp.value);
        if (!isNaN(val) && val >= 0) {
          calcUf.value = Fmt.uf(val / ufValue);
        } else {
          calcUf.value = '';
        }
      });
    }
  }

  /* =========================================================
     Hero comparador — top-3 dólar barato (Phase 4)
     Datos desde /api/data?key=dolar_casas
     ========================================================= */

  /* XSS-safe HTML entity encoder (copied from comparador-dolar-page.js:22-29) */
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var heroCasas = null; // cached dolar_casas payload
  var heroMonto = 1000; // current monto USD

  function renderHeroComparador(casas) {
    heroCasas = casas;

    var obsEl = document.getElementById('home-hero-obs');
    if (obsEl && casas.dolar_observado != null) {
      obsEl.textContent = Fmt.peso(casas.dolar_observado);
    }

    /* Mejor por categoría: Web (fintech), Casa física, Banco */
    var bestFintech = null, bestCasa = null, bestBanco = null;
    for (var i = 0; i < casas.fuentes.length; i++) {
      var f = casas.fuentes[i];
      if (!f.ok || f.venta == null) continue;
      /* V5: precio >48h (price_ts || updated) jamas entra al hero ni al
         "ahorras $X" — cinturon front del gate del Worker */
      if (typeof DataAge !== 'undefined' && DataAge.filaCasasVieja(f, 48)) continue;
      if (f.id === 'dolarapi_compra' || f.id === 'dolarapi_venta') continue;
      /* v1.6: casas "referenciales" (sin hora publicada, ts_class sin_ts)
         no compiten en el hero ni en el "ahorras $X" */
      if (f.tipo === 'casa_cambio' && f.ts_class === 'sin_ts') continue;
      if (f.tipo === 'fintech') {
        if (!bestFintech || f.venta < bestFintech.venta) bestFintech = f;
      } else if (f.tipo === 'casa_cambio') {
        if (!bestCasa || f.venta < bestCasa.venta) bestCasa = f;
      } else if (f.tipo === 'banco') {
        if (!bestBanco || f.venta < bestBanco.venta) bestBanco = f;
      }
    }

    var rows = [];
    if (bestFintech) rows.push({ categoria: 'Web', f: bestFintech });
    if (bestCasa) rows.push({ categoria: 'Casa física', f: bestCasa });
    if (bestBanco) rows.push({ categoria: 'Banco', f: bestBanco });
    rows.sort(function (a, b) { return a.f.venta - b.f.venta; });

    renderHeroRows(rows);
    renderHeroWinner(rows);

    var input = document.getElementById('home-monto');
    if (input && !input.__heroWired) {
      input.addEventListener('input', onHomeMontoInput);
      input.__heroWired = true;
    }
  }

  function renderHeroRows(rows) {
    var tbody = document.getElementById('home-hero-top3-body');
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4">Datos no disponibles</td></tr>';
      return;
    }
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var total = r.f.venta * heroMonto;
      var cls = (i === 0) ? ' class="home-hero-comparador__row--winner"' : '';
      /* v1.6: nombre de la casa clickeable (link a su pagina de precios) */
      var nombre = escapeHtml(r.f.nombre);
      if (r.f.url && /^https:\/\//.test(r.f.url)) {
        nombre = '<a class="comp-casa-link" href="' + escapeHtml(r.f.url)
          + '" target="_blank" rel="noopener">' + nombre
          + '<span aria-hidden="true" class="comp-casa-link__ext">&#8599;</span></a>';
      }
      html += '<tr' + cls + '>'
           + '<td>' + escapeHtml(r.categoria) + '</td>'
           + '<td>' + nombre + '</td>'
           + '<td>' + Fmt.peso(r.f.venta) + '</td>'
           + '<td>' + Fmt.peso(total) + '</td>'
           + '</tr>';
    }
    tbody.innerHTML = html;
  }

  function renderHeroWinner(rows) {
    var el = document.getElementById('home-hero-winner');
    if (!el) return;
    if (rows.length === 0) { el.textContent = ''; return; }
    var winner = rows[0];
    var banco = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].categoria === 'Banco') { banco = rows[i]; break; }
    }
    if (!banco || winner.categoria === 'Banco') { el.textContent = ''; return; }
    var savings = (banco.f.venta - winner.f.venta) * heroMonto;
    if (savings <= 0) { el.textContent = ''; return; }
    /* v1.6: el winner del hero tambien lleva link a la casa */
    var winnerNombre = escapeHtml(winner.f.nombre);
    if (winner.f.url && /^https:\/\//.test(winner.f.url)) {
      winnerNombre = '<a class="comp-casa-link" href="' + escapeHtml(winner.f.url)
        + '" target="_blank" rel="noopener">' + winnerNombre + '<span aria-hidden="true" class="comp-casa-link__ext">&#8599;</span></a>';
    }
    el.innerHTML = 'Con US$' + Fmt.clp(heroMonto, 0) + ' en ' + winnerNombre + ' ahorras ' + Fmt.peso(savings) + ' vs banco';
  }

  function onHomeMontoInput(e) {
    var raw = e.target.value;
    var v = Fmt.parseInput(raw);
    if (!isFinite(v) || v <= 0 || v > 999999) return; // V5 input validation
    heroMonto = v;
    if (heroCasas) {
      renderHeroComparador(heroCasas); // re-renderiza con nuevo monto (solo DOM, sin red)
    }
  }

  function renderHeroError() {
    var tbody = document.getElementById('home-hero-top3-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="4">No se pudo cargar el comparador.</td></tr>';
  }

  /* =========================================================
     Calculadora de sueldo neto (simplificada — sin IUSC)
     Tasas leidas desde cfg (Sheet) con fallback legal
     ========================================================= */
  function initSueldoCalc(d) {
    var input = document.getElementById('sueldo-bruto');
    if (!input) return;

    /* UTM para avisar cuando el sueldo supera el tramo exento del IUSC */
    if (d.utm && d.utm.valor) utmSueldoCalc = d.utm.valor;

    /* Prellenar con sueldo minimo si disponible */
    if (d.sueldo_minimo && d.sueldo_minimo.valor) {
      input.placeholder = 'Ej: ' + Fmt.clp(d.sueldo_minimo.valor, 0) + ' (mínimo)';
    }

    input.addEventListener('input', function () {
      calcSueldoNeto(Fmt.parseInput(input.value));
    });

    /* Calcular con sueldo minimo por defecto */
    if (d.sueldo_minimo) {
      calcSueldoNeto(d.sueldo_minimo.valor);
    }
  }

  var utmSueldoCalc = null;

  function calcSueldoNeto(bruto) {
    var netoEl    = document.getElementById('sueldo-neto-val');
    var detalleEl = document.getElementById('sueldo-detalle');
    if (!netoEl) return;

    if (isNaN(bruto) || bruto <= 0) {
      netoEl.textContent = '--';
      if (detalleEl) detalleEl.textContent = '';
      return;
    }

    /* Tasas desde config dinamica, con fallback a valores legales vigentes */
    var afpRate      = typeof cfg.afp_rate      === 'number' ? cfg.afp_rate      : 0.10;
    var saludRate    = typeof cfg.salud_rate    === 'number' ? cfg.salud_rate    : 0.07;
    var cesantiaRate = typeof cfg.cesantia_rate === 'number' ? cfg.cesantia_rate : 0.006;

    var afp      = bruto * afpRate;
    var salud    = bruto * saludRate;
    var cesantia = bruto * cesantiaRate;
    var totalDesc = afp + salud + cesantia;
    var neto = bruto - totalDesc;

    netoEl.textContent = Fmt.peso(neto);
    if (detalleEl) {
      var detalle = 'AFP: ' + Fmt.peso(afp) + ' | Salud: ' + Fmt.peso(salud) + ' | Ces.: ' + Fmt.peso(cesantia);
      /* Sobre 13,5 UTM de base tributable ademas se descuenta IUSC (no incluido aqui) */
      if (utmSueldoCalc && (bruto - totalDesc) > 13.5 * utmSueldoCalc) {
        detalle += ' | Falta imp. 2ª cat.: usa la calculadora completa';
      }
      detalleEl.textContent = detalle;
    }
  }

  /* =========================================================
     Calculadora hipoteca
     Tasa leida desde cfg (Sheet) con fallback
     ========================================================= */
  function initHipotecaButtons() {
    var btns = document.querySelectorAll('.hipoteca-plazo-btn');
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          for (var j = 0; j < btns.length; j++) {
            btns[j].classList.remove('active');
          }
          btn.classList.add('active');
          HIPO_PLAZO_ANOS = parseInt(btn.getAttribute('data-anos'), 10);
          updateHipotecaCalc();
        });
      })(btns[i]);
    }

    var montoInput = document.getElementById('hipo-monto');
    if (montoInput) {
      montoInput.addEventListener('input', function () {
        updateHipotecaCalc();
      });
    }

    /* Mostrar tasa y año de referencia */
    var tasaLabel = document.getElementById('hipo-tasa-label');
    var fechaRef  = document.getElementById('hipo-fecha-ref');
    if (tasaLabel) tasaLabel.textContent = Fmt.clp(HIPO_TASA_ANUAL, 2) + '%';
    if (fechaRef)  fechaRef.textContent  = HIPO_TASA_FECHA;
  }

  function updateHipotecaCalc() {
    var montoInput = document.getElementById('hipo-monto');
    var cuotaUFEl  = document.getElementById('hipo-cuota-uf');
    var cuotaCLPEl = document.getElementById('hipo-cuota-clp');
    if (!montoInput || !cuotaUFEl) return;

    var montoUF = Fmt.parseInput(montoInput.value);
    if (isNaN(montoUF) || montoUF <= 0) {
      cuotaUFEl.textContent = '--';
      if (cuotaCLPEl) cuotaCLPEl.textContent = '';
      return;
    }

    var r = HIPO_TASA_ANUAL / 12 / 100;
    var n = HIPO_PLAZO_ANOS * 12;
    var cuotaUF = montoUF * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);

    cuotaUFEl.textContent = Fmt.uf(cuotaUF) + ' UF/mes';

    if (cuotaCLPEl && ufValue) {
      cuotaCLPEl.textContent = '≈ ' + Fmt.peso(cuotaUF * ufValue) + ' a UF actual';
    } else if (cuotaCLPEl) {
      cuotaCLPEl.textContent = '';
    }
  }

  /* =========================================================
     Calculadora IPC / poder adquisitivo
     ========================================================= */
  function initIPCCalc(d) {
    var input = document.getElementById('ipc-monto');
    if (!input) return;

    if (d.ipc && d.ipc.acumulado != null) {
      var acumLabel = document.getElementById('ipc-acum-label');
      /* Año del DATO (serie IPC puede venir atrasada) — honestidad con dato stale */
      var anioAcum = (d.ipc.fecha && !isNaN(parseInt(String(d.ipc.fecha).slice(0, 4), 10)))
        ? ' ' + String(d.ipc.fecha).slice(0, 4) : '';
      if (acumLabel) acumLabel.textContent = Fmt.pct(d.ipc.acumulado) + ' acumulado' + anioAcum;
    }

    input.addEventListener('input', function () {
      calcPoderAdquisitivo(Fmt.parseInput(input.value), d);
    });
  }

  function calcPoderAdquisitivo(monto, d) {
    var poderEl   = document.getElementById('ipc-poder-val');
    var perdidaEl = document.getElementById('ipc-perdida-val');
    if (!poderEl) return;

    if (isNaN(monto) || monto <= 0 || !d.ipc || d.ipc.acumulado == null) {
      poderEl.textContent = '--';
      if (perdidaEl) perdidaEl.textContent = '';
      return;
    }

    var acumulado = d.ipc.acumulado / 100;
    /* Ajuste: el poder adquisitivo se reduce por la inflación acumulada */
    var poderHoy = monto / (1 + acumulado);
    var erosion  = monto - poderHoy;

    poderEl.textContent = Fmt.peso(poderHoy);
    if (perdidaEl) {
      /* E3/V3: año del DATO, no del calendario (serie IPC puede venir atrasada) */
      var anioIPC = (d.ipc.fecha && !isNaN(parseInt(String(d.ipc.fecha).slice(0, 4), 10)))
        ? parseInt(String(d.ipc.fecha).slice(0, 4), 10) : new Date().getFullYear();
      perdidaEl.textContent = 'Perdiste ' + Fmt.peso(erosion) + ' de poder adquisitivo en ' + anioIPC;
    }
  }

  /* =========================================================
     Error handler
     ========================================================= */
  function showError() {
    var strip = document.querySelector('.indicators-strip');
    if (strip) strip.innerHTML = '<p class="error">No se pudo cargar los indicadores. <a href="#" onclick="location.reload();return false;">Reintentar</a></p>';
    renderHeroError();
    var updateEl = document.getElementById('ultima-actualizacion');
    if (updateEl) updateEl.textContent = 'Error al cargar datos';
  }

  return { init: init };
})();
