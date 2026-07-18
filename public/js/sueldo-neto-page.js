/* sueldo-neto-page.js — Calculadora de sueldo liquido (dolaruf.cl/sueldo-neto.html)
   Descuentos AFP, salud, cesantia e impuesto segunda categoria */

document.addEventListener('DOMContentLoaded', function () {
  Theme.init();
  Ads.init();
  Analytics.init('G-XXXXXXXXXX');
  SueldoNetoPage.init();
});

var SueldoNetoPage = (function () {
  /* Tasas legales — se sobreescriben con valores de /api/config si están disponibles.
     Fuente oficial: Superintendencia de Pensiones + Fonasa */
  var TASA_AFP = 0.10;
  var TASA_SALUD = 0.07;
  var TASA_CESANTIA_INDEF = 0.006;
  var TOPE_IMPONIBLE = 90.0; /* UF — actualizar cada 1° enero desde SP. 2026: 90.0 UF (era 87.8 en 2025) */
  var TOPE_CESANTIA = 135.2; /* UF — tope imponible AFC (seguro cesantía). 2026: 135,2 UF definitivo
                                desde remuneraciones de febrero (AFC/SP, verificado 2026-07-16) */

  /* Tramos IUSC expresados en UTM mensual — Art. 43 N°1 LIR (texto Ley 21.210).
     Verificado contra tabla SII julio 2026 (sii.cl/valores_y_fechas/impuesto_2da_categoria):
     rebajas exactas 0,54/1,74/4,49/11,14/17,80/23,32/38,82 UTM y tramos superiores
     120–310 UTM (35%) y >310 UTM (40%). Verificado 2026-07-16. */
  var TRAMOS = [
    { desde: 0,    hasta: 13.5, tasa: 0.00,  rebaja: 0.00 },
    { desde: 13.5, hasta: 30,   tasa: 0.04,  rebaja: 0.54 },
    { desde: 30,   hasta: 50,   tasa: 0.08,  rebaja: 1.74 },
    { desde: 50,   hasta: 70,   tasa: 0.135, rebaja: 4.49 },
    { desde: 70,   hasta: 90,   tasa: 0.23,  rebaja: 11.14 },
    { desde: 90,   hasta: 120,  tasa: 0.304, rebaja: 17.80 },
    { desde: 120,  hasta: 310,  tasa: 0.35,  rebaja: 23.32 },
    { desde: 310,  hasta: Infinity, tasa: 0.40, rebaja: 38.82 }
  ];

  var utmValor = null;
  var ufValorGlobal = null;

  function init() {
    /* Fetch datos y config en paralelo para tasas dinamicas */
    Promise.all([
      API.get('/api/data'),
      API.get('/api/config', 60 * 60 * 1000).catch(function () { return {}; })
    ]).then(function (results) {
      var d   = results[0];
      var cfg = results[1] || {};

      /* Actualizar tasas desde config del Sheet si disponibles */
      if (typeof cfg.afp_rate      === 'number') TASA_AFP           = cfg.afp_rate;
      if (typeof cfg.salud_rate    === 'number') TASA_SALUD         = cfg.salud_rate;
      if (typeof cfg.cesantia_rate === 'number') TASA_CESANTIA_INDEF = cfg.cesantia_rate;
      if (typeof cfg.tope_imponible_uf === 'number') TOPE_IMPONIBLE = cfg.tope_imponible_uf;
      if (typeof cfg.tope_cesantia_uf === 'number') TOPE_CESANTIA = cfg.tope_cesantia_uf;

      if (d.utm) utmValor = d.utm.valor;
      if (d.uf) ufValorGlobal = d.uf.valor;
      if (d.sueldo_minimo) renderMinimo(d.sueldo_minimo, d.utm, cfg.sueldo_minimo_proximo);

      var utmRefEl = document.getElementById('utm-ref');
      if (utmRefEl && d.utm) {
        utmRefEl.textContent = 'UTM: ' + Fmt.peso(d.utm.valor);
      }

      initAPV(utmValor);
    })
    .catch(function () {
      /* continua sin datos de API - calculadora sigue siendo funcional con tramos fijos */
      initAPV(null);
    });

    var input = document.getElementById('sn-bruto');
    if (input) {
      input.addEventListener('input', function () {
        calcSueldoNeto(Fmt.parseInput(input.value));
      });
    }
  }



  function renderMinimo(sueldo, utm, proximo) {
    var brutoEl = document.getElementById('sn-minimo-bruto');
    var netoEl = document.getElementById('sn-minimo-neto');
    var fechaEl = document.getElementById('sn-minimo-fecha');
    var faqBrutoEl = document.getElementById('sn-faq-bruto');
    var faqNetoEl = document.getElementById('sn-faq-neto');

    var bruto = sueldo.valor;
    var resultado = calcDescuentos(bruto, utm ? utm.valor : null);

    if (brutoEl) brutoEl.textContent = Fmt.peso(bruto);
    if (netoEl) netoEl.textContent = Fmt.peso(resultado.neto);
    if (fechaEl && sueldo.fecha) {
      /* V8: mes/anio por split del string — new Date("2026-05-01") interpreta
         UTC y en Chile mostraba el mes anterior ("abril"/"junio" errados) */
      var mesesL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
      var pf = String(sueldo.fecha).slice(0, 10).split('-');
      var mesL = mesesL[parseInt(pf[1], 10) - 1];
      if (mesL) {
        fechaEl.textContent = 'Vigente desde ' + mesL + ' de ' + pf[0];
      }
    }
    if (faqBrutoEl) faqBrutoEl.textContent = Fmt.peso(bruto);
    if (faqNetoEl) faqNetoEl.textContent = Fmt.peso(resultado.neto);
    var proximoEl = document.getElementById('sn-proximo-reajuste');
    if (proximoEl && proximo) {
      proximoEl.textContent = 'Próx. reajuste: ' + proximo;
      proximoEl.style.display = '';
    }

    /* Item 2: Equivalencias cruzadas */
    var ufEquiv = document.getElementById('sn-equiv-uf');
    if (ufEquiv && ufValorGlobal && ufValorGlobal > 0) {
      ufEquiv.textContent = Fmt.clp(sueldo.valor / ufValorGlobal, 2) + ' UF';
    }
    var topeEl = document.getElementById('sn-equiv-tope');
    if (topeEl && ufValorGlobal && ufValorGlobal > 0) {
      topeEl.textContent = Fmt.peso(TOPE_IMPONIBLE * ufValorGlobal);
    }

    /* Pre-llenar calculadora con sueldo minimo */
    var input = document.getElementById('sn-bruto');
    if (input) {
      input.placeholder = 'Ej: ' + Fmt.clp(bruto, 0) + ' (mínimo 2026)';
    }
  }

  function calcDescuentos(bruto, utm) {
    if (isNaN(bruto) || bruto <= 0) {
      return { afp: 0, salud: 0, cesantia: 0, renta: 0, neto: 0, pctRenta: 0, pctTotal: 0,
               base: 0, rebajaCLP: 0, topeAplicado: false };
    }

    /* Topes imponibles (en UF): AFP/salud 90 UF; AFC (cesantía) 135,2 UF.
       Si no hay valor UF disponible, se calcula sin tope (sueldos < ~$3,7M no cambian). */
    var uf = ufValorGlobal;
    var impPrev = (uf && uf > 0) ? Math.min(bruto, TOPE_IMPONIBLE * uf) : bruto;
    var impCes  = (uf && uf > 0) ? Math.min(bruto, TOPE_CESANTIA * uf) : bruto;

    var afp = impPrev * TASA_AFP;
    var salud = impPrev * TASA_SALUD;
    var cesantia = impCes * TASA_CESANTIA_INDEF;
    var topeAplicado = impPrev < bruto;

    /* Base tributable IUSC = bruto − cotizaciones previsionales del trabajador
       (AFP + salud + cesantía), Art. 42 N°1 LIR — verificado 2026-07-16 */
    var rentaImponible = bruto - afp - salud - cesantia;

    /* Calcular IUSC en UTM */
    var renta = 0;
    var pctRenta = 0;
    var rebajaCLP = 0;
    if (utm && utm > 0) {
      var rentaUTM = rentaImponible / utm;
      for (var i = 0; i < TRAMOS.length; i++) {
        var t = TRAMOS[i];
        if (rentaUTM > t.desde && rentaUTM <= t.hasta) {
          rebajaCLP = t.rebaja * utm;
          renta = (rentaImponible * t.tasa) - rebajaCLP;
          pctRenta = t.tasa;
          break;
        }
      }
      if (renta < 0) renta = 0;
    }

    var totalDesc = afp + salud + cesantia + renta;
    var neto = bruto - totalDesc;
    var pctTotal = bruto > 0 ? ((totalDesc / bruto) * 100) : 0;

    return { afp: afp, salud: salud, cesantia: cesantia, renta: renta,
             neto: neto, pctRenta: pctRenta, pctTotal: pctTotal,
             base: rentaImponible, rebajaCLP: rebajaCLP, topeAplicado: topeAplicado };
  }

  function calcSueldoNeto(bruto) {
    var r = calcDescuentos(bruto, utmValor);

    function set(id, val) {
      var el = document.getElementById(id);
      if (el) el.textContent = val;
    }

    var notaIusc = document.getElementById('sn-nota-iusc');
    var notaTope = document.getElementById('sn-nota-tope');

    if (isNaN(bruto) || bruto <= 0) {
      set('sn-val-bruto', '--');
      set('sn-val-afp', '--');
      set('sn-val-salud', '--');
      set('sn-val-cesantia', '--');
      set('sn-val-renta', '--');
      set('sn-val-neto', '--');
      set('sn-pct-renta', '0,0%');
      set('sn-pct-total', '--');
      if (notaIusc) notaIusc.hidden = true;
      if (notaTope) notaTope.hidden = true;
      return;
    }

    set('sn-val-bruto', Fmt.peso(bruto));
    set('sn-val-afp', '−' + Fmt.peso(r.afp));
    set('sn-val-salud', '−' + Fmt.peso(r.salud));
    set('sn-val-cesantia', '−' + Fmt.peso(r.cesantia));
    set('sn-val-renta', r.renta > 0 ? '−' + Fmt.peso(r.renta) : '$0');
    set('sn-val-neto', Fmt.peso(r.neto));
    set('sn-pct-renta', Fmt.clp(r.pctRenta * 100, 1) + '%');
    /* % del bruto que queda liquido (coherente con la fila; antes mostraba el
       % de descuentos junto al monto liquido, lectura ambigua) */
    set('sn-pct-total', Fmt.clp(100 - r.pctTotal, 1) + '%');

    /* Nota explicativa del IUSC: cómo se llega al monto (base × tasa − rebaja) */
    if (notaIusc) {
      if (r.renta > 0) {
        notaIusc.textContent = 'Impuesto: base tributable ' + Fmt.peso(r.base)
          + ' (bruto − AFP − salud − cesantía) × ' + Fmt.clp(r.pctRenta * 100, 1)
          + '% − ' + Fmt.peso(r.rebajaCLP) + ' de rebaja (tabla SII vigente) = ' + Fmt.peso(r.renta) + '.';
        notaIusc.hidden = false;
      } else {
        notaIusc.hidden = true;
      }
    }
    /* Nota de tope imponible cuando el bruto lo supera */
    if (notaTope) {
      if (r.topeAplicado && ufValorGlobal) {
        notaTope.textContent = 'Tu sueldo supera el tope imponible: AFP y salud se calculan sobre '
          + Fmt.peso(TOPE_IMPONIBLE * ufValorGlobal) + ' (' + Fmt.clp(TOPE_IMPONIBLE, 0)
          + ' UF) y la cesantía sobre un máximo de ' + Fmt.clp(TOPE_CESANTIA, 1) + ' UF.';
        notaTope.hidden = false;
      } else {
        notaTope.hidden = true;
      }
    }
  }

  /* =========================================================
     APV — Ahorro Previsional Voluntario
     Regimen A: bonificacion estatal 15% (tope 6 UTM/anio)
     Regimen B: rebaja base imponible (tope 50 UF/mes ~ 600 UF/anio)
     ========================================================= */
  function initAPV(utmVal) {
    var tabA = document.getElementById('apv-tab-a');
    var tabB = document.getElementById('apv-tab-b');
    var descEl = document.getElementById('apv-desc');
    var sueldoInput = document.getElementById('apv-sueldo');
    var montoInput = document.getElementById('apv-monto');
    if (!sueldoInput || !montoInput) return;

    var regimen = 'A';

    var DESC_A = '<strong>Régimen A:</strong> El Estado te bonifica el 15% de tu ahorro (tope 6 UTM/año). Ideal si pagas poco o nada de impuestos.';
    var DESC_B = '<strong>Régimen B:</strong> El APV se descuenta de tu base tributable, reduciendo tu impuesto a la renta. Ideal si estás en tramos altos (8%+).';

    function setRegimen(r) {
      regimen = r;
      if (tabA) tabA.classList.toggle('active', r === 'A');
      if (tabB) tabB.classList.toggle('active', r === 'B');
      if (descEl) descEl.innerHTML = r === 'A' ? DESC_A : DESC_B;
      recalcAPV();
    }

    if (tabA) tabA.addEventListener('click', function () { setRegimen('A'); });
    if (tabB) tabB.addEventListener('click', function () { setRegimen('B'); });
    sueldoInput.addEventListener('input', recalcAPV);
    montoInput.addEventListener('input', recalcAPV);

    function recalcAPV() {
      var bruto = Fmt.parseInput(sueldoInput.value);
      var aporte = Fmt.parseInput(montoInput.value);
      var benefMesEl = document.getElementById('apv-beneficio-mes');
      var benefAnioEl = document.getElementById('apv-beneficio-anio');
      var detalleEl = document.getElementById('apv-detalle');
      var detalleLabelEl = document.getElementById('apv-detalle-label');

      if (isNaN(bruto) || bruto <= 0 || isNaN(aporte) || aporte <= 0) {
        if (benefMesEl) benefMesEl.textContent = '--';
        if (benefAnioEl) benefAnioEl.textContent = '--';
        if (detalleEl) detalleEl.textContent = '--';
        return;
      }

      if (regimen === 'A') {
        /* Regimen A: 15% del aporte, tope 6 UTM/anio */
        var bonifMes = aporte * 0.15;
        var bonifAnio = bonifMes * 12;
        var topeAnio = utmVal ? utmVal * 6 : 420000; /* ~6 UTM */
        if (bonifAnio > topeAnio) bonifAnio = topeAnio;
        var bonifMesEfectiva = bonifAnio / 12;

        if (benefMesEl) benefMesEl.textContent = Fmt.peso(bonifMesEfectiva);
        if (benefAnioEl) benefAnioEl.textContent = Fmt.peso(bonifAnio);
        if (detalleLabelEl) detalleLabelEl.textContent = 'Bonificación estatal';
        if (detalleEl) {
          detalleEl.textContent = '15% de ' + Fmt.peso(aporte) + '/mes'
            + (bonifMes * 12 > topeAnio ? ' (con tope 6 UTM)' : '');
        }
      } else {
        /* Regimen B: rebaja base imponible -> ahorro en impuesto.
           Misma base tributable que la calculadora principal (con topes y cesantía) */
        var rentaSin = calcDescuentos(bruto, utmVal).base;
        var rentaCon = rentaSin - aporte;
        if (rentaCon < 0) rentaCon = 0;

        var impSin = calcImpuesto(rentaSin, utmVal);
        var impCon = calcImpuesto(rentaCon, utmVal);
        var ahorro = impSin - impCon;
        if (ahorro < 0) ahorro = 0;

        if (benefMesEl) benefMesEl.textContent = Fmt.peso(ahorro);
        if (benefAnioEl) benefAnioEl.textContent = Fmt.peso(ahorro * 12);
        if (detalleLabelEl) detalleLabelEl.textContent = 'Impuesto sin/con APV';
        if (detalleEl) {
          detalleEl.textContent = Fmt.peso(impSin) + ' → ' + Fmt.peso(impCon);
        }
      }
    }
  }

  /* Calcula IUSC dado renta imponible y valor UTM */
  function calcImpuesto(renta, utm) {
    if (!utm || utm <= 0 || renta <= 0) return 0;
    var rentaUTM = renta / utm;
    for (var i = 0; i < TRAMOS.length; i++) {
      var t = TRAMOS[i];
      if (rentaUTM > t.desde && rentaUTM <= t.hasta) {
        var imp = (renta * t.tasa) - (t.rebaja * utm);
        return imp > 0 ? imp : 0;
      }
    }
    return 0;
  }

  return { init: init };
})();

