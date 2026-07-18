/* api.js — Fetch wrapper con cache en memoria + retry
   Solo para arquetipo C (sitios dinámicos con Worker).
   Uso: API.get('/api/data').then(d => ...) */
var API = (function () {
  var cache = {};
  var DEFAULT_TTL = 5 * 60 * 1000; // 5 min

  function get(endpoint, ttlMs) {
    var ttl = ttlMs || DEFAULT_TTL;
    var key = endpoint;
    var cached = cache[key];

    if (cached && Date.now() - cached.ts < ttl) {
      return Promise.resolve(cached.data);
    }

    return fetch(endpoint)
      .then(function (res) {
        if (!res.ok) throw new Error('API ' + res.status);
        return res.json();
      })
      .then(function (data) {
        cache[key] = { data: data, ts: Date.now() };
        return data;
      })
      .catch(function (err) {
        // Servir stale si hay cache expirado
        if (cached) return cached.data;
        throw err;
      });
  }

  function clearCache() {
    cache = {};
  }

  return { get: get, clearCache: clearCache };
})();

/* DataAge — antiguedad del dato + banner de aviso (VER-02/VER-03)
   Evalua `fecha` (fecha del dato) y `stale` (flag del Worker) que llegan en
   el JSON de /api/data. Umbrales: uf 26h; dolar/euro 26h habil desde el fin
   del dia del dato (72h si el dato es de un viernes — cubre fin de semana);
   utm/ipc 40 dias. Uso: DataAge.check('uf', d.uf) en cada pagina;
   DataAge.checkAll(d, ['uf','dolar',...]) en la homepage (banner combinado). */
var DataAge = (function () {
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
               'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var LABELS = { uf: 'UF', dolar: 'Dólar', euro: 'Euro', utm: 'UTM', ipc: 'IPC' };

  /* "YYYY-MM-DD..." -> Date LOCAL a medianoche, partiendo el string.
     NUNCA new Date("YYYY-MM-DD"): interpreta UTC y resta un dia en Chile. */
  function parseFecha(iso) {
    if (!iso) return null;
    var p = String(iso).slice(0, 10).split('-');
    if (p.length !== 3) return null;
    var y = parseInt(p[0], 10), m = parseInt(p[1], 10), d = parseInt(p[2], 10);
    if (isNaN(y) || isNaN(m) || isNaN(d) || m < 1 || m > 12) return null;
    return new Date(y, m - 1, d);
  }

  /* "2026-07-15" -> "15 de julio de 2026" (formato chileno) */
  function fechaLarga(iso) {
    var p = String(iso).slice(0, 10).split('-');
    if (p.length !== 3) return String(iso);
    var mes = MESES[parseInt(p[1], 10) - 1];
    if (!mes) return String(iso);
    return parseInt(p[2], 10) + ' de ' + mes + ' de ' + p[0];
  }

  /* "2025-12-01" -> "diciembre de 2025" (indicadores mensuales) */
  function mesAnio(iso) {
    var p = String(iso).slice(0, 10).split('-');
    if (p.length !== 3) return String(iso);
    var mes = MESES[parseInt(p[1], 10) - 1];
    if (!mes) return String(iso);
    return mes + ' de ' + p[0];
  }

  function isStale(key, ind) {
    if (!ind) return false;
    if (ind.stale === true) return true;
    var f = parseFecha(ind.fecha);
    if (!f) return false;
    var now = Date.now();
    if (key === 'utm' || key === 'ipc') {
      return (now - f.getTime()) / 86400000 > 40;
    }
    if (key === 'dolar' || key === 'euro') {
      var finDia = f.getTime() + 86400000; /* fin del dia del dato */
      var limiteH = f.getDay() === 5 ? 72 : 26; /* viernes -> lunes: 72h */
      return (now - finDia) / 3600000 > limiteH;
    }
    /* uf (y por defecto): 26h desde la medianoche de la fecha del dato */
    return (now - f.getTime()) / 3600000 > 26;
  }

  function fechaTexto(key, iso) {
    return (key === 'utm' || key === 'ipc') ? mesAnio(iso) : fechaLarga(iso);
  }

  function mensaje(key, ind) {
    if (!ind.fecha) {
      return '⚠ Este dato puede estar desactualizado. La fuente oficial no ha publicado un valor más reciente.';
    }
    /* diario: "es del 15 de julio de 2026" · mensual: "es de diciembre de 2025" */
    var prep = (key === 'utm' || key === 'ipc') ? 'de ' : 'del ';
    return '⚠ Este dato es ' + prep + fechaTexto(key, ind.fecha) +
      '. La fuente oficial no ha publicado un valor más reciente.';
  }

  function insertBanner(id, text) {
    var el = document.getElementById(id);
    if (el) { el.textContent = text; return; }
    var div = document.createElement('div');
    div.id = id;
    div.className = 'callout callout--warning data-stale-banner';
    div.setAttribute('role', 'status');
    div.textContent = text;
    var main = document.querySelector('main .container') || document.querySelector('main') || document.body;
    var h1 = main.querySelector('h1');
    if (h1 && h1.parentNode === main) {
      main.insertBefore(div, h1.nextSibling);
    } else {
      main.insertBefore(div, main.firstChild);
    }
  }

  /* V5: fila del comparador dolar_casas con precio viejo.
     Timestamp honesto = price_ts (declarado por la fuente) || updated (fetch).
     El Worker ya marca ok:false sobre 48h — esto es el cinturon en el front.
     Sin timestamp parseable no se puede afirmar frescura -> se trata como vieja. */
  function filaCasasVieja(f, maxHoras) {
    if (!f) return true;
    var ts = f.price_ts || f.updated;
    if (!ts) return true;
    var t = new Date(ts).getTime();
    if (isNaN(t)) return true;
    return (Date.now() - t) / 3600000 > (maxHoras || 48);
  }

  /* Banner individual (paginas de indicador). Devuelve true si es stale. */
  function check(key, ind) {
    if (!isStale(key, ind)) return false;
    insertBanner('data-stale-' + key, mensaje(key, ind));
    return true;
  }

  /* Banner combinado (homepage): un solo aviso listando lo stale. */
  function checkAll(data, keys) {
    if (!data) return false;
    var partes = [];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], ind = data[k];
      if (ind && isStale(k, ind)) {
        partes.push((LABELS[k] || k) + (ind.fecha ? ' (dato de ' + fechaTexto(k, ind.fecha) + ')' : ''));
      }
    }
    if (!partes.length) return false;
    insertBanner('data-stale-multi',
      '⚠ Sin valor más reciente publicado por la fuente oficial: ' + partes.join(' · ') + '.');
    return true;
  }

  return { check: check, checkAll: checkAll, isStale: isStale, filaCasasVieja: filaCasasVieja,
           fechaLarga: fechaLarga, mesAnio: mesAnio, parseFecha: parseFecha };
})();
