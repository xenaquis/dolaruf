/**
 * Google Apps Script — Config Server para dolaruf.cl
 *
 * Este script convierte una Google Sheet en un endpoint JSON que el
 * Cloudflare Worker lee cada 24 horas para actualizar los valores de
 * configuración del sitio sin necesidad de un deploy de código.
 *
 * ─── SETUP (5 pasos) ────────────────────────────────────────────────────────
 *
 * 1. Abre el Google Sheet vinculado al sitio (el que aparece en config.json)
 *
 * 2. Crea una hoja llamada exactamente "Config" con esta estructura:
 *
 *    A           | B       | C (descripción, no se procesa)
 *    ------------|---------|------------------------------------------
 *    key         | value   | descripcion
 *    hipo_tasa_anual | 4.0 | Tasa hipotecaria referencial % anual UF
 *    hipo_tasa_fecha | 2026 | Año de referencia de la tasa
 *    spread_banco    | 1.045 | Multiplicador venta dólar banco (+4,5%)
 *    spread_casa     | 1.025 | Multiplicador casa de cambio (+2,5%)
 *    spread_digital  | 1.007 | Multiplicador transferencia digital (+0,7%)
 *    afp_rate        | 0.10  | Cotización AFP trabajador
 *    salud_rate      | 0.07  | Descuento salud mínimo (Fonasa)
 *    cesantia_rate   | 0.006 | Seguro cesantía contrato indefinido
 *    tope_imponible_uf | 87.8 | Tope imponible mensual en UF (actualizar cada 1° mes — SII)
 *    ─── Phase 2 (dolar_casas) ─────────────────────────────────────────
 *    afex_compra     | 895   | AFEX — precio compra USD (CLP/USD), actualizar manual 1x/día hábil
 *    afex_venta      | 910   | AFEX — precio venta USD (CLP/USD)
 *    afex_updated    | 2026-04-18 | AFEX — fecha ISO última actualización manual
 *    cambios_chile_compra |  | Cambios Chile — dejar vacío hasta confirmar operatividad (dominio caído)
 *    cambios_chile_venta  |  | Cambios Chile — precio venta USD
 *    cambios_chile_updated |  | Cambios Chile — fecha ISO última actualización
 *    bancos_spread_multiplicador | 1.04 | Multiplicador venta bancos vs observado (default 1.04 = +4%)
 *
 *    ⚠️ La primera fila es cabecera — se ignora al procesar.
 *    ⚠️ Las filas con key vacía o que empiecen con # se ignoran.
 *
 * 3. Abre Apps Script: Extensions → Apps Script
 *    Pega el contenido de este archivo en el editor.
 *
 * 4. Deploy → New deployment → Web app:
 *    - Description: "dolaruf config v1"
 *    - Execute as: Me
 *    - Who has access: Anyone
 *    Copia la URL generada (formato: https://script.google.com/macros/s/XXXXX/exec)
 *
 * 5. En Cloudflare Dashboard:
 *    Workers & Pages → dolaruf-cron → Settings → Variables
 *    Agrega: SHEET_CONFIG_URL = [URL del paso 4]
 *
 * ─── FLUJO AUTOMÁTICO ────────────────────────────────────────────────────────
 *
 * - El Worker lee la URL cada 24 horas y guarda en KV "config" (TTL 30 días)
 * - El frontend llama /api/config que devuelve el KV "config"
 * - Si el Sheet no está disponible, se usan los defaults de /api/config
 * - Para forzar actualización inmediata: GET /trigger?secret=TU_SECRET
 *
 * ─── MANTENIMIENTO ────────────────────────────────────────────────────────────
 *
 * Para cambiar cualquier valor: solo edita la columna B del Sheet.
 * Propaga en máximo 24 horas (o inmediatamente con el trigger manual).
 *
 * Calendario de actualizaciones:
 *   1° enero:   Tramos IUSC en sueldo-neto-page.js (requiere deploy)
 *   1° mes:     tope_imponible_uf (solo actualizar en Sheet)
 *   Trimestral: hipo_tasa_anual, hipo_tasa_fecha (solo actualizar en Sheet)
 *   Mensual:    spread_banco, spread_casa, spread_digital (solo Sheet)
 *   Ad-hoc:     afex_compra/afex_venta/afex_updated (usuario actualiza al cambiar precio)
 *   Ad-hoc:     cambios_chile_* (solo si dominio/negocio vuelve operativo)
 *   Ajustable:  bancos_spread_multiplicador (retocar si spread real observado cambia)
 */

function doGet() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Config');

  if (!sheet) {
    return ContentService
      .createTextOutput(JSON.stringify({ error: 'Hoja "Config" no encontrada en el spreadsheet' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  var data = sheet.getDataRange().getValues();
  var config = {
    _source: 'sheet',
    _updated: new Date().toISOString()
  };

  // Fila 0 es cabecera — empezar desde fila 1
  for (var i = 1; i < data.length; i++) {
    var key = String(data[i][0]).trim();
    var value = data[i][1];

    // Saltar filas vacías o comentadas con #
    if (!key || key.charAt(0) === '#') continue;

    // Convertir a número si es posible, sino dejar como string
    var numVal = Number(value);
    config[key] = (!isNaN(numVal) && value !== '') ? numVal : String(value);
  }

  return ContentService
    .createTextOutput(JSON.stringify(config))
    .setMimeType(ContentService.MimeType.JSON);
}
