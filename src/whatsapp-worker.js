require('dotenv').config();

const express = require('express');
const { randomUUID } = require('node:crypto');
const { autorizado, operaciones, remoto } = require('./services/whatsappServicio');

if (!process.env.DATABASE_URL || !process.env.WHATSAPP_WORKER_TOKEN || remoto()) {
  throw new Error('El servicio de WhatsApp requiere DATABASE_URL y WHATSAPP_WORKER_TOKEN, sin WHATSAPP_WORKER_URL.');
}

process.env.WHATSAPP_GENERAL_EN_BD = 'true';

const app = express();
app.disable('x-powered-by');
app.get('/salud', (_req, res) => res.json({ listo: true }));
app.use('/operaciones', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!autorizado(req.get('authorization'))) return res.sendStatus(401);
  if (!tieneTurno || apagando) return res.sendStatus(503);
  next();
});
app.post('/operaciones/:operacion', express.json({ limit: '16kb' }), async (req, res) => {
  const operacion = operaciones.get(req.params.operacion);
  if (!operacion || !Array.isArray(req.body)) return res.sendStatus(400);
  try {
    res.json({ resultado: (await operacion(...req.body)) ?? null });
  } catch (e) {
    const status = e.status === 409 ? 409 : 503;
    if (status === 503) console.error('[whatsapp-worker]', req.params.operacion, e.message);
    res.status(status).json({ error: status === 409 ? e.message : 'Operación de WhatsApp no disponible.' });
  }
});
const servidor = app.listen(process.env.PORT || 3000, '::');
const activo = process.env.WHATSAPP_BOT_ACTIVADO === 'true';
const dueno = randomUUID();
let apagando = false;
let tieneTurno = false;
let reintento;
let latido;
let ultimoTurno = 0;

async function renovarTurno() {
  const db = require('./db');
  const inicio = Date.now();
  const resultado = await db.query(
    `INSERT INTO whatsapp_sesion_turno (scope, dueno, expira_en) VALUES ('worker', $1, now() + interval '30 seconds')
     ON CONFLICT (scope) DO UPDATE SET dueno = EXCLUDED.dueno, expira_en = EXCLUDED.expira_en
     WHERE whatsapp_sesion_turno.dueno = EXCLUDED.dueno OR whatsapp_sesion_turno.expira_en < now() RETURNING dueno`, [dueno]
  );
  if (resultado.rowCount) ultimoTurno = inicio;
  return Boolean(resultado.rowCount);
}

async function iniciarGeneral() {
  try { await require('./services/whatsappBot').iniciarBotWhatsApp(); }
  catch (e) {
    console.error('[whatsapp-worker] No se pudo restaurar la conexión general:', e.message);
    if (!apagando) reintento = setTimeout(iniciarGeneral, 15_000);
  }
}

async function supervisarTurno() {
  try {
    const obtenido = await renovarTurno();
    if (apagando) return;
    if (obtenido && !tieneTurno) {
      tieneTurno = true;
      iniciarGeneral();
      require('./services/whatsappSesionesGrupo').arrancarSesionesGuardadas()
        .catch(e => console.error('[whatsapp-worker] Sesiones de grupos:', e.message));
    } else if (!obtenido && tieneTurno) {
      return apagar();
    }
  } catch (e) {
    console.error('[whatsapp-worker] No se pudo renovar el turno:', e.message);
  }
  if (!apagando) latido = setTimeout(supervisarTurno, 5000);
}

if (activo) {
  supervisarTurno();
  // Supervisa también si una consulta queda pendiente y el turno va a vencer.
  const vigilante = setInterval(() => {
    if (tieneTurno && Date.now() - ultimoTurno >= 22_000) apagar();
  }, 1000);
  vigilante.unref();
}

async function apagar() {
  if (apagando) return;
  apagando = true;
  clearTimeout(reintento);
  clearTimeout(latido);
  servidor.close();
  const limite = setTimeout(() => process.exit(0), 8000);
  if (tieneTurno) {
    await Promise.allSettled([
      require('./services/whatsappBot').apagarConexion(),
      require('./services/whatsappSesionesGrupo').apagar()
    ]);
    await require('./db').query("DELETE FROM whatsapp_sesion_turno WHERE scope = 'worker' AND dueno = $1", [dueno]).catch(() => {});
  }
  clearTimeout(limite);
  process.exit(0);
}
process.on('SIGTERM', apagar);
process.on('SIGINT', apagar);
