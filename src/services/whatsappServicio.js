const { createHmac, timingSafeEqual } = require('node:crypto');

const grupo = () => require('./whatsappSesionesGrupo');
const general = () => require('./whatsappBot');

function conConexion(operacion, ...args) {
  const bot = general();
  const sock = bot.obtenerSockActivo();
  if (!sock) {
    const error = new Error('El bot no está conectado a WhatsApp en este momento.');
    error.status = 409;
    error.whatsappServicio = true;
    throw error;
  }
  return bot[operacion](sock, ...args);
}

const operaciones = new Map([
  ['estado', () => general().obtenerEstadoConexion()],
  ['grupos', () => general().refrescarGruposDisponibles()],
  ['olvidar', () => general().olvidarSesionWhatsapp()],
  ['resumen', (...args) => conConexion('procesarDiaAbierto', ...args)],
  ['diagnostico', jid => conConexion('diagnosticarSesionesGrupo', jid)],
  ['estadoGrupo', id => ({ ...grupo().estadoPublico(id), qr: grupo().obtenerQr(id) || null })],
  ['gruposDeGrupo', id => grupo().refrescarGrupos(id)],
  ['iniciarGrupo', async id => { await grupo().iniciarSesion(id); }],
  ['reconectarGrupo', async id => { await grupo().reconectarSesion(id); }],
  ['pozos', id => { require('./hipismoPozosAdministrativo').programar(id); }],
]);

function remoto() { return Boolean(process.env.WHATSAPP_WORKER_URL); }

function habilitado() { return remoto() || process.env.WHATSAPP_BOT_ACTIVADO === 'true'; }

function tokenPrivado() {
  if (process.env.WHATSAPP_WORKER_TOKEN) return process.env.WHATSAPP_WORKER_TOKEN;
  if (!process.env.DATABASE_URL) return '';
  // La referencia de Railway resuelve la misma conexión en ambos servicios.
  return createHmac('sha256', process.env.DATABASE_URL).update('ludox-whatsapp-worker/v1').digest('hex');
}

function autorizado(valor) {
  const esperado = tokenPrivado();
  if (!esperado || typeof valor !== 'string') return false;
  const recibido = Buffer.from(valor);
  const secreto = Buffer.from('Bearer ' + esperado);
  return recibido.length === secreto.length && timingSafeEqual(recibido, secreto);
}

async function ejecutar(operacion, ...args) {
  const ejecutarLocal = operaciones.get(operacion);
  if (!ejecutarLocal) throw new Error('Operación de WhatsApp desconocida.');
  if (!remoto()) return ejecutarLocal(...args);
  try {
    const url = new URL('/operaciones/' + operacion, process.env.WHATSAPP_WORKER_URL);
    const respuesta = await fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + tokenPrivado(), 'content-type': 'application/json' },
      body: JSON.stringify(args),
      redirect: 'error',
      signal: AbortSignal.timeout(60_000)
    });
    const data = await respuesta.json();
    if (respuesta.ok) return data.resultado;
    if (respuesta.status === 409) {
      const error = new Error(data.error);
      error.status = 409;
    error.whatsappServicio = true;
      throw error;
    }
  } catch (e) {
    if (e.status === 409) throw e;
  }
  const error = new Error('El servicio de WhatsApp no está disponible temporalmente.');
  error.status = 503;
  error.whatsappServicio = true;
  throw error;
}

module.exports = { ejecutar, operaciones, remoto, habilitado, autorizado };
