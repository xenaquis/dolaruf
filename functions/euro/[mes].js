/* functions/euro/[mes].js — pagina programatica mensual: /euro/junio-2026 */

import { renderMesCambio } from '../_lib/indicador.js';

export async function onRequestGet(context) {
  return renderMesCambio(context, {
    nombre: 'Euro',
    kvKey: 'euro',
    base: '/euro',
    queEs: 'euro observado'
  });
}
