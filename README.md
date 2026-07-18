# dolaruf.cl

Indicadores económicos de Chile e infraestructura del comparador de dólar en tiempo real: **[dolaruf.cl](https://dolaruf.cl)**.

- **UF, UTM, dólar observado, euro, IPC y sueldo mínimo**, actualizados automáticamente desde fuentes oficiales (Banco Central de Chile, SII, CMF, mindicador.cl).
- **Comparador de dólar**: precios reales y verificables de casas de cambio físicas, plataformas digitales y estimados bancarios, con validación de plausibilidad contra la referencia interbancaria intradía y timestamp honesto por fuente.
- Calculadoras: UF↔CLP, sueldo líquido (IUSC por tramos), hipoteca en UF, poder adquisitivo por IPC.

## Arquitectura

```
Cloudflare Worker (cron cada 4h)      workers/cron-indicadores/
  → consulta fuentes oficiales y casas de cambio
  → valida (rangos, frescura, direccionalidad intradía)
  → escribe Cloudflare KV

GitHub Actions (Playwright, L-V)      .github/workflows/casas-browser.yml
  → casas que solo publican precios con render JS
  → escribe KV casas_browser; el Worker la fusiona con gate de frescura

Cloudflare Pages                       public/ + functions/
  → sitio estático vanilla HTML/CSS/JS (cero frameworks, cero bundlers)
  → Pages Functions: /api/data, /api/health, /api/config, sitemap, SSR de valores
```

Principios del comparador: ninguna fila sin timestamp real; venta nunca bajo el interbancario ni compra sobre él (validación direccional); las fuentes sin precio verificable se eliminan, no se inventan. Scraping con User-Agent identificado (`dolarufBot/1.0`), respetando robots.txt, sin bypass de WAF ni captcha.

## Desarrollo local

```bash
npm run dev        # wrangler pages dev public (sitio + functions)
npm run build      # build + verificación
# Worker:
cd workers/cron-indicadores && npx wrangler dev
```

Sin dependencias npm: las librerías (Chart.js) se cargan por CDN con SRI. Los secretos van en Cloudflare (Worker secrets / Pages env) y GitHub Actions secrets — nunca en el código.

## Reportar problemas

¿Un precio del comparador no coincide con la pizarra real de la casa de cambio, o un indicador se ve desactualizado? Abre un [issue](../../issues) con la fuente, el valor esperado y la hora — el timestamp de cada fila indica de cuándo es el dato.

## Seguridad

Si encuentras una vulnerabilidad, por favor repórtala por la pestaña **Security** de este repositorio (private vulnerability reporting) en lugar de un issue público.

## Licencia

[PolyForm Noncommercial 1.0.0](LICENSE.md) — el código es visible y puedes usarlo con fines no comerciales; cualquier uso comercial (incluido operar un sitio monetizado con este código) requiere permiso.
