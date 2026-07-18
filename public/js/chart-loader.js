/* chart-loader.js — Carga lazy de Chart.js desde CDN
   Copiar a public/js/ cuando el sitio necesite gráficos.
   Uso: ChartLoader.load().then(Chart => new Chart(...)) */
var ChartLoader = (function () {
  /* Version pinneada + SRI: el hash vale solo para esta version exacta.
     Para subir de version: curl <url> | openssl dgst -sha384 -binary | openssl base64 -A */
  var CHART_CDN = 'https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js';
  var CHART_SRI = 'sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe+6DChMTBJemed7ZnvJ';
  var promise = null;

  function load() {
    if (window.Chart) return Promise.resolve(window.Chart);
    if (promise) return promise;

    promise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = CHART_CDN;
      s.integrity = CHART_SRI;
      s.crossOrigin = 'anonymous';
      s.async = true;
      s.onload = function () { resolve(window.Chart); };
      s.onerror = function () { reject(new Error('Failed to load Chart.js')); };
      document.head.appendChild(s);
    });

    return promise;
  }

  /* Espera a que el canvas este cerca del viewport antes de cargar Chart.js.
     Los graficos van bajo el fold: esto saca ~700ms de scripting (chart.umd)
     de la ventana de carga (TBT/INP) sin cambiar nada visible. */
  function whenVisible(el) {
    if (!('IntersectionObserver' in window)) return Promise.resolve();
    return new Promise(function (resolve) {
      var io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) { io.disconnect(); resolve(); }
      }, { rootMargin: '400px' });
      io.observe(el);
    });
  }

  /* Crear un line chart simple (sparkline o full) */
  function createLine(canvasId, labels, data, opts) {
    var el = document.getElementById(canvasId);
    if (!el) return Promise.resolve(null);
    return whenVisible(el).then(load).then(function (Chart) {
      var ctx = document.getElementById(canvasId);
      if (!ctx) return null;

      var defaults = {
        color: getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim() || '#1a73e8',
        fill: true,
        tension: 0.3
      };
      var o = Object.assign({}, defaults, opts || {});

      return new Chart(ctx, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [{
            data: data,
            borderColor: o.color,
            backgroundColor: o.color + '20',
            fill: o.fill,
            tension: o.tension,
            pointRadius: labels.length > 30 ? 0 : 3,
            borderWidth: 2
          }]
        },
        options: {
          responsive: true,
          plugins: { legend: { display: false } },
          scales: {
            x: { display: labels.length <= 30, grid: { display: false } },
            y: { display: true, grid: { color: '#e5e7eb' } }
          }
        }
      });
    });
  }

  /* Como load(), pero espera a que el canvas este cerca del viewport. */
  function loadWhenVisible(canvasId) {
    var el = document.getElementById(canvasId);
    if (!el) return load();
    return whenVisible(el).then(load);
  }

  return { load: load, loadWhenVisible: loadWhenVisible, createLine: createLine };
})();
