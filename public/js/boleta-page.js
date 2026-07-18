/* boleta-page.js — Calculadora de boleta de honorarios (dolaruf.cl/boleta.html)
   Calculo bidireccional bruto<->liquido con tasas de retencion Ley 21.133
   Features: auto-ano, copiar, montos rapidos, desglose cotizaciones, proyeccion anual */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  BoletaPage.init();
});

var BoletaPage = (function () {
  /* Tasas de retencion por ano — Ley 21.133
     Fuente: SII — https://www.sii.cl/destacados/boletas_honorarios/aumento_gradual.html */
  var TASAS = {
    2019: 0.1000,
    2020: 0.1075,
    2021: 0.1150,
    2022: 0.1225,
    2023: 0.1300,
    2024: 0.1375,
    2025: 0.1450,
    2026: 0.1525,
    2027: 0.1600,
    2028: 0.1700
  };

  /* Cotizaciones sobre renta imponible (80% del bruto)
     Tasas para independientes que cotizan via retencion — revisar cada Operacion Renta */
  var COT = {
    sis:   0.0149,  /* SIS independientes via retencion: 1,49% año tributario 2026
                       (SP, spensiones.cl — verificado 2026-07-16; la tasa de
                       empleadores es distinta: 1,62% desde abr-2026) */
    atep:  0.0093,  /* ATEP tasa basica (puede variar segun actividad) */
    sanna: 0.0003,  /* SANNA */
    salud: 0.07,    /* Fonasa */
    afp_ob: 0.10    /* AFP obligatoria */
  };

  /* Comisiones AFP vigentes — actualizar semi-anualmente
     Fuente: SP Circular N°2402 (oct 2025) — https://www.spensiones.cl */
  var AFP_COMISIONES = {
    '0.0127': 'Habitat (1,27%)',
    '0.0058': 'Modelo (0,58%)',
    '0.0116': 'Planvital (1,16%)',
    '0.0144': 'Capital (1,44%) / Cuprum (1,44%)',
    '0.0145': 'ProVida (1,45%)',
    '0.0046': 'Uno (0,46%)'
  };

  var anioActual = 2026;
  var modo = 'bruto'; /* 'bruto' o 'liquido' */
  var comisionAFP = 0.0127; /* default: Habitat */

  function getTasa(anio) {
    if (anio >= 2028) return TASAS[2028];
    return TASAS[anio] || TASAS[2026];
  }

  function init() {
    /* Feature 1: Auto-deteccion de ano actual */
    var hoy = new Date();
    var anioDetectado = hoy.getFullYear();
    if (anioDetectado < 2020) anioDetectado = 2020;
    if (anioDetectado > 2028) anioDetectado = 2028;
    anioActual = anioDetectado;

    var selectAnioInit = document.getElementById('bh-anio');
    if (selectAnioInit) {
      selectAnioInit.value = String(anioDetectado);
    }

    /* Tabs bruto/liquido */
    var tabBruto = document.getElementById('tab-bruto');
    var tabLiquido = document.getElementById('tab-liquido');
    var panelBruto = document.getElementById('panel-bruto');
    var panelLiquido = document.getElementById('panel-liquido');

    if (tabBruto) {
      tabBruto.addEventListener('click', function () {
        modo = 'bruto';
        tabBruto.classList.add('active');
        tabBruto.setAttribute('aria-selected', 'true');
        tabLiquido.classList.remove('active');
        tabLiquido.setAttribute('aria-selected', 'false');
        panelBruto.hidden = false;
        panelLiquido.hidden = true;
        resetResultados();
        document.getElementById('bh-bruto').focus();
      });
    }

    if (tabLiquido) {
      tabLiquido.addEventListener('click', function () {
        modo = 'liquido';
        tabLiquido.classList.add('active');
        tabLiquido.setAttribute('aria-selected', 'true');
        tabBruto.classList.remove('active');
        tabBruto.setAttribute('aria-selected', 'false');
        panelLiquido.hidden = false;
        panelBruto.hidden = true;
        resetResultados();
        document.getElementById('bh-liquido').focus();
      });
    }

    /* Selector de ano */
    var selectAnio = document.getElementById('bh-anio');
    if (selectAnio) {
      selectAnio.addEventListener('change', function () {
        anioActual = parseInt(selectAnio.value, 10);
        actualizarTasaUI();
        recalcular();
      });
    }

    /* Inputs */
    var inputBruto = document.getElementById('bh-bruto');
    var inputLiquido = document.getElementById('bh-liquido');

    if (inputBruto) {
      inputBruto.addEventListener('input', function () {
        recalcular();
      });
    }

    if (inputLiquido) {
      inputLiquido.addEventListener('input', function () {
        recalcular();
      });
    }

    /* Feature 2: Boton copiar resultado */
    var copyBtn = document.getElementById('bh-copy');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var valEl = document.getElementById('bh-val-liquido');
        var val = valEl ? valEl.textContent : '';
        if (!val || val === '--') return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(val).then(function () {
            copyBtn.textContent = 'Copiado!';
            setTimeout(function () { copyBtn.textContent = 'Copiar'; }, 1500);
          }).catch(function () {
            copiarFallback(val, copyBtn);
          });
        } else {
          copiarFallback(val, copyBtn);
        }
      });
    }

    /* Feature 3: Botones montos rapidos — usando for-loop (compatibilidad IE11) */
    var quickBtns = document.querySelectorAll('.boleta-quick__btn');
    for (var i = 0; i < quickBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var monto = parseInt(btn.getAttribute('data-monto'), 10);
          var inputId = modo === 'bruto' ? 'bh-bruto' : 'bh-liquido';
          var input = document.getElementById(inputId);
          if (input) {
            input.value = Fmt.clp(monto, 0);
            recalcular();
          }
        });
      })(quickBtns[i]);
    }

    /* Feature 4: Selector AFP */
    var selectAFP = document.getElementById('bh-afp');
    if (selectAFP) {
      selectAFP.addEventListener('change', function () {
        comisionAFP = parseFloat(selectAFP.value);
        var pctEl = document.getElementById('bh-pct-afp-com');
        if (pctEl) pctEl.textContent = formatPct(comisionAFP * 100);
        recalcular();
      });
    }

    actualizarTasaUI();
  }

  function copiarFallback(val, btn) {
    var ta = document.createElement('textarea');
    ta.value = val;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    btn.textContent = 'Copiado!';
    setTimeout(function () { btn.textContent = 'Copiar'; }, 1500);
  }

  function actualizarTasaUI() {
    var tasa = getTasa(anioActual);
    var pctRetencion = (tasa * 100);
    var pctLiquido = ((1 - tasa) * 100);

    set('bh-pct-retencion', formatPct(pctRetencion));
    set('bh-pct-liquido', formatPct(pctLiquido));
  }

  function recalcular() {
    var tasa = getTasa(anioActual);

    if (modo === 'bruto') {
      var inputBruto = document.getElementById('bh-bruto');
      var bruto = Fmt.parseInput(inputBruto ? inputBruto.value : '');
      calcDesdeBruto(bruto, tasa);
    } else {
      var inputLiquido = document.getElementById('bh-liquido');
      var liquido = Fmt.parseInput(inputLiquido ? inputLiquido.value : '');
      calcDesdeLiquido(liquido, tasa);
    }
  }

  function calcDesdeBruto(bruto, tasa) {
    if (isNaN(bruto) || bruto <= 0) {
      resetResultados();
      return;
    }

    var retencion = Math.round(bruto * tasa);
    var liquido = bruto - retencion;

    set('bh-val-bruto', Fmt.peso(bruto));
    set('bh-val-retencion', '−' + Fmt.peso(retencion));
    set('bh-val-liquido', Fmt.peso(liquido));

    calcDesglose(bruto);
    calcProyeccion(bruto);
  }

  function calcDesdeLiquido(liquido, tasa) {
    if (isNaN(liquido) || liquido <= 0) {
      resetResultados();
      return;
    }

    var bruto = Math.round(liquido / (1 - tasa));
    var retencion = bruto - liquido;

    set('bh-val-bruto', Fmt.peso(bruto));
    set('bh-val-retencion', '−' + Fmt.peso(retencion));
    set('bh-val-liquido', Fmt.peso(liquido));

    calcDesglose(bruto);
    calcProyeccion(bruto);
  }

  function resetResultados() {
    set('bh-val-bruto', '--');
    set('bh-val-retencion', '--');
    set('bh-val-liquido', '--');

    var desglose = document.getElementById('bh-desglose');
    if (desglose) desglose.style.display = 'none';

    var proyeccion = document.getElementById('bh-proyeccion-section');
    if (proyeccion) proyeccion.style.display = 'none';
  }

  /* Feature 4: Desglose de cotizaciones por boleta */
  function calcDesglose(bruto) {
    var desglose = document.getElementById('bh-desglose');
    if (!desglose) return;

    if (isNaN(bruto) || bruto <= 0) {
      desglose.style.display = 'none';
      return;
    }

    desglose.style.display = '';

    var ri = bruto * 0.80; /* renta imponible estimada proporcional */
    /* Nota: para boletas >~$5.7M/mes aplica tope imponible (90 UF). Implementar en v2 con UF de API. */

    var sis    = ri * COT.sis;
    var atep   = ri * COT.atep;
    var sanna  = ri * COT.sanna;
    var salud  = ri * COT.salud;
    var afpOb  = ri * COT.afp_ob;
    var afpCom = ri * comisionAFP;
    var totalCot = sis + atep + sanna + salud + afpOb + afpCom;

    set('bh-val-ri',     Fmt.peso(ri));
    set('bh-val-sis',    '−' + Fmt.peso(sis));
    set('bh-val-atep',   '−' + Fmt.peso(atep));
    set('bh-val-sanna',  '−' + Fmt.peso(sanna));
    set('bh-val-salud',  '−' + Fmt.peso(salud));
    set('bh-val-afp-ob', '−' + Fmt.peso(afpOb));
    set('bh-val-afp-com','−' + Fmt.peso(afpCom));
    set('bh-val-cot-total', Fmt.peso(totalCot));

    var pctTotal = (totalCot / bruto) * 100;
    set('bh-pct-cot-total', formatPct(pctTotal));

    /* Balance: retencion vs cotizaciones */
    var tasa = getTasa(anioActual);
    var retencion = Math.round(bruto * tasa);
    var balance = retencion - totalCot;

    var balanceEl = document.getElementById('bh-balance');
    if (balanceEl) {
      balanceEl.style.display = '';
      /* Usamos innerHTML con datos calculados (numeros), sin input del usuario — sin riesgo XSS */
      if (balance >= 0) {
        balanceEl.className = 'bh-balance bh-balance--superavit';
        balanceEl.innerHTML = 'Tu retención (' + Fmt.peso(retencion) + ') <strong>cubre</strong> las cotizaciones. '
          + 'Saldo estimado a favor en Operación Renta: ' + Fmt.peso(balance);
      } else {
        balanceEl.className = 'bh-balance bh-balance--deficit';
        balanceEl.innerHTML = 'Tu retención (' + Fmt.peso(retencion) + ') <strong>no alcanza</strong> a cubrir las cotizaciones. '
          + 'Deuda estimada en Operación Renta: ' + Fmt.peso(Math.abs(balance))
          + '. Se cobra en abril (Operación Renta).';
      }
    }
  }

  /* Feature 5: Proyeccion anual */
  function calcProyeccion(bruto) {
    var section = document.getElementById('bh-proyeccion-section');
    if (!section) return;

    if (isNaN(bruto) || bruto <= 0) {
      section.style.display = 'none';
      return;
    }

    section.style.display = '';

    var tasa = getTasa(anioActual);
    var brutoAnual = bruto * 12;
    var retencionAnual = Math.round(brutoAnual * tasa);

    /* Renta imponible anual = 80% del bruto anual
       Nota: aplica tope imponible (90 UF * 12) para ingresos altos — v2 con UF de API */
    var riAnual = brutoAnual * 0.80;
    var totalCotAnual = riAnual * (COT.sis + COT.atep + COT.sanna + COT.salud + COT.afp_ob + comisionAFP);

    set('bh-proy-monto',       Fmt.peso(bruto));
    set('bh-proy-bruto',       Fmt.peso(brutoAnual));
    set('bh-proy-retencion',   Fmt.peso(retencionAnual));
    set('bh-proy-cotizaciones',Fmt.peso(totalCotAnual));
    /* Liquido real = bruto - cotizaciones (no bruto - retencion, que es solo mecanismo de cobro) */
    set('bh-proy-liquido',     Fmt.peso(brutoAnual - totalCotAnual));

    var balanceAnual = retencionAnual - totalCotAnual;
    var balEl = document.getElementById('bh-proy-balance');
    if (balEl) {
      balEl.style.display = '';
      if (balanceAnual >= 0) {
        balEl.className = 'bh-balance bh-balance--superavit';
        balEl.textContent = 'Saldo estimado a favor en Operación Renta: ' + Fmt.peso(balanceAnual)
          + ' (se devuelve o compensa impuestos)';
      } else {
        balEl.className = 'bh-balance bh-balance--deficit';
        balEl.textContent = 'Deuda estimada en Operación Renta: ' + Fmt.peso(Math.abs(balanceAnual))
          + ' (se descuenta de tu devolución de impuestos)';
      }
    }
  }

  function formatPct(n) {
    return n.toFixed(2).replace('.', ',') + '%';
  }

  function set(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  return { init: init };
})();

