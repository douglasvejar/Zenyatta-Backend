const db = require('../db');
const { rangoSemanaActualPozo } = require('./pozo');
const { liquidadoHipismoPorCliente } = require('./hipismoPozo');
const { construirCierreFinalHipismo } = require('./hipismoResumenCliente');
const { fechaVenezuelaHoy } = require('./fechaVenezuela');
const { redondear2 } = require('./redondeo');
const { semaforo } = require('./hipismoControlPozos');

const emojis = { rojo: '🔴', amarillo: '🟡', verde: '🟢', gris: '⚪' };
const numero = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pendientes = new Map();
const enviados = new Map();

function filasDePozos(jugadores, cierre, hipismo, deportes) {
  const saldos = new Map(cierre.clientes.map(c => [c.nombre, c.saldo]));
  return jugadores.flatMap(j => {
    const asignado = redondear2(Number(j.pozo_inicial) || 0);
    const ganadoDeportes = deportes.get(j.nombre) || 0;
    const ganado = redondear2(ganadoDeportes + (hipismo.get(j.nombre) || 0));
    const saldo = redondear2((saldos.get(j.nombre) || 0) - (cierre.devueltoPorCuenta?.[j.nombre] || 0));
    const real = redondear2(redondear2(asignado + ganadoDeportes) + saldo);
    const otros = redondear2(real - (asignado + ganado));
    const avalado = j.tipo_cuenta === 'avalado';
    if (!avalado && !real && !asignado && !ganado && !otros) return [];
    const ref = redondear2(asignado + Math.max(0, otros));
    const pct = ref > 0 ? Math.max(0, Math.min(100, Math.round(real / ref * 100))) : avalado ? (real > 0 ? 100 : 0) : null;
    return [{ nombre: j.nombre, real, ref, pct, color: pct === null ? 'gris' : semaforo(ref || 1, pct) }];
  });
}

function armarTexto(nombre, fecha, filas) {
  const linea = f => {
    const monto = `${emojis[f.color]} ${f.nombre.toUpperCase()}: *${numero.format(f.real)}*`;
    return f.ref > 0 ? `${monto} de ${numero.format(f.ref)} (${f.pct}% vivo)` : monto;
  };
  const alertas = filas.filter(f => f.color === 'rojo' || f.color === 'amarillo');
  return [
    `💰 *POZOS* — ${nombre} 🇻🇪\n📅 ${fecha.split('-').reverse().join('/')}`,
    '🚨🚨🚨🚨\n*ATENCIÓN CON ESTOS TERCIOS*\n' + (alertas.length ? alertas.map(linea).join('\n') : 'Todos los pozos están fuera de alerta.'),
    '*LISTA COMPLETA*\n' + (filas.length ? filas.map(linea).join('\n') : 'Sin clientes con pozo.')
  ].join('\n\n');
}

async function leerDestino(grupoId) {
  const r = await db.query(
    `SELECT nombre, hipismo_chat_funciones AS funciones,
            COALESCE(whatsapp_propio_chats, ARRAY[whatsapp_propio_jid]) AS chats
       FROM grupos
      WHERE id = $1 AND activo = true AND hipismo_chat_habilitado = true
        AND whatsapp_propio_activo = true AND NOT COALESCE(hipismo_chat_en_pausa, false)`,
    [grupoId]
  );
  const fila = r.rows[0];
  if (!fila) return null;
  const chats = fila.chats.filter(jid => jid && fila.funciones?.[jid]?.funciones.includes('pozosAdministrativo')
    && !fila.funciones[jid].funciones.includes('observacion'));
  return chats.length ? { nombre: fila.nombre, chats } : null;
}

async function publicar(grupoId) {
  const destino = await leerDestino(grupoId);
  if (!destino) return;
  const jugadores = (await db.query(
    `SELECT nombre, tipo_cuenta, pozo_inicial FROM jugadores
      WHERE grupo_id = $1 AND activo IS DISTINCT FROM false AND NOT COALESCE(es_cuenta_comision, false)
        AND NOT COALESCE(sin_pozo, false) AND (tipo_cuenta = 'avalado' OR pago_diario = true)
      ORDER BY nombre`, [grupoId]
  )).rows;
  jugadores.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  let filas = [];
  if (jugadores.length) {
    const rango = await rangoSemanaActualPozo(grupoId);
    const nombres = jugadores.map(j => j.nombre);
    const [cierre, hipismo, deportes] = await Promise.all([
      construirCierreFinalHipismo(grupoId, rango.desde, rango.hasta),
      liquidadoHipismoPorCliente(grupoId, nombres, rango),
      db.query(`SELECT cliente_nombre AS nombre,
                     SUM(CASE WHEN estado = 'GANADA' THEN gana ELSE -arriesga END) AS total
                  FROM tickets_historial WHERE grupo_id = $1 AND fecha BETWEEN $2 AND $3
                    AND cliente_nombre = ANY($4::text[]) AND estado IN ('GANADA', 'PERDIDA')
                 GROUP BY cliente_nombre`, [grupoId, rango.desde, rango.hasta, nombres])
    ]);
    filas = filasDePozos(jugadores, cierre, hipismo, new Map(deportes.rows.map(f => [f.nombre, Number(f.total)])));
  }
  const firma = JSON.stringify(filas);
  let porChat = enviados.get(grupoId);
  if (!porChat) { porChat = new Map(); enviados.set(grupoId, porChat); }
  const cambiaron = destino.chats.filter(jid => porChat.get(jid) !== firma);
  if (!cambiaron.length) return;
  const actual = await leerDestino(grupoId);
  if (!actual) return;
  const gestor = require('./whatsappSesionesGrupo');
  const texto = armarTexto(actual.nombre, fechaVenezuelaHoy(), filas);
  for (const jid of cambiaron) {
    if (!actual.chats.includes(jid)) continue;
    try {
      if (await gestor.enviarTextoGrupo(grupoId, jid, texto)) porChat.set(jid, firma);
    } catch (e) {
      console.warn('[pozosAdministrativo] Error al enviar:', e.message);
    }
  }
}

// Agrupa escrituras cercanas y compara el pozo ya confirmado. No consulta en intervalos.
function programar(grupoId) {
  if (!grupoId) return;
  const servicio = require('./whatsappServicio');
  if (servicio.remoto()) {
    servicio.ejecutar('pozos', grupoId).catch(e => console.warn('[pozosAdministrativo]', e.message));
    return;
  }
  if (!require('./whatsappSesionesGrupo').estaConectada(grupoId)) return;
  const actual = pendientes.get(grupoId);
  if (actual) { actual.repetir = actual.enCurso; return; }
  const estado = { enCurso: false, repetir: false };
  pendientes.set(grupoId, estado);
  setTimeout(async () => {
    estado.enCurso = true;
    try { await publicar(grupoId); }
    catch (e) { console.warn('[pozosAdministrativo] Error al preparar pozos:', e.message); }
    finally {
      pendientes.delete(grupoId);
      if (estado.repetir) programar(grupoId);
    }
  }, 1500).unref();
}

function observarCambios(req, res, next) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.once('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) programar(req.grupoId);
    });
  }
  next();
}

module.exports = { armarTexto, filasDePozos, programar, observarCambios };
