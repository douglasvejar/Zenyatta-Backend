const { createHash } = require('node:crypto');
const db = require('../db');
const { interpretarOferta, interpretarRespuesta, carreraDePlanoCitado } = require('./hipismoJugadasChat');

const { LINEA_REGEX, LINEA_REGEX_COMPACTA, LINEA_REGEX_MODALIDAD_PRIMERO } = require('./hipismoCalc');

const vocabulario = new Set('j juego juega jugar jugando jugamos jugue jugo jugado consigo consigue doy damos da recibo recibe banqueo con del de al a x p n pp y todo ponte ponete ponme aceptado aceptada confirmo confirmado rechazada rechazado rechazo anulado anulada sf se fue carrera tercios pizarra ret llegada ganan pierden total jugadas retirada retirado nula comision'.split(' '));

function plantilla(texto) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/https?:\/\/\S+|\S+@\S+|@\w+/g, '…')
    .replace(/[0-9]+(?:[.,][0-9]+)*/g, '#')
    .replace(/[a-z]+/g, palabra => vocabulario.has(palabra) ? palabra : '…')
    .replace(/[^a-z#…\s.,@+/$()-]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function patronesDePlano(texto) {
  if (texto.length > 25_000 || !carreraDePlanoCitado(texto)) return [];
  const originales = texto.split(/\r?\n/);
  const lineas = originales.map(linea => linea.replace(/[*_~]/g, '').trim());
  const pizarra = lineas.find(linea => /^pizarra\s*:\s*\d/i.test(linea));
  const tieneTotales = lineas.some(linea => /^(?:\W*?)(?:ganan|pierden)\s*:?(?:\W*)$/i.test(linea));
  const ejemplos = new Map();
  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];
    if (originales[i].length > 240) continue;
    if ((pizarra || tieneTotales) && /^[\d.a-z]+(?:\s*\+\s*[\d.a-z]+)?\s+\([^)]*\)\s+con\s+\d/i.test(linea)) {
      const pagos = lineas.slice(i + 1, i + 3);
      if (pagos.length === 2 && pagos.every((pago, indice) => originales[i + indice + 1].length < 180 && /\$\s*[+-]\s*\d/.test(pago))) {
        ejemplos.set('Resultado publicado · ' + [linea, ...pagos].map(plantilla).join(' → '), originales.slice(i, i + 3).join('\n'));
      }
    } else if (LINEA_REGEX.test(linea) || LINEA_REGEX_COMPACTA.test(linea) || LINEA_REGEX_MODALIDAD_PRIMERO.test(linea)) {
      ejemplos.set('Plano publicado · ' + plantilla(linea), originales[i]);
    }
    if (ejemplos.size >= 24) break;
  }
  if (pizarra && originales[lineas.indexOf(pizarra)].length <= 240) {
    ejemplos.set('Pizarra publicada · ' + plantilla(pizarra), originales[lineas.indexOf(pizarra)]);
  }
  return Array.from(ejemplos, ([ejemplo, textoOriginal]) => ({ ejemplo, textoOriginal }));
}

function patronDeParada(texto, msg) {
  const contenido = msg.message?.ephemeralMessage?.message || msg.message;
  const contexto = contenido?.extendedTextMessage?.contextInfo;
  const citado = contexto?.quotedMessage?.conversation || contexto?.quotedMessage?.extendedTextMessage?.text;
  if (!contexto?.stanzaId || !citado || citado.length > 240 || texto.length > 100) return null;
  const oferta = interpretarOferta(citado);
  if (!oferta && !/^(?:jueg\w*|jug\w*|consig\w*|doy|recibo)\b/i.test(citado.trim())) return null;
  const respuesta = interpretarRespuesta(texto);
  const clara = /^(?:aceptad[oa]|confirmad[oa]|confirmo|rechazad[oa]|rechazo|anulad[oa])\s*[.!]?$/i.test(texto.trim());
  if (!respuesta && !clara) return null;
  const lecturaOferta = oferta?.ok
    ? (oferta.lado === 'recibo' ? 'Quien publica ofrece dar o banquear.' : 'Quien publica ofrece jugar.') +
      ' El intérprete reconoció la jugada y el monto.'
    : 'El intérprete no pudo validar la parada completa' + (oferta?.motivo ? ' (' + oferta.motivo + ').' : '.');
  return { ejemplo: plantilla(citado) + ' → ' + plantilla(texto), interpretacion: lecturaOferta, textoOriginal: citado, respuestaOriginal: texto };
}

async function observar({ grupoId, remoteJid, texto, msg }) {
  const mensajeId = msg.key?.id;
  if (!mensajeId) return;
  const patrones = patronesDePlano(texto);
  const parada = patronDeParada(texto, msg);
  if (parada) patrones.push(parada);
  if (!patrones.length) return;
  const huella = createHash('sha256').update(mensajeId).digest('hex');
  await db.query(
    `INSERT INTO hipismo_chat_observaciones (grupo_id, chat_jid, ejemplo, ultimo_mensaje, interpretacion, texto_original, respuesta_original)
     SELECT $1, $2, ejemplo, $4, interpretacion, texto_original, respuesta_original
       FROM unnest($3::text[], $5::text[], $6::text[], $7::text[])
         AS patrones(ejemplo, interpretacion, texto_original, respuesta_original)
     ON CONFLICT (grupo_id, chat_jid, ejemplo) DO UPDATE
     SET veces = hipismo_chat_observaciones.veces + 1, ultimo_mensaje = EXCLUDED.ultimo_mensaje, visto_en = now(),
         interpretacion = COALESCE(EXCLUDED.interpretacion, hipismo_chat_observaciones.interpretacion),
         texto_original = EXCLUDED.texto_original, respuesta_original = EXCLUDED.respuesta_original
     WHERE hipismo_chat_observaciones.ultimo_mensaje <> EXCLUDED.ultimo_mensaje`,
    [grupoId, remoteJid, patrones.map(p => p.ejemplo), huella, patrones.map(p => p.interpretacion ?? null),
      patrones.map(p => p.textoOriginal), patrones.map(p => p.respuestaOriginal ?? null)]
  );
}

module.exports = { observar };
