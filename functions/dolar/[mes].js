/* functions/dolar/[mes].js — pagina programatica mensual: /dolar/junio-2026
   Captura el patron de busqueda "dolar [mes] 2026" detectado en Search Console. */

import { renderMesCambio } from '../_lib/indicador.js';

export async function onRequestGet(context) {
  return renderMesCambio(context, {
    nombre: 'Dólar',
    kvKey: 'dolar',
    base: '/dolar',
    queEs: 'dólar observado'
  });
}
