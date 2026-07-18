/**
 * scrape.mjs — Pipeline browser v1.6 (Fase 24, absorbe BROW-01..05 de Phase 14)
 *
 * Scrapea casas de cambio JS-rendered (hoy: moreexchange.cl) con Playwright
 * desde GitHub Actions y escribe el resultado en un archivo JSON que el step
 * siguiente sube a KV `casas_browser` vía wrangler.
 *
 * Salida (casas-browser.json):
 *   { scraped_at: ISO, fuentes: [{ id, compra, venta, url, price_ts }] }
 *
 * Reglas:
 *  - BROW-03: smoke test previo con fetch simple — si HTTP != 200 o el HTML
 *    trae un challenge de Cloudflare ("Just a moment", cf-chl), ABORTA con
 *    exit 78 (neutral) y NO escribe el archivo → el workflow no toca KV.
 *  - Validación local: compra<venta + direccional vs cl.dolarapi.com en vivo
 *    (venta ≥ interb×0,995, compra ≤ interb×1,005 — mismas bandas del Worker).
 *  - UA dolarufBot/1.0; sin bypass de WAF/captcha (Ley 21.459).
 *
 * Uso: node scrape.mjs   (requiere `playwright` resoluble — el workflow lo
 * instala en un dir temporal y copia este script ahí)
 */
import fs from 'node:fs';
import { chromium } from 'playwright';

const UA = 'dolarufBot/1.0 (+https://dolaruf.cl/bot)';
const PAGE_URL = 'https://www.moreexchange.cl/tipo-de-cambio-de-divisas-more-exchange';
const OUT = 'casas-browser.json';

function abort(msg, code = 1) {
  console.error('ABORT: ' + msg);
  process.exit(code);
}

// ── 1. Smoke test (BROW-03): challenge de Cloudflare → no escribir KV ────────
const smoke = await fetch(PAGE_URL, { headers: { 'User-Agent': UA } }).catch(e => null);
if (!smoke) abort('smoke test: sin respuesta de ' + PAGE_URL, 78);
if (smoke.status !== 200) abort('smoke test: HTTP ' + smoke.status, 78);
const smokeHtml = await smoke.text();
if (/just a moment|cf-chl|challenge-platform|__cf_chl/i.test(smokeHtml)) {
  abort('smoke test: challenge Cloudflare detectado — IP del runner bloqueada', 78);
}
console.log('smoke test OK (HTTP 200, sin challenge)');

// ── 2. Referencia intradía (mismas bandas que el Worker) ─────────────────────
let ref = null;
try {
  const r = await fetch('https://cl.dolarapi.com/v1/cotizaciones/usd', { headers: { 'User-Agent': UA } });
  if (r.ok) {
    const d = await r.json();
    if (typeof d.compra === 'number' && typeof d.venta === 'number') {
      ref = (d.compra + d.venta) / 2;
    }
  }
} catch { /* ref queda null → se valida solo compra<venta */ }
console.log('referencia intradía: ' + (ref ?? 'no disponible'));

// ── 3. Playwright: extraer fila USD del DOM renderizado ──────────────────────
const browser = await chromium.launch();
const ctx = await browser.newContext({ userAgent: UA });
const page = await ctx.newPage();
await page.goto(PAGE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
// La tabla se llena vía Formidable/AJAX — esperar a que la fila USD tenga números
await page.waitForFunction(() => {
  const rows = Array.from(document.querySelectorAll('tr'));
  return rows.some(tr => /USD/.test(tr.textContent) && /\$?\s*9\d{2}/.test(tr.textContent));
}, { timeout: 30000 });

const usd = await page.evaluate(() => {
  const rows = Array.from(document.querySelectorAll('tr'));
  const tr = rows.find(tr => /^\s*USD\b/.test(tr.textContent.trim()));
  if (!tr) return null;
  const tds = Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim());
  return tds;
});
await browser.close();

if (!usd || usd.length < 3) abort('fila USD no encontrada en el DOM renderizado: ' + JSON.stringify(usd));
const num = s => parseFloat(String(s).replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.'));
// celdas: [divisa, compra, venta]
const compra = num(usd[1]);
const venta = num(usd[2]);
console.log('moreexchange DOM: compra=' + compra + ' venta=' + venta);

// ── 4. Validación local ──────────────────────────────────────────────────────
if (!isFinite(compra) || !isFinite(venta) || compra <= 0 || venta <= 0) abort('valores no numéricos');
if (compra >= venta) abort('compra >= venta (' + compra + '/' + venta + ')');
if (ref) {
  if (venta < ref * 0.995) abort('venta bajo interbancario (' + venta + ' < ' + (ref * 0.995).toFixed(2) + ')');
  if (venta > ref * 1.06) abort('venta sobre banda (+6%)');
  if (compra > ref * 1.005) abort('compra sobre interbancario');
  if (compra < ref * 0.94) abort('compra bajo banda (−6%)');
}

// ── 5. Escribir salida para el step de KV ────────────────────────────────────
const scraped_at = new Date().toISOString();
const out = {
  scraped_at,
  fuentes: [{
    id: 'moreexchange',
    compra,
    venta,
    url: PAGE_URL,
    price_ts: scraped_at
  }]
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log('OK → ' + OUT + ': ' + JSON.stringify(out));
