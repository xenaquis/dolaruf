/* fmt.js — Formateo de numeros estilo chileno (compartido)
   Cargado antes de cada page JS via <script defer> */

var Fmt = (function () {
  /* 38195.80 -> "38.195,80" */
  function clp(n, decimals) {
    if (n == null || isNaN(n)) return '--';
    var d = decimals != null ? decimals : 0;
    var parts = Number(n).toFixed(d).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return parts.join(',');
  }

  /* Formato para UF/UTM con 2 decimales: 38.195,80 */
  function uf(n) {
    return clp(n, 2);
  }

  /* Formato moneda: $38.195 */
  function peso(n) {
    if (n == null || isNaN(n)) return '--';
    return '$' + clp(Math.round(n), 0);
  }

  /* Formato porcentaje: +0,50% */
  function pct(n) {
    if (n == null || isNaN(n)) return '--';
    var sign = n > 0 ? '+' : '';
    return sign + clp(n, 2) + '%';
  }

  /* Parse input chileno: "38.195,80" -> 38195.80 */
  function parseInput(str) {
    if (!str) return NaN;
    var cleaned = str.replace(/\./g, '').replace(',', '.');
    return parseFloat(cleaned);
  }

  /* Format input as-you-type for CLP */
  function formatInputCLP(str) {
    var num = parseInput(str);
    if (isNaN(num)) return str;
    return clp(num, 0);
  }

  /* "YYYY-MM-DD" (o ISO con hora) -> Date LOCAL a medianoche de ese dia.
     NUNCA new Date("YYYY-MM-DD"): interpreta UTC y en Chile (UTC-4)
     resta un dia al mostrarlo con getters locales (bug V2). */
  function parseFecha(str) {
    var p = String(str == null ? '' : str).slice(0, 10).split('-');
    var y = parseInt(p[0], 10), m = parseInt(p[1], 10), d = parseInt(p[2], 10);
    if (p.length !== 3 || isNaN(y) || isNaN(m) || isNaN(d)) return new Date(NaN);
    return new Date(y, m - 1, d);
  }

  /* Date -> "YYYY-MM-DD" en hora LOCAL. toISOString() usa UTC y en la
     noche chilena (21:00 = 01:00Z del dia siguiente) adelanta un dia. */
  function fechaISO(date) {
    var d = date || new Date();
    var mm = (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
    var dd = (d.getDate() < 10 ? '0' : '') + d.getDate();
    return d.getFullYear() + '-' + mm + '-' + dd;
  }

  return { clp: clp, uf: uf, peso: peso, pct: pct, parseInput: parseInput, formatInputCLP: formatInputCLP,
           parseFecha: parseFecha, fechaISO: fechaISO };
})();
