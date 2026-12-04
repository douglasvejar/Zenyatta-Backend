const { createHash } = require('node:crypto');
const db = require('../db');
const { interpretarOferta, interpretarRespuesta } = require('./hipismoJugadasChat');

const vocabulario = new Set('j juego juega jugar jugando jugamos jugue jugo jugado consigo consigue doy damos da recibo recibe banqueo con del de al a x p n y todo ponte ponete ponme aceptado aceptada confirmo confirmado rechazada rechazado rechazo anulado anulada sf se fue'.split(' '));

function plantilla(texto) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/https?:\/\/\S+|\S+@\S+|@\w+/g, '…')
    .replace(/[0-9]+(?:[.,][0-9]+)*/g, '#')
    .replace(/[a-z]+/g, palabra => vocabulario.has(palabra) ? palabra : '…')
    .replace(/[^a-z#…\s.,@+/$()-]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

async function observar({ grupoId, remoteJid, texto, msg }) {
  const mensajeId = msg.key?.id;
  const contenido = msg.message?.ephemeralMessage?.message || msg.message;
  const contexto = contenido?.extendedTextMessage?.contextInfo;
  const citado = contexto?.quotedMessage?.conversation || contexto?.quotedMessage?.extendedTextMessage?.text;
  if (!mensajeId || !contexto?.stanzaId || !citado || citado.length > 240 || texto.length > 100) return;
  const oferta = interpretarOferta(citado);
  // También reúne variantes que el lector actual todavía considera incompletas.
  if (!oferta && !/^(?:jueg\w*|jug\w*|consig\w*|doy|recibo)\b/i.test(citado.trim())) return;
  const respuesta = interpretarRespuesta(texto);
  const clara = /^(?:aceptad[oa]|confirmad[oa]|confirmo|rechazad[oa]|rechazo|anulad[oa])\s*[.!]?$/i.test(texto.trim());
  if (!respuesta && !clara) return;
  const ejemplo = plantilla(citado) + ' → ' + plantilla(texto);
  const huella = createHash('sha256').update(mensajeId).digest('hex');
  await db.query(
    `INSERT INTO hipismo_chat_observaciones (grupo_id, chat_jid, ejemplo, ultimo_mensaje)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (grupo_id, chat_jid, ejemplo) DO UPDATE
     SET veces = hipismo_chat_observaciones.veces + 1, ultimo_mensaje = EXCLUDED.ultimo_mensaje, visto_en = now()
     WHERE hipismo_chat_observaciones.ultimo_mensaje <> EXCLUDED.ultimo_mensaje`,
    [grupoId, remoteJid, ejemplo, huella]
  );
}

module.exports = { observar, plantilla };
