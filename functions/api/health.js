/* functions/api/health.js — Estado del sistema dolaruf.cl
   Endpoint público para monitoreo externo (UptimeRobot, Better Uptime, etc.)

   Uso recomendado:
   - UptimeRobot: monitorear https://dolaruf.cl/api/health
     → Alerta si HTTP != 200 O si body contiene "error"
   - Verificar manualmente: curl https://dolaruf.cl/api/health | jq .

   Respuesta:
   {
     "status": "ok"|"warn"|"error",
     "updated": "2026-03-12T10:00:00Z",        ← última ejecución del cron
     "last_success": "2026-03-12T10:00:00Z",   ← última actualización exitosa de datos
     "data_age_hours": 2.5,                    ← horas desde último éxito
     "errors": [],                             ← lista de errores (vacía si ok)
     "indicators": {                           ← estado por indicador
       "uf": true, "utm": true, "dolar": true,
       "euro": true, "ipc": true, "sueldo_minimo": true
     }
   }

   HTTP status:
   - 200: ok o warn (datos disponibles, posiblemente con avisos)
   - 503: error (datos críticos no disponibles o Worker sin correr)
*/

export async function onRequestGet(context) {
  var env = context.env;
  var health = null;

  try {
    health = await env.CACHE_KV.get('health', { type: 'json' });

    if (!health) {
      // No hay health key: intentar inferir desde "latest"
      var latest = await env.CACHE_KV.get('latest', { type: 'json' });
      if (latest && latest.updated) {
        var ageMs = Date.now() - new Date(latest.updated).getTime();
        var ageH = parseFloat((ageMs / (1000 * 3600)).toFixed(1));
        health = {
          status: ageH < 12 ? 'ok' : 'warn',
          updated: latest.updated,
          last_success: latest.updated,
          data_age_hours: ageH,
          errors: ageH >= 12 ? ['Datos con ' + ageH + 'h sin actualizar — revisar Worker'] : [],
          indicators: { uf: true, utm: true, dolar: true, euro: true, ipc: true, sueldo_minimo: true }
        };
      } else {
        health = {
          status: 'error',
          updated: null,
          last_success: null,
          data_age_hours: null,
          errors: ['Sin datos en KV — Worker no ha corrido nunca o KV no está vinculado'],
          indicators: {}
        };
      }
    } else {
      // Recalcular data_age_hours en tiempo real
      if (health.last_success) {
        var ageMs2 = Date.now() - new Date(health.last_success).getTime();
        health.data_age_hours = parseFloat((ageMs2 / (1000 * 3600)).toFixed(1));

        // Degradar status si datos son muy viejos (el cron debió haber corrido ya)
        if (health.data_age_hours > 12 && health.status === 'ok') {
          health.status = 'warn';
          health.errors = health.errors || [];
          health.errors.push('Datos con ' + health.data_age_hours + 'h sin actualizar');
        }
        if (health.data_age_hours > 24) {
          health.status = 'error';
        }
      }
    }
  } catch (e) {
    health = {
      status: 'error',
      updated: null,
      last_success: null,
      data_age_hours: null,
      errors: ['Error leyendo KV: ' + e.message],
      indicators: {}
    };
  }

  // 200 para ok/warn (datos disponibles), 503 para error (sin datos)
  var httpStatus = health.status === 'error' ? 503 : 200;

  return new Response(JSON.stringify(health), {
    status: httpStatus,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    }
  });
}
