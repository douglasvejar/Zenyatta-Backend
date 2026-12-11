// =================================================================
// BOT DE WHATSAPP — conector en vivo (03-09-2026, a pedido del usuario:
// "existe alguna manera de que en mi chat de whatssap yo actualice la
// sabana y se cargue automatico en el sistema?" y, más tarde ese mismo
// día, la ampliación grande: auto-importar 100%, "SABANA FINAL" para
// cerrar el día, y que el propio bot MANDE mensajes al grupo a medida
// que los juegos van teniendo resultado).
//
// *** ADVERTENCIA IMPORTANTE, LEER ANTES DE ACTIVAR ***
// Este archivo usa @whiskeysockets/baileys, una librería NO OFICIAL que
// se conecta a WhatsApp imitando a WhatsApp Web (no es la API oficial de
// Meta). En el entorno donde se armó este backend NO hubo forma de
// instalar ni verificar esta librería (sin acceso al registro de npm ni
// a los servidores de WhatsApp) — a diferencia de TODO el resto de este
// proyecto, este archivo específico NO se pudo probar/ejecutar ni una
// sola vez. Puede que necesite ajustes al usarlo por primera vez en tu
// propia máquina (ver README.md para el detalle completo). Por eso:
//   - Es 100% opcional: solo se activa (ver server.js) si
//     WHATSAPP_BOT_ACTIVADO=true en tu .env — apagado, este archivo ni
//     siquiera se carga. Y AUNQUE esté activado a nivel servidor, cada
//     Grupo necesita además tener el servicio contratado (04-09-2026, a
//     pedido del usuario: "este servicio sera un plus para los grupos
//     que compren el servicio") — grupoIdPorJid() (ver
//     sabanasPendientesWhatsapp.js) exige un JID vinculado Y
//     whatsapp_habilitado=true, los dos EXCLUSIVOS del Súper-admin.
//   - Usar una librería no oficial conlleva un riesgo real de que
//     WhatsApp bloquee el número usado para conectarse — el 18-09-2026 le
//     pasó de verdad al usuario con el número que tenía vinculado. Usa
//     SIEMPRE un número dedicado solo a este bot, nunca tu línea
//     personal ni la línea principal del negocio — si ese número se
//     banea, se pierde solo ese número, no todo lo demás. Prefiere además
//     un número con algo de historial real (no recién activado) y que ya
//     venga registrado en WhatsApp Business, no en el WhatsApp normal.
//   - (18-09-2026, tras ese cierre de cuenta) Este archivo TUVO durante
//     un rato un "modo cuidadoso" que era un interruptor OPCIONAL por
//     grupo — el usuario pidió sacar la opción entera y dejar SIEMPRE el
//     comportamiento cuidadoso, para no tener 2 modos (uno riesgoso y
//     otro no) conviviendo sin necesidad: "desactiva el otro modo de
//     sabana automatica, deja solo este que es mas cuidadoso, asi no
//     tenemos tantas funciones inutiles en el programa". Por eso el bot
//     YA NO manda nada al grupo por su cuenta, nunca, para ningún grupo
//     — ni un reloj de fondo revisando cada 5 minutos, ni un aviso
//     automático apenas se importa una sábana nueva. La
//     lectura/importación de "SABANA DE JUGADAS" sigue 100% automática
//     igual que siempre (eso nunca se tocó); lo único que cambió es que
//     el AVISO al grupo ahora SIEMPRE es una acción de un humano: el
//     botón "📤 Enviar resumen ahora" del panel, o alguno de los 4
//     comandos de chat ("act"/"saldo final"/"corte semana"/"saldo total
//     semana <nombre>"). Si en algún momento se quisiera volver a un
//     envío automático, revisar el historial de git de este archivo
//     alrededor del commit que agregó/sacó `whatsapp_modo_cuidadoso` —
//     ahí está la lógica completa por si hace falta retomarla.
//   - El bot también MANDA mensajes al grupo (antes solo leía) —
//     un error de este archivo ya no solo se pierde un mensaje entrante,
//     puede mandar algo al grupo real. Por eso TODO lo que decide "hay
//     que mandar algo/cerrar el día" vive en un módulo puro y probado
//     aparte (whatsappResumenDia.js) — este archivo solo obedece esa
//     decisión y llama sock.sendMessage(), que es la única parte que de
//     verdad no se pudo ejecutar ni una vez en este entorno.
//
// CÓMO FUNCIONA (resumen del flujo completo):
//   1. Un mensaje que arranca con "SABANA DE JUGADAS" y trae la fecha en
//      la línea de abajo, como "cordón de seguridad" (ver
//      whatsappTrigger.js) se auto-importa al instante — se procesa con
//      procesarSabana(), IGUAL que si se pegara a mano en la pestaña
//      Sábana. Cada nueva "SABANA DE JUGADAS" de un mismo día SUSTITUYE
//      a la anterior (nunca se acumulan 2 sábanas del mismo día — ver
//      whatsappDiaEstado.registrarTextoRecibido). Si la línea de la
//      fecha falta o no se puede leer, el mensaje se rechaza — el bot
//      NUNCA asume "hoy" por su cuenta (04-09-2026, a pedido del
//      usuario: la fecha ahí abajo es justamente para confirmar con
//      certeza qué día se está cargando).
//   2. El envío del resumen al grupo NUNCA lo decide el bot solo (ver el
//      punto de arriba, 18-09-2026) — la ÚNICA forma de que salga un
//      mensaje es que un humano lo pida: el botón "📤 Enviar resumen
//      ahora" del panel (routes/whatsapp.js), o alguno de los 4 comandos
//      de chat. Ambos caminos llaman a procesarDiaAbierto() de acá abajo
//      con forzar:true. Como procesarSabana() consulta los resultados de
//      los partidos EN VIVO cada vez que se llama, volver a correrlo con
//      la MISMA sábana guardada es lo que detecta qué partidos ya
//      terminaron — eso pasa recién cuando alguien pide el resumen, no
//      antes.
//   3. Un mensaje que arranca con "SABANA DE JUGADAS FINAL" cierra el
//      día para nuevas sábanas (whatsappDiaEstado.marcarSabanaFinalRecibida)
//      — de ahí en más, cualquier "SABANA DE JUGADAS" (no FINAL) para
//      esa fecha se ignora y se avisa en el grupo. El listado final + los
//      totales del día (2 mensajes aparte) solo se mandan cuando un
//      humano pide el resumen (botón o comando) y YA todos los tickets
//      tienen resultado — ahí también se confirma solo el día en Balance
//      General (equivalente automático de apretar "💾 Guardar Día" —
//      07-09-2026, ver confirmarDia() más abajo) y se cierra
//      (whatsappDiaEstado.marcarCierreEnviado).
//   4. El botón "📤 Enviar resumen ahora" del panel y los comandos de
//      chat llaman la misma función de acá (procesarDiaAbierto) con
//      forzar:true.
// "ReferenceError: crypto is not defined" en Railway (Node 18.20.8, visto
// en vivo el 15-09-2026 al conectar por primera vez contra WhatsApp real):
// @whiskeysockets/baileys usa el objeto global `crypto` (Web Crypto API)
// para el HKDF de la sesión — ese global recién viene incluido SIEMPRE en
// Node 20+; en Node 18 solo existe si el propio proceso lo agrega. Se
// rellena acá, antes de cargar baileys (más abajo, adentro de
// iniciarBotWhatsApp), en vez de depender de que el hosting use Node 20 —
// así funciona igual sin importar qué versión de Node tenga el servidor.
if (typeof globalThis.crypto === 'undefined') {
  globalThis.crypto = require('node:crypto').webcrypto;
}

const path = require('path');
const db = require('../db');
const { detectarTriggerSabana, quitarLineaTrigger, detectarComando, quitarTildes, normalizarTelefono, telefonoDeParticipante } = require('./whatsappTrigger');
const { grupoIdPorJid, crearPendiente, marcarImportada, descartarPendiente, marcarError } = require('./sabanasPendientesWhatsapp');
const whatsappDiaEstado = require('./whatsappDiaEstado');
const whatsappResumenDia = require('./whatsappResumenDia');
const { procesarSabana } = require('./procesarSabana');
const { confirmarDia } = require('./historial');
const { cargarConfigGrupo } = require('./grupoConfig');
const { calcularBalanceSemanalPorCliente } = require('./balanceGeneral');
const { generarFotosSaldosSemana } = require('./saldosSemanaImagen');
const { calcularSemana } = require('./fechaSemana');
const { fechaVenezuelaHoy } = require('./fechaVenezuela');
const {
  generarTextoListadoSabana,
  generarTextoTotalesDia,
  generarTextoBalanceSemanalCliente,
  generarTextoTotalGrupoSemanal,
  generarTextoPorcentajeSemanalCliente
} = require('./planoWhatsAppTexto');

// OJO (04-09-2026, a pedido del usuario: "dice arriba deportes zenyatta y
// debe decir es como se llama el grupo"): los mensajes que el bot manda
// (avisos/listados/totales) tienen que arrancar con el nombre REAL del
// Grupo dueño de esa sábana, no un texto fijo — se busca acá, una sola
// consulta chica, antes de armar cualquiera de esos 2 mensajes.
async function obtenerNombreGrupo(grupoId) {
  try {
    const r = await db.query('SELECT nombre FROM grupos WHERE id = $1', [grupoId]);
    return (r.rows[0] && r.rows[0].nombre) || 'Ludox';
  } catch (e) {
    console.error('[whatsappBot] No se pudo leer el nombre del grupo ' + grupoId + ' (se usa un nombre genérico):', e.message);
    return 'Ludox';
  }
}


// Segunda capa de autorización, EXCLUSIVA de los 4 comandos de chat
// (09-09-2026, a pedido del usuario: "los comandos lo puede mandar el
// mismo que manda el comando sabana jugada, pero aparte en super admin
// yo puedo agregar un numero y activarle o desactivarle, la funcion de
// enviar comandos" — ver la nota grande en sql/schema.sql). "SABANA DE
// JUGADAS" en sí NUNCA pasa por acá — sigue aceptando a cualquiera en el
// grupo vinculado, sin cambios.
//
// Sin comandos_whatsapp_habilitado=true Y un comandos_whatsapp_numero
// cargado (ambos exclusivos de Súper-admin), NINGÚN comando se acepta de
// nadie — no hay un "modo abierto" implícito por default.
async function estaAutorizadoParaComandos(grupoId, participantJid) {
  try {
    const r = await db.query('SELECT comandos_whatsapp_habilitado, comandos_whatsapp_numero FROM grupos WHERE id = $1', [grupoId]);
    const fila = r.rows[0];
    if (!fila || !fila.comandos_whatsapp_habilitado) {
      // (09-09-2026, diagnóstico agregado tras un reporte de "no me
      // responde nada" probando "corte semana") — log AL NIVEL de "por
      // qué se ignoró" para poder diferenciar en la consola del servidor,
      // sin exponer nada por el propio WhatsApp: acá, ni siquiera está
      // prendido el interruptor en Súper-admin todavía (o el grupo no
      // existe), así que ni hace falta mirar el número del remitente.
      console.log('[whatsappBot] Comando ignorado (grupo ' + grupoId + '): "Comandos por WhatsApp" está APAGADO (o sin cargar) en Súper-admin — préndelo y carga el número autorizado en el detalle del grupo, sección "📟 Comandos por WhatsApp".');
      return false;
    }
    const numeroConfigurado = normalizarTelefono(fila.comandos_whatsapp_numero);
    if (!numeroConfigurado) {
      console.log('[whatsappBot] Comando ignorado (grupo ' + grupoId + '): el interruptor de comandos está prendido pero todavía no hay ningún número cargado — cargalo en Súper-admin, sección "📟 Comandos por WhatsApp".');
      return false;
    }
    const digitosRemitente = telefonoDeParticipante(participantJid);
    const autorizado = digitosRemitente === numeroConfigurado;
    if (!autorizado) {
      const esLid = typeof participantJid === 'string' && participantJid.endsWith('@lid');
      let msg = '[whatsappBot] Comando ignorado (grupo ' + grupoId + '): el remitente no es el número autorizado — remitente JID: "' + participantJid + '" (dígitos extraídos: "' + digitosRemitente + '"), número autorizado configurado: "' + numeroConfigurado + '".';
      if (esLid) {
        // Ver el comentario grande de resolverNumeroRealDelRemitente() más
        // abajo — este remitente vino con un identificador @lid de
        // WhatsApp (no un número de teléfono real) y no se pudo resolver
        // al número de verdad. Solución inmediata sin esperar código
        // nuevo: cargar en Súper-admin, como "número autorizado", estos
        // mismos dígitos ("' + digitosRemitente + '") en vez de un
        // teléfono — se compara igual, dígito por dígito.
        msg += ' ⚠️ Este remitente usa un identificador @lid de WhatsApp (no pudo resolverse a un número de teléfono real) — como solución inmediata, puedes cargar en Súper-admin, como "número autorizado", estos mismos dígitos ("' + digitosRemitente + '") en vez de un número de teléfono.';
      }
      console.log(msg);
    }
    return autorizado;
  } catch (e) {
    console.error('[whatsappBot] No se pudo verificar la autorización de comandos (grupo ' + grupoId + '):', e.message);
    return false;
  }
}

// (09-09-2026, agregado tras un reporte real probando "corte semana":
// "remitente JID: 30971613171802@lid" en la consola de diagnóstico de
// arriba) — WhatsApp viene migrando participantes de grupo a "LID"
// (Linked ID), un identificador de privacidad interno de Meta que
// reemplaza al número de teléfono real en el campo "participant" de
// algunos grupos/cuentas (nada tiene que ver con este código, es un
// cambio del lado de WhatsApp). Cuando eso pasa, telefonoDeParticipante()
// ya NO extrae el número real — extrae los dígitos de ese identificador
// interno, que nunca va a coincidir con el número de teléfono real que
// se carga en Súper-admin.
//
// *** SIN FORMA DE PROBAR ESTO CONTRA WHATSAPP REAL EN ESTE ENTORNO ***
// (igual que el resto de este archivo, ver la advertencia grande al
// principio) — se intentan, en orden, las 2 formas conocidas en que
// @whiskeysockets/baileys puede exponer el número real detrás de un
// @lid; si ninguna funciona (versión de la librería que no las trae
// todavía, u otra causa), se devuelve el @lid tal cual, y el log de
// diagnóstico de estaAutorizadoParaComandos() lo va a mostrar igual que
// ahora — en ese caso, como solución YA MISMO sin esperar código nuevo,
// alcanza con cargar en Súper-admin, en el campo "número autorizado", los
// DÍGITOS que ese mismo log muestra en "dígitos extraídos" (el propio
// @lid) en vez de un número de teléfono — se compara igual, dígito por
// dígito, así que funciona igual de bien, aunque no "parezca" un
// teléfono. Válido siempre que WhatsApp no cambie ese @lid con el tiempo
// para ese mismo participante — algo que, a la fecha de este comentario,
// no se pudo confirmar ni descartar en este entorno.
async function resolverNumeroRealDelRemitente(sock, msg, participantJid) {
  if (typeof participantJid !== 'string' || !participantJid.endsWith('@lid')) {
    return participantJid; // ya es un JID normal (@s.whatsapp.net) — sin cambios
  }
  try {
    // 1) Algunas versiones de Baileys ya mandan el JID "alterno" (el de
    //    verdad, con el número de teléfono) junto al de LID, en la propia
    //    clave del mensaje entrante.
    const alternos = [msg.key?.participantPn, msg.key?.senderPn, msg.key?.participantAlt];
    const alterno = alternos.map(jid => normalizarIdentidadWhatsApp(jid)).find(jid => jid?.endsWith('@s.whatsapp.net'));
    if (alterno) return alterno;

    // 2) El mapa LID <-> número real que Baileys arma solo, a medida que
    //    va viendo la actividad de ese grupo (signalRepository.lidMapping).
    const mapeo = sock && sock.signalRepository && sock.signalRepository.lidMapping;
    if (mapeo && typeof mapeo.getPNForLID === 'function') {
      const real = await mapeo.getPNForLID(participantJid);
      if (typeof real === 'string' && real.includes('@')) return real;
    }

    // 3) (17-11-2026) La lista de participantes del propio grupo: en los grupos que usan LID, cada participante trae su número real
    //    junto al LID (campos jid / phoneNumber, o el id normal con el lid aparte). Se usa la metadata ya cacheada del grupo.
    const grupoJid = msg && msg.key && msg.key.remoteJid;
    if (sock && typeof sock.groupMetadata === 'function' && typeof grupoJid === 'string' && grupoJid.endsWith('@g.us')) {
      const meta = await obtenerMetadataGrupoCacheada(sock, grupoJid);
      const p = ((meta && meta.participants) || []).find(x => x && (x.id === participantJid || x.lid === participantJid));
      if (p) {
        const pn = [p.jid, p.phoneNumber, p.id].find(v => typeof v === 'string' && /^\d+(?::\d+)?(@s\.whatsapp\.net)?$/.test(v.replace(/@s\.whatsapp\.net$/, '')) && !v.endsWith('@lid'));
        if (pn) return pn.includes('@') ? pn : pn + '@s.whatsapp.net';
      }
    }
  } catch (e) {
    console.error('[whatsappBot] No se pudo resolver el número real detrás de un @lid (' + participantJid + '):', e.message);
  }
  return participantJid; // ninguna forma conocida funcionó — se devuelve tal cual
}

// alertaActiva/alertaDesdeEn (18-09-2026, "alerta si se cae la sesión de
// WhatsApp" — ver la nota grande junto a connection.update más abajo):
// alertaActiva = true mientras el panel de Súper-admin debe seguir
// mostrando el aviso fijo de "WhatsApp caído" en TODAS sus pantallas
// (no solo en la de vincular), sin importar qué sección esté mirando.
let estadoConexion = { conectado: false, ultimoQr: null, ultimoError: null, gruposDisponibles: [], ultimoErrorEnvio: null, alertaActiva: false, alertaDesdeEn: null };

// =================================================================
// ALERTA POR CORREO SI SE CAE LA SESIÓN (18-09-2026, a pedido del
// usuario: "dame alerta si se cae la sesion de whatssap"). No se manda
// apenas se desconecta: Baileys reconecta solo la enorme mayoría de las
// veces en segundos (blips normales de red), así que mandar un correo en
// CADA una de esas sería puro ruido. En cambio:
//   - Si la sesión se CERRÓ de verdad (hay que volver a escanear el QR,
//     ver "cerroSesion" más abajo) se manda YA MISMO — eso nunca se
//     arregla solo, necesita a alguien escaneando un QR nuevo.
//   - Si es una desconexión "normal" (se perdió la conexión,
//     reintentando), se espera TIEMPO_ANTES_DE_ALERTAR_MS antes de
//     mandar nada — si para entonces ya reconectó sola, no se manda
//     ningún correo.
// En los dos casos, apenas vuelve a conectar (connection === 'open'), si
// se había llegado a mandar la alerta, se manda un segundo correo de
// "ya se recuperó" y se apaga el aviso fijo del panel.
// =================================================================
// Configurable solo para pruebas (test_whatsapp_alerta.js) — sin la
// variable de entorno, siempre son 3 minutos de verdad; nunca se toca
// desde .env.example a propósito (no es una perilla que el usuario deba
// tocar en producción).
const TIEMPO_ANTES_DE_ALERTAR_MS = Number(process.env.WHATSAPP_ALERTA_DEBOUNCE_MS_TESTING) || 3 * 60 * 1000;
let desconectadoDesdeEn = null;
let temporizadorAlertaWhatsapp = null;

function cancelarTemporizadorAlertaWhatsapp() {
  if (temporizadorAlertaWhatsapp) {
    clearTimeout(temporizadorAlertaWhatsapp);
    temporizadorAlertaWhatsapp = null;
  }
}

function programarOAlertarCaidaWhatsapp(motivoTexto, urgente) {
  if (!desconectadoDesdeEn) desconectadoDesdeEn = new Date();
  cancelarTemporizadorAlertaWhatsapp();

  const disparar = () => {
    estadoConexion.alertaActiva = true;
    estadoConexion.alertaDesdeEn = desconectadoDesdeEn.toISOString();
    const { enviarAlertaEmail } = require('./emailAlertas');
    enviarAlertaEmail(
      '🔴 LUDOX: se cayó la conexión de WhatsApp',
      'El bot de WhatsApp se desconectó (' + motivoTexto + ').\n\n' +
        'Desde: ' + desconectadoDesdeEn.toLocaleString('es-VE') + '\n\n' +
        'Entra al panel de Súper-admin para revisar/reconectar.'
    ).catch(() => {});
  };

  if (urgente) disparar();
  else temporizadorAlertaWhatsapp = setTimeout(disparar, TIEMPO_ANTES_DE_ALERTAR_MS);
}

function limpiarAlertaCaidaWhatsapp() {
  cancelarTemporizadorAlertaWhatsapp();
  if (estadoConexion.alertaActiva) {
    const { enviarAlertaEmail } = require('./emailAlertas');
    enviarAlertaEmail(
      '✅ LUDOX: WhatsApp se reconectó',
      'El bot de WhatsApp volvió a conectarse a las ' + new Date().toLocaleString('es-VE') + '.'
    ).catch(() => {});
  }
  estadoConexion.alertaActiva = false;
  estadoConexion.alertaDesdeEn = null;
  desconectadoDesdeEn = null;
}

// Compartida entre iniciarBotWhatsApp() y olvidarSesionWhatsapp() (más
// abajo) — antes vivía solo adentro de iniciarBotWhatsApp() como variable
// local, pero olvidarSesionWhatsapp() necesita el mismo path para poder
// borrar la carpeta.
function obtenerSessionDir() {
  return process.env.WHATSAPP_SESSION_DIR
    ? path.resolve(process.env.WHATSAPP_SESSION_DIR)
    : path.resolve('./whatsapp-session');
}
let socketGeneral = null;
let authGeneral = null;
let deteniendoGeneral = false;
let reintentoGeneral;
let reiniciandoGeneral = false;
let sockActual = null; // el socket de Baileys ya conectado, o null si no hay conexión activa ahora mismo.

// =================================================================
// CACHÉ DE METADATA DE GRUPO (16-09-2026, a pedido del usuario tras
// reportar, con captura: "el actualizador automatico que por whatsapp
// actualiza las jugadas automaticamente no funciona... solo en la
// pagina en whatsapp no hace nada" — el panel mostraba el motivo real:
// 'El último intento de mandar el resumen al grupo falló: "not-acceptable"').
//
// Investigado (documentación oficial de Baileys, sección de
// troubleshooting — ver también el mismo error reportado por usuarios de
// Evolution API, que usa esta misma librería por debajo): para mandar un
// mensaje a un GRUPO (nunca pasa mandando a un número suelto), Baileys
// necesita la lista de participantes del grupo para armar el "sobre"
// cifrado de cada uno — sin una `cachedGroupMetadata` configurada, la
// va a buscar en vivo CADA VEZ que manda algo, y si esa consulta tarda,
// falla, o WhatsApp la limita justo en ese momento, deja mandar el
// mensaje con el sobre incompleto y WhatsApp lo rechaza directo con
// "not-acceptable" (la doc oficial lo dice así de claro: "Missing or
// stale group metadata is one of the most common causes of group
// message failures"). La solución documentada es exactamente esta: un
// caché propio de esa metadata, con una consulta en vivo solo si hace
// falta (primera vez, o venció el TTL), en vez de una consulta nueva en
// cada mensaje.
//
// *** SIN FORMA DE PROBAR ESTO CONTRA WHATSAPP REAL EN ESTE ENTORNO ***
// (ver la advertencia grande al principio de este archivo) — es, por
// lejos, la causa más documentada de "not-acceptable" al mandar A UN
// GRUPO específicamente, pero no se pudo reproducir/confirmar en vivo
// acá. Si el error sigue apareciendo después de este cambio, el
// diagnóstico de avisar() (más abajo) lo va a seguir mostrando en
// pantalla igual, con el mensaje de WhatsApp tal cual — avisar si pasa.
const CACHE_METADATA_GRUPOS = new Map(); // jid -> { data, expiraEn }
const CACHE_METADATA_GRUPOS_TTL_MS = 5 * 60 * 1000; // 5 minutos

async function obtenerMetadataGrupoCacheada(sock, jid) {
  const entrada = CACHE_METADATA_GRUPOS.get(jid);
  if (entrada && entrada.expiraEn > Date.now()) return entrada.data;
  try {
    const data = await sock.groupMetadata(jid);
    CACHE_METADATA_GRUPOS.set(jid, { data, expiraEn: Date.now() + CACHE_METADATA_GRUPOS_TTL_MS });
    return data;
  } catch (e) {
    // Si la consulta en vivo falla justo ahora pero había una entrada
    // vieja en caché (aunque ya venció su TTL), es mejor mandarle a
    // Baileys ESA metadata desactualizada que ninguna — en el peor caso
    // un participante nuevo se queda sin la clave (no que el mensaje
    // entero se rechace por falta total de metadata).
    if (entrada) return entrada.data;
    console.error('[whatsappBot] No se pudo obtener la metadata del grupo ' + jid + ' para cachearla (el próximo envío puede fallar con "not-acceptable" si esto sigue pasando):', e.message);
    return undefined;
  }
}

// Se llama cuando cambia algo del grupo (entra/sale/cambia de rol un
// participante) — la próxima vez que se mande algo a este grupo, se
// vuelve a consultar en vivo en vez de seguir usando la lista vieja.
function invalidarCacheMetadataGrupo(jid) {
  CACHE_METADATA_GRUPOS.delete(jid);
}

function obtenerEstadoConexion() {
  // Copia simple para que quien lo lea (routes/whatsapp.js) no pueda
  // mutar el estado interno por accidente.
  return { ...estadoConexion };
}

// Lo usa routes/whatsapp.js para el botón manual "Enviar resumen ahora" —
// null si el bot no está conectado en este momento.
function obtenerSockActivo() {
  return sockActual;
}

function formatFechaAviso(fechaISO) {
  const [anio, mes, dia] = (fechaISO || '').split('-');
  return (anio && mes && dia) ? (dia + '-' + mes + '-' + anio) : (fechaISO || '(sin fecha)');
}

// (16-09-2026, a pedido del usuario tras reportar que el "not-acceptable"
// seguía igual después del arreglo del caché de metadata de grupo, y
// preguntó "hay una forma de yo ver el error en otro lado y pasartelo
// para que se pueda corregir") — hasta ahora `ultimoErrorEnvio` solo
// guardaba `e.message` ("not-acceptable" a secas), que no alcanza para
// seguir investigando sin acceso a los logs de Railway. Baileys usa
// @hapi/boom para estos errores, que casi siempre trae bastante más
// detalle colgando del objeto (el código de estado que le puso WhatsApp,
// el "payload" del error, y a veces hasta el nodo XML crudo que mandó
// WhatsApp) — se junta acá TODO lo que haya, de la forma más genérica
// posible (sin asumir una forma exacta, porque esto nunca se pudo ver en
// vivo en este entorno), para que el panel lo pueda mostrar completo y
// el usuario lo pueda copiar y pasarlo tal cual.
function extraerDetalleError(e) {
  if (!e || typeof e !== 'object') return { mensaje: String(e) };
  const detalle = { mensaje: e.message, nombre: e.name };
  if (e.output && typeof e.output === 'object') {
    if (e.output.statusCode !== undefined) detalle.statusCode = e.output.statusCode;
    if (e.output.payload !== undefined) detalle.payload = e.output.payload;
  }
  if (e.data !== undefined) {
    try {
      // JSON.parse(JSON.stringify(...)) para quedarse con una copia
      // simple (sin referencias circulares ni funciones) que se pueda
      // mandar tal cual por la API — si e.data trae algo raro que ni
      // eso tolera, se guarda como texto en vez de reventar acá.
      detalle.data = JSON.parse(JSON.stringify(e.data));
    } catch (err) {
      detalle.data = String(e.data);
    }
  }
  if (e.stack) {
    // Solo las primeras líneas — alcanza para ubicar de dónde salió sin
    // mandar un stack trace entero por la API cada vez.
    detalle.stack = String(e.stack).split('\n').slice(0, 6).join('\n');
  }
  return detalle;
}

// =================================================================
// "¿QUIÉN ESTÁ TRABANDO EL ENVÍO?" (16-09-2026, a partir del detalle real
// del error que el usuario copió con el botón de arriba y pasó al chat):
//
//   Error al mandar por WhatsApp (Ludox)
//   Mensaje: not-acceptable
//   Detalle técnico: { "statusCode": 500, "data": 406,
//     "stack": "...at assertSessions (.../messages-send.js:182:28)..." }
//
// Eso vino de adentro de Baileys, no de nuestro código: assertSessions()
// junta, en UN SOLO pedido a los servidores de WhatsApp, a TODOS los
// participantes del grupo con los que todavía no tiene una sesión cifrada
// guardada (para poder mandarles la clave del mensaje). Si WhatsApp
// rechaza ese pedido para UNO SOLO de esos números — por ejemplo alguien
// que se borró de WhatsApp, que sigue en la lista del grupo pero ya no es
// un número válido, o que bloqueó a este número — el pedido ENTERO se cae
// con "not-acceptable" (código 406) y el mensaje no se le manda a NADIE
// del grupo, aunque el resto de los participantes esté perfecto.
//
// Se revisó el código fuente de Baileys (la versión que usa este proyecto
// y también la más nueva disponible) para confirmar esto — sigue siendo
// así en ambas, no es algo que actualizar la librería vaya a arreglar. Lo
// que SÍ se puede hacer desde acá es señalar exactamente cuál(es)
// número(s) son el problema, probándole a cada participante del grupo SU
// PROPIA sesión, uno por uno (sock.assertSessions ya viene expuesto por
// Baileys para esto) — así, en vez de un "not-acceptable" genérico, el
// usuario se entera de qué número(s) puntuales están rompiendo el envío
// automático completo y puede decidir sacarlos del grupo.
//
// A propósito, esto NO corre solo en cada reintento fallido (sería un
// pedido a WhatsApp por CADA participante del grupo, de más en un envío
// normal) — es una acción manual, a pedido, desde el botón "🔍 Diagnosticar
// quién traba el envío" del panel.
async function diagnosticarSesionesGrupo(sock, jid) {
  if (!sock) throw new Error('No hay conexión activa con WhatsApp ahora mismo.');
  if (!jid) throw new Error('Falta el jid del grupo a diagnosticar.');

  // A propósito NO se usa require('@whiskeysockets/baileys') acá adentro
  // (a diferencia de iniciarBotWhatsApp()) — esta función se prueba con un
  // `sock` falso sin esa librería instalada (ver
  // test_whatsapp_diagnostico_sesiones.js), y lo único que necesita del
  // jid es el número de usuario, que telefonoDeParticipante() ya sabe
  // sacar sin depender de Baileys.
  const metadata = await sock.groupMetadata(jid);
  const participantes = (metadata && metadata.participants) || [];
  const meUser = sock.user && sock.user.id ? telefonoDeParticipante(sock.user.id) : null;

  let sinProblema = 0;
  const conProblema = [];

  for (const participante of participantes) {
    const pJid = participante && participante.id;
    if (!pJid) continue;
    const pUser = telefonoDeParticipante(pJid);
    if (meUser && pUser === meUser) continue; // no tiene sentido probarse la sesión a sí mismo

    try {
      await sock.assertSessions([pJid], false);
      sinProblema++;
    } catch (e) {
      conProblema.push({
        jid: pJid,
        numero: telefonoDeParticipante(pJid),
        mensaje: e.message
      });
    }
    // Pausa chica entre cada uno para no mandarle de golpe un pedido por
    // cada participante del grupo a los servidores de WhatsApp.
    await new Promise(r => setTimeout(r, 350));
  }

  return {
    grupoNombre: metadata && metadata.subject,
    totalParticipantes: participantes.length,
    revisados: sinProblema + conProblema.length,
    sinProblema,
    conProblema
  };
}

// Manda un texto al grupo sin nunca tumbar el flujo que lo llama (si el
// envío falla — ej. se perdió la conexión justo en ese momento — se
// registra el error y se sigue).
//
// (15-09-2026, a pedido del usuario tras reportar "la sábana automática
// no se envía por WhatsApp" aunque el mensaje SÍ se reconocía/importaba
// bien — es decir, la LECTURA funcionaba pero algo fallaba en la
// ESCRITURA, justo la única parte de este archivo que nunca se pudo
// probar ni una vez contra WhatsApp real, ver la advertencia grande al
// principio) — antes, si sock.sendMessage() fallaba, el único rastro
// quedaba en el log del servidor (console.error), invisible para el
// usuario sin entrar a los logs de Railway — el mismo problema de fondo
// que ya se resolvió para el QR y para el JID del grupo. Ahora el motivo
// del último intento fallido de ENVÍO (no de lectura — eso ya lo cubre
// la bandeja de "recientes"/sabanas_pendientes_whatsapp) queda guardado
// en memoria y se expone en obtenerEstadoConexion(), para que tanto el
// panel del Grupo (routes/whatsapp.js → estadoBot) como Súper-admin
// (GET /whatsapp-estado) lo puedan mostrar en pantalla.
// Avisos de PROBLEMAS (08-10-2026, a pedido del usuario: "si no puedes resolver una sabana o un juego
// debes enviarme un mensaje al telegram indicandome que pasa y con que grupo pasa"). Este archivo no
// sabe nada de Telegram: quien quiera enterarse registra una función con
// registrarNotificadorProblemas() y recibe { jid, grupoId, titulo, detalle, clave } cada vez que algo
// no se pudo leer/procesar. Si nadie la registró (o falla), no pasa nada.
let notificadorProblemas = null;
function registrarNotificadorProblemas(fn) { notificadorProblemas = typeof fn === 'function' ? fn : null; }
async function notificarProblema(datos) {
  try {
    if (notificadorProblemas) await notificadorProblemas(datos);
  } catch (e) {
    console.error('[whatsappBot] No se pudo avisar el problema:', e.message);
  }
}

async function avisar(sock, jid, texto, intento = 1) {
  try {
    if (!sock || !jid) return;
    await sock.sendMessage(jid, { text: texto });
    estadoConexion.ultimoErrorEnvio = null;
  } catch (e) {
    // "No sessions" (15-09-2026, error real visto en vivo, reportado por
    // el usuario tras el arreglo de arriba) — un error conocido de
    // Baileys/libsignal: pasa cuando todavía no terminó de armar la
    // "sender key" del grupo para este número recién vinculado (necesita
    // mandarle esa clave a cada participante del grupo antes de poder
    // cifrar el primer mensaje) — normalmente se resuelve solo en unos
    // segundos. En vez de perder el mensaje a la primera, se reintenta un
    // par de veces con una pausa cada vez más larga antes de darse por
    // vencido y recién ahí registrar el error.
    const esFaltaDeSesion = /no sessions/i.test(e.message || '');
    if (esFaltaDeSesion && intento < 3) {
      console.log('[whatsappBot] "No sessions" al mandar al grupo ' + jid + ' (intento ' + intento + '/3) — reintentando en ' + (3 * intento) + 's, es normal recién vinculado el número...');
      await new Promise(r => setTimeout(r, 3000 * intento));
      return avisar(sock, jid, texto, intento + 1);
    }

    // "not-acceptable" (16-09-2026, error real reportado por el usuario:
    // "el actualizador automatico... no hace nada") — ver el comentario
    // grande de CACHE_METADATA_GRUPOS más arriba: la causa más
    // documentada es una metadata de grupo vieja/incompleta al armar el
    // mensaje. Antes de reintentar, se descarta la metadata cacheada de
    // ESTE grupo (si la próxima vez sigue fallando igual, al menos no es
    // por seguir insistiendo con la misma lista vieja de participantes).
    const esNoAceptable = /not-acceptable/i.test(e.message || '');
    if (esNoAceptable && intento < 3) {
      invalidarCacheMetadataGrupo(jid);
      console.log('[whatsappBot] "not-acceptable" al mandar al grupo ' + jid + ' (intento ' + intento + '/3) — se descartó la metadata cacheada de este grupo y se reintenta en ' + (3 * intento) + 's...');
      await new Promise(r => setTimeout(r, 3000 * intento));
      return avisar(sock, jid, texto, intento + 1);
    }

    estadoConexion.ultimoErrorEnvio = { en: new Date().toISOString(), jid, mensaje: e.message, detalle: extraerDetalleError(e) };
    console.error('[whatsappBot] No se pudo mandar un aviso al grupo de WhatsApp (jid ' + jid + '):', e.message, JSON.stringify(estadoConexion.ultimoErrorEnvio.detalle));
  }
}

// Igual que avisar() pero con una FOTO (PNG en un Buffer) y un texto corto abajo — la usa el
// "corte semana" para mandar el balance de la semana. Es un extra: si falla, solo queda en el
// log (el corte de texto ya salió completo).
async function avisarFoto(sock, jid, imagen, caption, intento = 1) {
  try {
    if (!sock || !jid || !imagen) return;
    await sock.sendMessage(jid, { image: imagen, caption: caption || '' });
  } catch (e) {
    if (/no sessions/i.test(e.message || '') && intento < 3) {
      await new Promise(r => setTimeout(r, 3000 * intento));
      return avisarFoto(sock, jid, imagen, caption, intento + 1);
    }
    console.error('[whatsappBot] No se pudo mandar la foto al grupo ' + jid + ':', e.message);
  }
}

// Ayudas que el bot de jugadas del chat necesita de este archivo (quién es el remitente real y quién es administrador). Las usan
// tanto la conexión general como las conexiones propias por grupo (whatsappSesionesGrupo.js).
function normalizarIdentidadWhatsApp(jid, dominio = 's.whatsapp.net') {
  if (typeof jid !== 'string') return null;
  const id = jid.trim();
  if (/^\+?\d+$/.test(id)) return id.replace(/^\+/, '') + '@' + dominio;
  const partes = /^(\d+)(?::\d+)?@(s\.whatsapp\.net|c\.us|lid|hosted|hosted\.lid)$/.exec(id);
  if (!partes) return null;
  const servidor = partes[2].endsWith('lid') ? 'lid' : 's.whatsapp.net';
  return partes[1] + '@' + servidor;
}

function crearAyudasJugadasChat(sock, msg) {
  return {
    resolverRemitente: jid => resolverNumeroRealDelRemitente(sock, msg, jid),
    esAdministradorDelChat: async (jidReal, fromMe, informarError = false) => {
      const chat = msg.key && msg.key.remoteJid;
      if (!chat || !sock || typeof sock.groupMetadata !== 'function') return false;
      const clave = msg.key;
      const candidatos = [
        clave.participant, clave.participantAlt, clave.participantPn, clave.senderPn, jidReal,
        normalizarIdentidadWhatsApp(clave.participantLid, 'lid'),
        normalizarIdentidadWhatsApp(clave.senderLid, 'lid')
      ];
      if (fromMe) {
        candidatos.push(sock.user?.id, normalizarIdentidadWhatsApp(sock.user?.lid, 'lid'), sock.user?.jid, sock.user?.phoneNumber);
      }
      const remitente = new Set(candidatos.map(jid => normalizarIdentidadWhatsApp(jid)).filter(Boolean));
      if (!remitente.size) return false;
      const coincide = (...jids) => jids.some(jid => remitente.has(normalizarIdentidadWhatsApp(jid)));
      try {
        const metadata = await sock.groupMetadata(chat);
        if (coincide(metadata?.owner, metadata?.ownerJid, metadata?.ownerPn,
          normalizarIdentidadWhatsApp(metadata?.ownerLid, 'lid'))) return true;
        return !!metadata?.participants?.some(p =>
          (p.admin === 'admin' || p.admin === 'superadmin' || p.isAdmin === true || p.isSuperAdmin === true) &&
          coincide(p.id, normalizarIdentidadWhatsApp(p.lid, 'lid'), p.jid, p.phoneNumber, p.pn)
        );
      } catch (e) {
        if (informarError) throw e;
        return false;
      }
    },
    esAdministrador: async (grupo, jidReal, fromMe) => {
      if (fromMe) return true; // el propio número del bot (el dueño escribiendo desde su teléfono)
      if (!grupo.comandos_whatsapp_habilitado) return false;
      const conf = normalizarTelefono(grupo.comandos_whatsapp_numero);
      return !!conf && telefonoDeParticipante(jidReal) === conf;
    }
  };
}

async function extraerTexto(msg) {
  if (!msg || !msg.message) return null;
  return (
    msg.message.conversation ||
    (msg.message.extendedTextMessage && msg.message.extendedTextMessage.text) ||
    null
  );
}

// El corazón del envío en vivo: re-procesa la sábana guardada de un día
// (que consulta los resultados de los partidos EN VIVO cada vez que se
// llama) y, según whatsappResumenDia.decidirAccion(), no hace nada / manda
// la actualización / cierra el día con listado + totales.
//
// `sock`/`jid` son quién manda el mensaje y a qué grupo — se pasan
// aparte (en vez de sacarlos de adentro de esta función) porque tanto el
// botón manual del panel como los comandos de chat (ambos sacan el jid
// de grupos.whatsapp_grupo_jid) necesitan llamar esta misma función,
// siempre con forzar:true (18-09-2026: ya no existe ningún llamador
// automático — ver la advertencia grande al principio del archivo).
async function procesarDiaAbierto(sock, grupoId, jid, fecha, { forzar = false, cierreCompleto = false } = {}) {
  const estadoDia = await whatsappDiaEstado.obtenerEstadoDia(grupoId, fecha);
  if (!estadoDia || !estadoDia.ultimoTexto) {
    return { accion: 'SIN_SABANA', motivo: 'Todavía no se cargó ninguna sábana para esta fecha.' };
  }

  let resp;
  try {
    resp = await procesarSabana(grupoId, estadoDia.ultimoTexto, fecha);
  } catch (e) {
    console.error('[whatsappBot] procesarDiaAbierto: no se pudo reprocesar la sábana guardada (grupo ' + grupoId + ', fecha ' + fecha + '):', e.message);
    return { accion: 'ERROR', error: e.message };
  }

  const hashActual = whatsappResumenDia.calcularHashTickets(resp.tickets);
  const todosResueltos = whatsappResumenDia.todosLosTicketsResueltos(resp.tickets);
  const accion = whatsappResumenDia.decidirAccion({
    ahora: Date.now(),
    // (07-09-2026 — nota histórica: esto se escribió cuando todavía
    // existía un reloj de fondo automático, sacado el 18-09-2026; hoy
    // `forzar` siempre llega en true desde los únicos 2 llamadores que
    // quedan, así que este throttle de 1 hora ya no bloquea nada en la
    // práctica, pero se deja la lógica tal cual por si algún día hace
    // falta retomar un envío automático) — OJO, a propósito NO se manda
    // `estadoDia.ultimaVerificacionEn` acá para esta cuenta de tiempo.
    // `ultimoEnvioResumenEn` en cambio SOLO se actualiza cuando de verdad
    // se manda un mensaje (registrarEnvioResumen, más abajo) — ver el
    // comentario grande en whatsappResumenDia.js.
    ultimoEnvioEn: estadoDia.ultimoEnvioResumenEn,
    sabanaFinalEn: estadoDia.sabanaFinalEn,
    hashActual,
    ultimoHashResumen: estadoDia.ultimoHashResumen,
    todosResueltos,
    forzar,
    cierreYaEnviado: !!estadoDia.cierreEnviadoEn
  });

  // Esto se actualiza cada vez que alguien pide el resumen (botón o
  // comando) — es solo para que el panel pueda mostrar "Última
  // verificación: hace 3 minutos"; el throttle de 1 hora de arriba ya NO
  // depende de este valor (ver el comentario de `ultimoEnvioEn`).
  await whatsappDiaEstado.registrarVerificacion(grupoId, fecha);

  if (accion === 'ESPERAR' || accion === 'NADA_QUE_ENVIAR') {
    return { accion };
  }

  if (accion === 'ENVIAR_ACTUALIZACION') {
    const nombreGrupo = await obtenerNombreGrupo(grupoId);
    const texto = generarTextoListadoSabana(resp, { esFinal: false, nombreGrupo });
    await avisar(sock, jid, texto);
    await whatsappDiaEstado.registrarEnvioResumen(grupoId, fecha, hashActual);
    return { accion, resp };
  }

  if (accion === 'ENVIAR_CIERRE' && cierreCompleto) {
    // (09-10-2026, a pedido del usuario: que apenas llegue SABANA FINAL y todo esté resuelto salga
    // solo el cierre completo — sábana final, totales del día, total de la semana y foto — sin
    // esperar la medianoche). Es el mismo cierre del job nocturno; ambos "reclaman" el día en la
    // base (cierre_nocturno_en), así que un grupo nunca lo recibe dos veces.
    const r = await cerrarDiaCompleto(sock, grupoId, jid, fecha);
    return r.accion === 'CERRADO' ? { accion: 'ENVIAR_CIERRE', resp: r.resp } : r;
  }

  if (accion === 'ENVIAR_CIERRE') {
    const nombreGrupo = await obtenerNombreGrupo(grupoId);
    const textoListado = generarTextoListadoSabana(resp, { esFinal: true, nombreGrupo });
    await avisar(sock, jid, textoListado);
    const textoTotales = generarTextoTotalesDia(resp);
    await avisar(sock, jid, textoTotales);
    await whatsappDiaEstado.registrarEnvioResumen(grupoId, fecha, hashActual);
    await whatsappDiaEstado.marcarCierreEnviado(grupoId, fecha);
    // =================================================================
    // (07-09-2026, a pedido del usuario: "que la sabana automatica
    // funcione como la manual en todo sentido... el balance del dia de la
    // casa arreisgado todo porcentaje si lleva y todo eso") — con una
    // sábana manual, este es justo el momento en el que el Grupo aprieta
    // "💾 Guardar Día" a mano, ya con los saldos finales a la vista (ver
    // guardarDia() en app.js). Acá el equivalente es automático: en
    // cuanto el día está cerrado de verdad (SABANA FINAL + todos los
    // tickets con resultado, el listado final y los totales YA se
    // mandaron arriba), se confirma solo — así Balance General/%
    // Devueltos lo muestran como un día oficial sin que el Grupo tenga
    // que entrar al panel a apretar el botón. guardarEnHistorial() (ver
    // historial.js) ya guardó estos mismos registros un poco más arriba,
    // dentro de procesarSabana() — confirmarDia() solo le pone el sello
    // de "esta versión es la oficial" encima de lo que ya quedó guardado.
    // Si algo cambiara después (ej. una corrección manual de un ticket ya
    // cerrado), se desconfirma sola igual que cualquier otro día — ver
    // desconfirmarDia() en historial.js.
    // =================================================================
    try {
      await confirmarDia(grupoId, fecha);
    } catch (e) {
      console.error('[whatsappBot] Día cerrado pero no se pudo confirmar solo en Balance General (grupo ' + grupoId + ', fecha ' + fecha + '):', e.message);
    }
    console.log('[whatsappBot] Día cerrado (grupo ' + grupoId + ', fecha ' + fecha + '): listado final + totales mandados, y confirmado en Balance General.');
    return { accion, resp };
  }

  return { accion };
}

// =================================================================
// COMANDOS DE CHAT (09-09-2026, a pedido del usuario — ver la nota
// grande en whatsappTrigger.detectarComando). A diferencia de "SABANA DE
// JUGADAS" (que CARGA algo nuevo), estos 4 comandos solo piden una
// ACCIÓN sobre lo que ya está guardado — ninguno toca
// tickets_historial/procesarSabana salvo por reprocesar (nunca insertar)
// la sábana YA guardada del día, igual que ya hacía procesarDiaAbierto.
//
// "Quién puede mandar estos comandos": igual que "SABANA DE JUGADAS" de
// siempre — cualquiera que escriba en el grupo de WhatsApp VINCULADO Y
// con el servicio contratado (grupoIdPorJid exige ambas cosas, ver
// sabanasPendientesWhatsapp.js). No se agregó ninguna restricción extra
// de "solo tal número" porque el usuario no lo pidió explícitamente al
// contestar las preguntas de esta función — si más adelante hace falta
// limitarlo a un número puntual, se puede agregar comparando
// remitente/msg.key.participant contra un número autorizado guardado en
// el grupo.
// =================================================================

// "actualizar sabana" / "actualizar juegos" / "act": revisa de nuevo los
// resultados en vivo y reenvía el listado de HOY (con los íconos que ya
// correspondan) — reusa procesarDiaAbierto con forzar:true, EXACTAMENTE
// lo mismo que hace el botón "📤 Enviar resumen ahora" del panel, nada
// nuevo que probar aparte de esto.
async function manejarComandoActualizar(sock, grupoId, jid) {
  const fecha = fechaVenezuelaHoy(); // hora de Venezuela (UTC-4), no UTC
  const resultado = await procesarDiaAbierto(sock, grupoId, jid, fecha, { forzar: true });
  if (resultado && resultado.accion === 'SIN_SABANA') {
    await avisar(sock, jid, '⚠️ Todavía no se cargó ninguna sábana de jugadas para hoy (' + formatFechaAviso(fecha) + ').');
  } else if (resultado && resultado.accion === 'ERROR') {
    await avisar(sock, jid, '⚠️ No se pudo actualizar la sábana de hoy: ' + resultado.error);
  }
  return resultado;
}

// "saldo final" / "saldo del dia" (09-09-2026, semántica exacta a pedido
// del usuario: "solo si la sabana ya tiene todas las jugadas con sus
// resultados, si llego a pedir saldo final o saldo del dia y aun quedan
// juegos sin resultados, enviame de nuevo la sabana verificando si ya
// todos los juegos estan listos... si estan listos colcoale sus signos
// calculalos y despues envias saldos totales, si aun faltan juegos
// emvia la sabana y posterior un mensaje indicando que faltan jugadas
// por decidirse").
//
// A PROPÓSITO esto NO reusa whatsappResumenDia.decidirAccion() — esa
// función exige sabanaFinalEn && todosResueltos para el cierre (ver la
// nota grande en whatsappResumenDia.js); este comando cierra con
// SOLAMENTE todosResueltos, sin importar si llegó o no "SABANA DE
// JUGADAS FINAL". Tampoco marca el día como cerrado
// (marcarSabanaFinalRecibida/marcarCierreEnviado) — a propósito: el
// usuario puede pedir "saldo del día" como una CONSULTA en cualquier
// momento, y si más tarde llegan más jugadas para esa misma fecha (el
// día nunca recibió "SABANA DE JUGADAS FINAL" de verdad), tienen que
// poder seguir entrando sin que este comando haya dejado el día
// bloqueado. Sí se confirma el día en Balance General
// (confirmarDia — "como termine el dia") cuando todo está resuelto,
// igual que en el cierre automático — si más tarde cambia algo, se
// desconfirma sola (ver desconfirmarDia en historial.js).
async function manejarComandoSaldoDia(sock, grupoId, jid) {
  const fecha = fechaVenezuelaHoy(); // hora de Venezuela (UTC-4), no UTC
  const estadoDia = await whatsappDiaEstado.obtenerEstadoDia(grupoId, fecha);
  if (!estadoDia || !estadoDia.ultimoTexto) {
    await avisar(sock, jid, '⚠️ Todavía no se cargó ninguna sábana de jugadas para hoy (' + formatFechaAviso(fecha) + ').');
    return { accion: 'SIN_SABANA' };
  }

  let resp;
  try {
    resp = await procesarSabana(grupoId, estadoDia.ultimoTexto, fecha);
  } catch (e) {
    console.error('[whatsappBot] manejarComandoSaldoDia: no se pudo reprocesar la sábana de hoy (grupo ' + grupoId + '):', e.message);
    await avisar(sock, jid, '⚠️ No se pudo revisar la sábana de hoy: ' + e.message);
    return { accion: 'ERROR', error: e.message };
  }

  const todosResueltos = whatsappResumenDia.todosLosTicketsResueltos(resp.tickets);
  const hashActual = whatsappResumenDia.calcularHashTickets(resp.tickets);
  const nombreGrupo = await obtenerNombreGrupo(grupoId);

  if (!todosResueltos) {
    const textoListado = generarTextoListadoSabana(resp, { esFinal: false, nombreGrupo });
    await avisar(sock, jid, textoListado);
    await avisar(sock, jid, '⏳ Todavía faltan jugadas por decidirse o juegos por terminar — apenas todos tengan resultado, vuelve a pedir *saldo final*/*saldo del día* para ver los totales.');
    await whatsappDiaEstado.registrarEnvioResumen(grupoId, fecha, hashActual);
    return { accion: 'FALTAN_JUEGOS', resp };
  }

  const textoListado = generarTextoListadoSabana(resp, { esFinal: true, nombreGrupo });
  await avisar(sock, jid, textoListado);
  const textoTotales = generarTextoTotalesDia(resp);
  await avisar(sock, jid, textoTotales);
  await whatsappDiaEstado.registrarEnvioResumen(grupoId, fecha, hashActual);
  try {
    await confirmarDia(grupoId, fecha);
  } catch (e) {
    console.error('[whatsappBot] manejarComandoSaldoDia: no se pudo confirmar el día en Balance General (grupo ' + grupoId + ', fecha ' + fecha + '):', e.message);
  }
  return { accion: 'TOTALES_ENVIADOS', resp };
}

// Arma y manda los 2 mensajes de un cliente puntual ("balance" y, si
// tuvo algo de comisión en la semana, "% aparte") — usado tanto por
// "corte semana" (todos los clientes) como por "saldo total semana
// <nombre>" (uno solo), para no duplicar el criterio de cuándo mandar
// el segundo mensaje.
async function enviarCorteClienteSemana(sock, jid, nombreCliente, datosCliente) {
  const datos = datosCliente || { porFecha: {}, totalResultado: 0, totalComision: 0 };
  await avisar(sock, jid, generarTextoBalanceSemanalCliente(nombreCliente, datos));
  if (Math.abs(datos.totalComision) > 0.001) {
    await avisar(sock, jid, generarTextoPorcentajeSemanalCliente(nombreCliente, datos));
  }
}

// "corte semana" / "saldo semana" / "saldo semanal": el desglose de la
// semana actual (lunes a domingo) de CADA cliente registrado (activo) en
// el grupo, 2 mensajes por cliente por separado (09-09-2026, a pedido
// del usuario, ver la nota grande en balanceGeneral.
// calcularBalanceSemanalPorCliente).
async function manejarComandoCorteSemana(sock, grupoId, jid, { fecha } = {}) {
  // `fecha` (opcional): la semana que contiene ese día. Lo usa el cierre nocturno — a las 00:30 de un
  // lunes hay que cerrar la semana que terminó ayer (domingo), no la semana nueva que recién arranca.
  const { desde, hasta } = calcularSemana(fecha || fechaVenezuelaHoy());
  const { porcentajesPropios, avalesMap, modeloComision, tiersComision, modelosComisionPorCliente } = await cargarConfigGrupo(grupoId);
  const configComision = { modelo: modeloComision, tiers: tiersComision, modelosPorCliente: modelosComisionPorCliente };
  const { porCliente, totalPorFecha } = await calcularBalanceSemanalPorCliente(grupoId, desde, hasta, porcentajesPropios, avalesMap, configComision);

  // 08-10-2026, a pedido del usuario: solo los clientes que tuvieron
  // movimiento esta semana (calcularBalanceSemanalPorCliente ya deja
  // fuera a quien no tuvo nada), y al final el total por día del grupo.
  const nombres = Object.keys(porCliente).filter(n => Object.keys(porCliente[n].porFecha || {}).length > 0).sort();

  if (nombres.length === 0) {
    await avisar(sock, jid, '⚠️ No hay jugadas esta semana en este grupo.');
    return { accion: 'SIN_JUGADAS_SEMANA' };
  }

  for (const nombre of nombres) {
    await enviarCorteClienteSemana(sock, jid, nombre, porCliente[nombre]);
  }

  const fechasConJugadas = [];
  nombres.forEach(n => Object.keys(porCliente[n].porFecha).forEach(f => { if (!fechasConJugadas.includes(f)) fechasConJugadas.push(f); }));
  await avisar(sock, jid, generarTextoTotalGrupoSemanal(totalPorFecha, fechasConJugadas));

  // 08-10-2026, a pedido del usuario: después del total del grupo, la foto del balance de la
  // semana (apostado / ganado / perdido / polla / traspasos / saldo de cada cliente con jugadas).
  const fotos = await generarFotosSaldosSemana({ grupoId, desde, hasta, porCliente });
  for (let i = 0; i < fotos.length; i++) {
    await avisarFoto(sock, jid, fotos[i], i === 0 ? '📊 Balance de la semana' : '');
  }
  return { accion: 'CORTE_SEMANA_ENVIADO', clientes: nombres.length, fotos: fotos.length };
}

// "saldo total semana <nombre>" / "total semana <nombre>": lo mismo de
// arriba pero de un solo cliente — busca sin importar tildes/mayúsculas
// (los nombres de cliente en el sistema siempre se guardan en MAYÚSCULAS,
// ver routes/jugadores.js).
async function manejarComandoSaldoCliente(sock, grupoId, jid, nombreBuscado) {
  const { desde, hasta } = calcularSemana(fechaVenezuelaHoy());
  const { porcentajesPropios, avalesMap, modeloComision, tiersComision, modelosComisionPorCliente, jugadores } = await cargarConfigGrupo(grupoId);

  const buscadoNormalizado = quitarTildes(nombreBuscado.trim().toLowerCase());
  const jugador = jugadores.find(j => quitarTildes(String(j.nombre || '').trim().toLowerCase()) === buscadoNormalizado);
  const configComision = { modelo: modeloComision, tiers: tiersComision, modelosPorCliente: modelosComisionPorCliente };
  const { porCliente } = await calcularBalanceSemanalPorCliente(grupoId, desde, hasta, porcentajesPropios, avalesMap, configComision);

  // Si no está registrado como jugador PERO sí aparece con movimiento
  // esta semana (ej. un cliente ya dado de baja), se busca también por
  // nombre normalizado adentro de porCliente antes de rendirse.
  let nombreCliente = jugador ? jugador.nombre : null;
  if (!nombreCliente) {
    nombreCliente = Object.keys(porCliente).find(n => quitarTildes(n.trim().toLowerCase()) === buscadoNormalizado) || null;
  }

  if (!nombreCliente) {
    await avisar(sock, jid, '⚠️ No encontré ningún cliente registrado como "' + nombreBuscado.trim() + '".');
    return { accion: 'CLIENTE_NO_ENCONTRADO' };
  }

  await enviarCorteClienteSemana(sock, jid, nombreCliente, porCliente[nombreCliente]);
  return { accion: 'SALDO_CLIENTE_ENVIADO', cliente: nombreCliente };
}

// =================================================================
// CIERRE COMPLETO DE UN DÍA (08-10-2026, a pedido del usuario: "al comprobar la sabana que ya no
// tengan mas jugadas por resolver y ya sean pasadas las 12:00am del dia siguiente... ve cerrando
// todos los grupos con sabanas activas, me vas a pasar en orden por grupo: su sabana con todos los
// juegos resueltos, sus totales del dia, totales semana de jugadores activos, la foto").
//
// Lo llama el cierre nocturno (cierreNocturno.js) una vez por grupo. Si TODAVÍA falta algún juego
// por resolver no manda nada y devuelve FALTAN_JUEGOS (el próximo chequeo lo vuelve a intentar).
// Cuando todo está resuelto, "reclama" el cierre en la base (cierre_nocturno_en) ANTES de mandar,
// así aunque el servidor se reinicie o dos chequeos se solapen, un grupo nunca recibe el cierre
// dos veces. Orden de lo que se manda: listado final → totales del día → corte de la semana (solo
// clientes con jugadas + total del grupo) → foto del balance.
// =================================================================
async function cerrarDiaCompleto(sock, grupoId, jid, fecha) {
  const estadoDia = await whatsappDiaEstado.obtenerEstadoDia(grupoId, fecha);
  if (!estadoDia || !estadoDia.ultimoTexto) return { accion: 'SIN_SABANA' };

  let resp;
  try {
    resp = await procesarSabana(grupoId, estadoDia.ultimoTexto, fecha);
  } catch (e) {
    console.error('[whatsappBot] cerrarDiaCompleto: no se pudo reprocesar la sábana (grupo ' + grupoId + ', fecha ' + fecha + '):', e.message);
    return { accion: 'ERROR', error: e.message };
  }
  if (!resp.tickets || resp.tickets.length === 0) return { accion: 'SIN_SABANA' };

  if (!whatsappResumenDia.todosLosTicketsResueltos(resp.tickets)) {
    const abiertos = resp.tickets.filter(t => whatsappResumenDia.ESTADOS_ABIERTOS.includes(t.estado));
    return {
      accion: 'FALTAN_JUEGOS',
      pendientes: abiertos.length,
      // Para avisarle al dueño QUÉ jugadas no se pudieron resolver y en qué estado quedaron.
      detalle: abiertos.map(t => ({ cliente: t.cliente, ticket: t.ticket, estado: t.estado, jugadas: Array.isArray(t.jugadas) ? t.jugadas.map(String) : [] }))
    };
  }

  const reclamado = await whatsappDiaEstado.reclamarCierreNocturno(grupoId, fecha);
  if (!reclamado) return { accion: 'YA_CERRADO' };

  const nombreGrupo = await obtenerNombreGrupo(grupoId);
  await avisar(sock, jid, generarTextoListadoSabana(resp, { esFinal: true, nombreGrupo }));
  await avisar(sock, jid, generarTextoTotalesDia(resp));
  await whatsappDiaEstado.registrarEnvioResumen(grupoId, fecha, whatsappResumenDia.calcularHashTickets(resp.tickets));
  if (!estadoDia.cierreEnviadoEn) await whatsappDiaEstado.marcarCierreEnviado(grupoId, fecha);
  try {
    await confirmarDia(grupoId, fecha);
  } catch (e) {
    console.error('[whatsappBot] cerrarDiaCompleto: no se pudo confirmar el día en Balance General (grupo ' + grupoId + ', fecha ' + fecha + '):', e.message);
  }
  try {
    await manejarComandoCorteSemana(sock, grupoId, jid, { fecha });
  } catch (e) {
    console.error('[whatsappBot] cerrarDiaCompleto: falló el corte de la semana (grupo ' + grupoId + '):', e.message);
    await avisar(sock, jid, '⚠️ No se pudo armar el corte de la semana: ' + e.message);
  }
  console.log('[whatsappBot] Cierre nocturno completo (grupo ' + grupoId + ', fecha ' + fecha + ').');
  return { accion: 'CERRADO', resp };
}

// "link <cliente>" (17-11-2026): manda el mensaje con el link de saldo del cliente (ver services/linkClienteChat.js).
async function manejarComandoLinkCliente(sock, grupoId, jid, nombreBuscado) {
  const texto = await require('./linkClienteChat').responderLinkCliente(grupoId, nombreBuscado);
  await avisar(sock, jid, texto);
  return { accion: 'LINK_CLIENTE', texto };
}

async function manejarComando(sock, grupoId, jid, comando) {
  try {
    if (comando.tipo === 'actualizar_sabana') return await manejarComandoActualizar(sock, grupoId, jid);
    if (comando.tipo === 'saldo_dia') return await manejarComandoSaldoDia(sock, grupoId, jid);
    if (comando.tipo === 'corte_semana') return await manejarComandoCorteSemana(sock, grupoId, jid);
    if (comando.tipo === 'saldo_cliente') return await manejarComandoSaldoCliente(sock, grupoId, jid, comando.nombre);
    if (comando.tipo === 'link_cliente') return await manejarComandoLinkCliente(sock, grupoId, jid, comando.nombre);
  } catch (e) {
    console.error('[whatsappBot] Error al procesar el comando "' + comando.tipo + '" (grupo ' + grupoId + '):', e);
    await avisar(sock, jid, '⚠️ Ocurrió un error al procesar ese comando: ' + e.message);
  }
}

async function manejarMensajeEntrante(sock, msg) {
  try {
    const remoteJid = msg.key && msg.key.remoteJid;
    if (!remoteJid || !remoteJid.endsWith('@g.us')) return; // solo grupos, no chats 1 a 1

    // OJO (04-09-2026, a pedido del usuario): NO se descartan los mensajes
    // "fromMe" (mandados desde el MISMO número que escaneó el QR y corre
    // el bot). Antes se ignoraban a propósito — la idea original era
    // evitar que el bot reprocesara sus propios avisos/resúmenes — pero
    // eso también bloqueaba al usuario cuando él mismo (desde ese mismo
    // número) era quien mandaba la "SABANA DE JUGADAS" al grupo. Es
    // seguro sacar el filtro: los mensajes que el propio bot manda
    // (avisos, listados, totales — ver planoWhatsAppTexto.js) NUNCA
    // arrancan con "SABANA DE JUGADAS", así que detectarTriggerSabana()
    // de abajo los descarta solo, sin necesidad de fijarse en fromMe.

    const texto = await extraerTexto(msg);
    if (!texto) return;

    // BOT DE JUGADAS DEL CHAT — HIPISMO (17-11-2026): si este grupo tiene el servicio (Súper-admin), el bot lee las jugadas que
    // publican los clientes, empareja las respuestas, cuida el pozo y arma el plano. No interfiere con "SABANA DE JUGADAS" ni con los
    // comandos de Deportes: lo que no le toca, sigue su camino de siempre.
    try {
      await require('./hipismoJugadasChatBot').intentar({
        sock, msg, remoteJid, texto,
        ayudas: crearAyudasJugadasChat(sock, msg)
      });
    } catch (e) {
      console.error('[whatsappBot] Error en el bot de jugadas del chat (no afecta a lo demás):', e.message);
    }

    const { esSabana, esFinal, fecha: fechaDetectada, fechaEncontrada, textoLimpio } = detectarTriggerSabana(texto);

    // Comandos de chat cortos (09-09-2026: "actualizar sabana"/"act",
    // "saldo final"/"saldo del dia", "corte semana", "saldo total semana
    // <nombre>") — nunca coinciden con "SABANA DE JUGADAS...", así que se
    // prueban solo cuando el mensaje NO es una sábana.
    if (!esSabana) {
      const comando = detectarComando(texto);
      if (!comando) return;
      // Mismo criterio que "SABANA DE JUGADAS": exige un grupo con este
      // JID vinculado Y el servicio contratado (ambas cosas exclusivas
      // de Súper-admin) — sin eso, se ignora en silencio, igual que
      // cualquier otro mensaje suelto en un grupo sin el servicio.
      const grupoId = await grupoIdPorJid(remoteJid);
      if (!grupoId) return;
      // Segunda capa, EXCLUSIVA de los comandos (09-09-2026): solo el
      // número que el Súper-admin cargó y dejó habilitado para este
      // grupo puede disparar "act"/"saldo final"/"corte semana"/"saldo
      // total semana <nombre>" — cualquier otro participante del mismo
      // grupo se ignora en silencio (no se le avisa "no autorizado", para
      // no confirmarle a nadie que este número sí es especial).
      const remitenteComandoCrudo = (msg.key && msg.key.participant) || remoteJid;
      const remitenteComando = await resolverNumeroRealDelRemitente(sock, msg, remitenteComandoCrudo);
      const autorizado = await estaAutorizadoParaComandos(grupoId, remitenteComando);
      if (!autorizado) return;
      await manejarComando(sock, grupoId, remoteJid, comando);
      return;
    }

    // grupoIdPorJid() (04-09-2026) exige AMBAS cosas: un grupo con este
    // JID vinculado Y whatsapp_habilitado=true — ambas exclusivas del
    // Súper-admin (ver la nota grande en sabanasPendientesWhatsapp.js).
    const grupoId = await grupoIdPorJid(remoteJid);
    if (!grupoId) {
      console.log('[whatsappBot] Mensaje "SABANA DE JUGADAS" recibido de un grupo de WhatsApp sin ningún grupo del sistema vinculado Y con el servicio contratado (JID: ' + remoteJid + '). Se ignora. Eso se activa desde Súper-admin (detalle del Grupo → "📲 Sábana automática por WhatsApp").');
      return;
    }

    const remitente = (msg.key && msg.key.participant) || remoteJid;
    const remitenteNombre = msg.pushName || null;

    // Cordón de seguridad (04-09-2026, a pedido del usuario): la fecha
    // tiene que venir SÍ o SÍ en la línea de abajo de "SABANA DE
    // JUGADAS". Si no está o no se pudo leer, el mensaje se rechaza acá
    // mismo — el bot nunca asume el día de hoy por su cuenta, para no
    // cargar sin querer la sábana en la fecha equivocada.
    if (!fechaEncontrada) {
      const pendiente = await crearPendiente(grupoId, { texto: textoLimpio, fechaDetectada: null, remitente, remitenteNombre });
      await marcarError(grupoId, pendiente.id, 'Falta la fecha (o no se pudo leer) en la línea de abajo de "SABANA DE JUGADAS".');
      await avisar(sock, remoteJid, '⚠️ No se pudo leer la fecha. Recuerda el formato:\n*SABANA DE JUGADAS*\nDD-MM-YYYY\n(las jugadas...)\n\nVuelve a mandar el mensaje con la fecha en la línea de abajo del disparador.');
      return;
    }
    const fecha = fechaDetectada;

    const pendiente = await crearPendiente(grupoId, { texto: textoLimpio, fechaDetectada: fecha, remitente, remitenteNombre });

    const estadoDiaPrevio = await whatsappDiaEstado.obtenerEstadoDia(grupoId, fecha);

    // El día ya se cerró con "SABANA DE JUGADAS FINAL" — no se aceptan
    // más actualizaciones de sábana (sí se sigue aceptando otro "SABANA
    // DE JUGADAS FINAL", para el caso de duplicado, que se maneja aparte
    // abajo).
    if (estadoDiaPrevio && estadoDiaPrevio.sabanaFinalEn && !esFinal) {
      await marcarError(grupoId, pendiente.id, 'Se ignoró: la fecha ' + fecha + ' ya fue cerrada con SABANA DE JUGADAS FINAL. No se aceptan más actualizaciones de sábana para esa fecha.');
      await avisar(sock, remoteJid, '⚠️ La fecha ' + formatFechaAviso(fecha) + ' ya fue cerrada con *SABANA DE JUGADAS FINAL* — este mensaje se ignoró. Si hace falta corregir algo, hazlo desde el panel.');
      return;
    }

    if (esFinal) {
      const { yaEstabaCerrado } = await whatsappDiaEstado.marcarSabanaFinalRecibida(grupoId, fecha);
      if (yaEstabaCerrado) {
        await marcarError(grupoId, pendiente.id, 'Duplicado: ya se había recibido SABANA DE JUGADAS FINAL para la fecha ' + fecha + '.');
        await avisar(sock, remoteJid, '⚠️ Ya se había recibido *SABANA DE JUGADAS FINAL* para la fecha ' + formatFechaAviso(fecha) + ' — este mensaje se ignoró (duplicado).');
        return;
      }
    }

    // OJO: a procesarSabana() nunca se le manda el mensaje completo — se
    // le sacan antes las primeras dos líneas (la del disparador, "SABANA
    // DE JUGADAS.../...FINAL", y la de la fecha justo abajo), porque el
    // parser no las reconoce como nada y las deja como un ticket
    // fantasma bajo "GENERAL" con estado "FALTA CERRAR EN SÁBANA", que
    // cuenta como "abierto" para siempre (ver quitarLineaTrigger() en
    // whatsappTrigger.js — sin esto, ningún día llegaría jamás a
    // "todosLosTicketsResueltos" y el cierre no se mandaría nunca). Un
    // "SABANA DE JUGADAS FINAL" muchas veces es SOLO esas dos líneas, sin
    // ninguna jugada abajo — en ese caso el cuerpo queda vacío,
    // procesarSabana() no encuentra ningún ticket, y eso está bien: no
    // es un error, más abajo se decide que es un cierre sin contenido
    // nuevo.
    const cuerpoSabana = quitarLineaTrigger(textoLimpio);
    let resultadoParseo = null;
    let motivoError = null;
    try {
      const resp = await procesarSabana(grupoId, cuerpoSabana, fecha);
      // OJO: "resp.tickets.length > 0" NO alcanza para saber si el
      // mensaje traía una jugada de verdad — cualquier línea que el
      // parser no reconoce (un typo, una nota, texto suelto) igual
      // termina como un ticket bajo el cliente "GENERAL" con arriesga:0
      // (para no perder esa línea sin más). Un ticket REAL siempre
      // arriesga algo — por eso se exige al menos uno con arriesga > 0.
      const hayTicketsReales = resp && Array.isArray(resp.tickets) && resp.tickets.some(t => Number(t.arriesga) > 0);
      if (hayTicketsReales) {
        resultadoParseo = resp;
      } else {
        motivoError = 'no se reconoció ninguna jugada real en el mensaje';
      }
    } catch (e) {
      motivoError = e.message || String(e);
    }

    if (resultadoParseo) {
      await whatsappDiaEstado.registrarTextoRecibido(grupoId, fecha, cuerpoSabana);
      await marcarImportada(grupoId, pendiente.id);
      console.log('[whatsappBot] Sábana' + (esFinal ? ' FINAL' : '') + ' auto-importada (grupo ' + grupoId + ', fecha ' + fecha + ').');
    } else if (esFinal && estadoDiaPrevio && estadoDiaPrevio.ultimoTexto) {
      // Cierre "solo" (sin jugadas nuevas en el mensaje) -> se sigue con
      // la sábana que ya estaba cargada, no es un error.
      await descartarPendiente(grupoId, pendiente.id, 'Mensaje de cierre sin jugadas nuevas — se sigue usando la última sábana ya cargada para esta fecha' + (motivoError ? (' (' + motivoError + ')') : '') + '.');
    } else {
      await marcarError(grupoId, pendiente.id, motivoError || 'No se pudo leer ninguna jugada en el mensaje.');
      await avisar(sock, remoteJid, '⚠️ No se pudo leer la sábana: ' + (motivoError || 'no se reconoció ninguna jugada') + '\nRevisa el formato del mensaje y vuelve a mandarla.');
      await notificarProblema({
        jid: remoteJid, grupoId,
        titulo: 'No se pudo leer la sábana del ' + formatFechaAviso(fecha),
        detalle: 'Motivo: ' + (motivoError || 'no se reconoció ninguna jugada') + '\nRevisa el formato del mensaje y vuelve a mandarla.',
        clave: 'sabana|' + grupoId + '|' + fecha + '|' + (motivoError || '')
      });
      return; // sin una sábana válida cargada para hoy, no hay nada más que verificar/mandar
    }

    // (18-09-2026) El bot YA NO manda el resumen al grupo por su cuenta,
    // nunca — ver la advertencia grande al principio del archivo. La
    // sábana YA quedó importada arriba (eso nunca se toca); el resumen
    // se manda a mano con "📤 Enviar resumen ahora" desde el panel, o
    // con alguno de los 4 comandos de chat, cuando el Grupo quiera.
    console.log('[whatsappBot] Sábana' + (esFinal ? ' FINAL' : '') + ' leída e importada (grupo ' + grupoId + ', fecha ' + fecha + ') — el envío del resumen queda en pausa hasta que alguien lo pida con "📤 Enviar resumen ahora" o un comando de chat.');
  } catch (e) {
    console.error('[whatsappBot] Error al procesar un mensaje entrante (no se cae el bot, solo se pierde este mensaje puntual):', e);
    await notificarProblema({
      jid: msg && msg.key && msg.key.remoteJid,
      titulo: 'Error inesperado al procesar un mensaje',
      detalle: 'Motivo: ' + (e && e.message ? e.message : String(e)) + '\nEse mensaje no se cargó: vuelve a mandarlo y, si se repite, avísame.',
      clave: 'inesperado|' + (msg && msg.key && msg.key.remoteJid) + '|' + (e && e.message)
    });
  }
}

async function listarGruposDisponibles(sock) {
  try {
    const grupos = await sock.groupFetchAllParticipating();
    const lista = Object.values(grupos).map(g => ({ jid: g.id, nombre: g.subject }));
    estadoConexion.gruposDisponibles = lista;
    console.log('[whatsappBot] Grupos de WhatsApp a los que pertenece este número (copia el JID del que corresponda al Súper-admin, para que lo cargue en el detalle del Grupo → "📲 Sábana automática por WhatsApp"):');
    lista.forEach(g => console.log('  - "' + g.nombre + '" -> ' + g.jid));
  } catch (e) {
    console.error('[whatsappBot] No se pudo listar los grupos de WhatsApp:', e.message);
  }
}

// (15-09-2026, a pedido del usuario tras reportar "la sábana automática
// no está funcionando" — el problema real era que no tenía forma de
// conseguir el JID del grupo de WhatsApp del cliente sin buscarlo en los
// logs de Railway, el mismo problema que ya se había resuelto para el QR)
// — expone la MISMA lista que ya se arma sola en listarGruposDisponibles()
// para que Súper-admin la muestre como un desplegable (ver
// routes/superadmin.js) en vez de que el usuario tenga que copiar el JID
// a mano de la consola del servidor.
//
// `estadoConexion.gruposDisponibles` solo se llena UNA vez, justo cuando
// el bot termina de conectarse (ver "connection === 'open'" más abajo) —
// si el número se agrega a un grupo de WhatsApp nuevo DESPUÉS de esa
// conexión, ese grupo nuevo no va a aparecer hasta la próxima reconexión.
// Esta función fuerza una vuelta a preguntarle a WhatsApp ahora mismo
// (mismo pedido que ya hace listarGruposDisponibles, sin esperar a que el
// bot se reconecte solo) para cubrir justo ese caso.
async function refrescarGruposDisponibles() {
  if (!sockActual) {
    throw new Error('El bot no está conectado a WhatsApp en este momento — espera a que se reconecte y vuelve a intentar.');
  }
  await listarGruposDisponibles(sockActual);
  return estadoConexion.gruposDisponibles;
}

// (18-09-2026) Acá vivía el "reloj de fondo": cada 5 minutos revisaba
// TODOS los días abiertos de TODOS los grupos y, si correspondía, le
// mandaba solo una actualización al grupo — exactamente el tipo de envío
// automático, sin que nadie lo pida, que el usuario pidió sacar por
// completo ("desactiva el otro modo de sabana automatica, deja solo este
// que es mas cuidadoso, asi no tenemos tantas funciones inutiles en el
// programa"). Se sacó entero (`tickRelojDeFondo`/`iniciarRelojDeFondo`/
// `INTERVALO_RELOJ_MS`, y con eso también `whatsappDiaEstado.
// listarDiasAbiertos()`, que ya no tenía ningún otro llamador) — si hace
// falta retomarlo alguna vez, está en el historial de git de este
// archivo.

// Arranca el bot. Se llama UNA vez desde server.js, solo si
// WHATSAPP_BOT_ACTIVADO=true. Si algo falla acá adentro, el error se
// propaga hacia quien llamó (server.js lo atrapa con .catch para que
// nunca tumbe el resto del servidor).
async function iniciarBotWhatsApp() {
  // Requires adentro de la función a propósito: si este archivo se
  // llegara a cargar sin querer (no debería, ver server.js/routes/whatsapp.js),
  // que el error explote acá, en el momento de intentar arrancar el bot,
  // y no al momento de simplemente requerir el archivo.
  const baileys = require('@whiskeysockets/baileys');
  const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;
  const { Boom } = require('@hapi/boom');
  const qrcode = require('qrcode-terminal');

  const sessionDir = obtenerSessionDir();

  const enBd = process.env.WHATSAPP_GENERAL_EN_BD === 'true';
  const authDb = require('./whatsappAuthDb');
  if (enBd && await authDb.importarSesionDeArchivos(db, 'general', sessionDir)) {
    console.info('[whatsappBot] Sesión general importada a PostgreSQL.');
  }
  const auth = enBd ? await authDb.authEnBaseDeDatos(db, 'general', baileys) : await useMultiFileAuthState(sessionDir);
  const { state, saveCreds } = auth;
  if (enBd) console.info('[whatsappBot] Sesión general en PostgreSQL:', state.creds.me ? 'vínculo existente' : 'sin vínculo previo');

  // "Error: Connection Failure ... at Object.decodeFrame (noise-handler.js)"
  // visto en vivo en Railway (15-09-2026), nunca llegaba a mostrar el QR:
  // baileys trae GRABADA, adentro del propio paquete de npm, la versión del
  // protocolo de WhatsApp Web vigente al momento en que se publicó esa
  // versión de la librería. WhatsApp cambia su protocolo seguido — si pasó
  // tiempo desde que se publicó la versión instalada, el saludo cifrado
  // inicial ("Noise Protocol") falla al decodificar la respuesta del
  // servidor, exactamente el error de arriba. fetchLatestBaileysVersion()
  // le pregunta a WhatsApp cuál es la versión vigente AHORA, en vez de
  // confiar en la que vino grabada en el paquete.
  let waVersion;
  try {
    const version = (await fetchLatestBaileysVersion()).version;
    waVersion = version;
    console.log('[whatsappBot] Usando la versión vigente de WhatsApp Web:', waVersion.join('.'));
  } catch (err) {
    console.log('[whatsappBot] No se pudo consultar la versión vigente de WhatsApp Web (se sigue con la que trae la librería instalada):', err.message);
  }

  // cachedGroupMetadata (16-09-2026, arreglo de "not-acceptable" al
  // mandar al grupo — ver el comentario grande de
  // obtenerMetadataGrupoCacheada()/CACHE_METADATA_GRUPOS más arriba).
  // Referenciar `sock` acá adentro es seguro aunque todavía no esté
  // asignado en esta misma línea: esta función solo se EJECUTA más
  // tarde, cuando de verdad haga falta mandar algo a un grupo, momento
  // en el que `sock` ya está totalmente asignado.
  if (deteniendoGeneral) return;
  const sock = makeWASocket({
    auth: state,
    version: waVersion,
    cachedGroupMetadata: (jid) => obtenerMetadataGrupoCacheada(sock, jid)
  });

  socketGeneral = sock;
  authGeneral = auth;
  sock.ev.on('creds.update', () => saveCreds().catch(e => console.error('[whatsappBot] Error al guardar sesión:', e.message)));

  // Si cambia la lista de participantes de un grupo (entra/sale/cambia
  // de rol alguien), la metadata cacheada de ESE grupo queda vieja — se
  // descarta para que el próximo envío la vuelva a pedir en vivo, en vez
  // de arriesgarse a mandar con un "sobre" cifrado armado con la lista
  // de participantes de antes.
  sock.ev.on('group-participants.update', (evento) => {
    if (evento && evento.id) invalidarCacheMetadataGrupo(evento.id);
  });

  sock.ev.on('connection.update', (update) => {
    if (deteniendoGeneral || reiniciandoGeneral || socketGeneral !== sock) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      estadoConexion.ultimoQr = qr;
      console.log('[whatsappBot] Escanea este código QR con el WhatsApp que va a "escuchar" el grupo (Ajustes > Dispositivos vinculados > Vincular un dispositivo):');
      if (!enBd) qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      estadoConexion.conectado = true;
      estadoConexion.ultimoQr = null;
      estadoConexion.ultimoError = null;
      sockActual = sock;
      console.log('[whatsappBot] Conectado a WhatsApp.');
      listarGruposDisponibles(sock);
      limpiarAlertaCaidaWhatsapp();
    }

    if (connection === 'close') {
      estadoConexion.conectado = false;
      sockActual = null;
      socketGeneral = null;
      const motivo = lastDisconnect && lastDisconnect.error ? new Boom(lastDisconnect.error) : null;
      const cerroSesion = motivo && motivo.output && motivo.output.statusCode === DisconnectReason.loggedOut;
      if (cerroSesion) {
        // (15-09-2026) Antes esto pedía borrar la carpeta de sesión a mano
        // y reiniciar el servidor — ahora alcanza con el botón "🗑️ Olvidar
        // sesión y generar un QR nuevo" en Súper-admin (ver
        // olvidarSesionWhatsapp() más abajo), sin tocar nada por fuera.
        estadoConexion.ultimoError = 'Se cerró la sesión de WhatsApp (hay que volver a escanear el QR) — toca "🗑️ Olvidar sesión y generar un QR nuevo" en Súper-admin.';
        console.error('[whatsappBot] ' + estadoConexion.ultimoError);
        // Urgente: esto NUNCA se arregla solo reconectando, necesita a
        // alguien escaneando un QR nuevo — se avisa ya, sin esperar.
        programarOAlertarCaidaWhatsapp('se cerró la sesión, hace falta escanear un QR nuevo', true);
      } else {
        estadoConexion.ultimoError = 'Se perdió la conexión con WhatsApp, reintentando...';
        console.log('[whatsappBot] Conexión perdida, reintentando...');
        programarReconectarGeneral(auth);
        // No urgente: se espera TIEMPO_ANTES_DE_ALERTAR_MS por si el
        // reintento de arriba ya la resuelve solo, sin mandar ruido.
        programarOAlertarCaidaWhatsapp('se perdió la conexión', false);
      }
    }
  });

  let colaMensajes = Promise.resolve();
  sock.ev.on('messages.upsert', (evento) => {
    colaMensajes = colaMensajes.then(async () => {
      for (const msg of require('./hipismoJugadasChatBot').mensajesEnOrden(evento.messages)) await manejarMensajeEntrante(sock, msg);
    }).catch(e => console.error('[whatsappBot] Error en el lote de mensajes:', e.message));
  });

  return sock;
}

// =================================================================
// "OLVIDAR" LA SESIÓN Y VOLVER A EMPEZAR (15-09-2026, a pedido del
// usuario tras reportar el error "No sessions" al mandar mensajes al
// grupo — un error conocido de Baileys/libsignal que, cuando NO se
// resuelve solo con los reintentos de avisar() de arriba, casi siempre
// es porque la sesión guardada localmente (la carpeta de
// WHATSAPP_SESSION_DIR, en el Volumen persistente de Railway) quedó en
// un estado inconsistente — por ejemplo, por haber quedado a mitad de
// camino durante alguno de los reinicios/redespliegues de esta misma
// depuración). Antes, la única forma de "empezar de cero" era borrar esa
// carpeta a mano (por SSH/Volumen del hosting, algo que este usuario no
// tiene forma cómoda de hacer) y reiniciar el servidor — ahora un botón
// en Súper-admin hace las 2 cosas: le avisa a WhatsApp que este
// dispositivo se desvincula (logout, para que también desaparezca de
// "Dispositivos vinculados" en el teléfono) y borra la carpeta local, y
// arranca el bot de nuevo al toque — que va a mostrar un QR nuevo para
// escanear, como la primera vez.
// =================================================================
function programarReconectarGeneral(auth) {
  if (deteniendoGeneral || reiniciandoGeneral || reintentoGeneral) return;
  reintentoGeneral = setTimeout(async () => {
    reintentoGeneral = null;
    try {
      await auth?.drenar?.();
      if (!deteniendoGeneral && !reiniciandoGeneral) await iniciarBotWhatsApp();
    } catch (e) {
      console.error('[whatsappBot] Error al reconectar:', e.message);
      programarReconectarGeneral(auth);
    }
  }, 5000);
}

async function apagarConexion() {
  deteniendoGeneral = true;
  clearTimeout(reintentoGeneral);
  cancelarTemporizadorAlertaWhatsapp();
  socketGeneral?.end();
  socketGeneral = null;
  sockActual = null;
  await authGeneral?.drenar?.();
}

async function olvidarSesionWhatsapp() {
  const fs = require('fs');
  const sessionDir = obtenerSessionDir();

  if (reiniciandoGeneral) return;
  reiniciandoGeneral = true;
  clearTimeout(reintentoGeneral);
  reintentoGeneral = null;
  try {
    if (socketGeneral) {
      try {
        if (sockActual) await sockActual.logout();
        else socketGeneral.end();
      } catch (e) {
        // No es grave si esto falla (ej. la conexión ya estaba caída) — se
        // sigue igual con el borrado local, que es la parte que de verdad
        // importa para poder volver a empezar.
        console.error('[whatsappBot] No se pudo avisarle a WhatsApp del cierre de sesión (se sigue igual borrando la sesión local):', e.message);
      }
    }
    sockActual = null;
    socketGeneral = null;
    await authGeneral?.drenar?.();
    // Se cancela cualquier alerta pendiente/activa sin mandar el correo de
    // "se recuperó" (esto es un reinicio a mano por el Súper-admin, no una
    // reconexión real) — el próximo "connection === 'close'"/"'open'" de
    // verdad ya arma su propio ciclo desde cero.
    cancelarTemporizadorAlertaWhatsapp();
    desconectadoDesdeEn = null;
    estadoConexion = { conectado: false, ultimoQr: null, ultimoError: null, gruposDisponibles: [], ultimoErrorEnvio: null, alertaActiva: false, alertaDesdeEn: null };

    // "EBUSY: resource busy or locked, rmdir ..." (15-09-2026, error real
    // visto en vivo en Railway): WHATSAPP_SESSION_DIR es, en producción, el
    // punto de MONTAJE del Volumen persistente — se puede borrar (y
    // recrear) todo lo que hay ADENTRO sin problema, pero el sistema
    // operativo no deja borrar esa carpeta-montaje en sí (fs.rmSync() de
    // arriba intentaba borrar el punto de montaje entero, no solo su
    // contenido). El arreglo: recorrer lo que hay adentro y borrar cada
    // archivo/subcarpeta uno por uno, dejando la carpeta-montaje intacta —
    // useMultiFileAuthState() la vuelve a llenar sola con una sesión nueva
    // en cuanto arranca el bot de nuevo, un par de líneas más abajo.
    try {
      if (fs.existsSync(sessionDir)) {
        for (const nombre of fs.readdirSync(sessionDir)) {
          if (nombre === 'grupos') continue; // sesiones propias por grupo (whatsappSesionesGrupo.js): no se tocan
          fs.rmSync(path.join(sessionDir, nombre), { recursive: true, force: true });
        }
      }
    } catch (e) {
      console.error('[whatsappBot] No se pudo borrar el contenido de la carpeta de sesión (' + sessionDir + '):', e.message);
      throw new Error('No se pudo borrar la sesión guardada: ' + e.message);
    }

    if (process.env.WHATSAPP_GENERAL_EN_BD === 'true') await require('./whatsappAuthDb').borrarSesion(db, 'general');
  } finally {
    reiniciandoGeneral = false;
  }
  await iniciarBotWhatsApp();
}

module.exports = {
  iniciarBotWhatsApp, apagarConexion,
  crearAyudasJugadasChat,
  obtenerEstadoConexion,
  obtenerSockActivo,
  refrescarGruposDisponibles,
  olvidarSesionWhatsapp,
  procesarDiaAbierto,
  // manejarMensajeEntrante se exporta sobre todo para poder probarla de
  // verdad (ver test_whatsapp_bot_flujo.js) sin necesitar
  // @whiskeysockets/baileys instalado — no toca esa librería, solo
  // recibe un `sock`/`msg` ya armados.
  manejarMensajeEntrante,
  // Comandos de chat (09-09-2026) — exportados aparte para poder probar
  // cada uno directo, sin tener que armar un `msg` de Baileys falso para
  // cada caso (ver test_whatsapp_comandos.js).
  manejarComando,
  manejarComandoActualizar,
  manejarComandoSaldoDia,
  manejarComandoCorteSemana,
  cerrarDiaCompleto,
  registrarNotificadorProblemas,
  manejarComandoSaldoCliente,
  manejarComandoLinkCliente,
  // Autorización de comandos (09-09-2026) — exportada aparte para
  // probarla directo (ver test_whatsapp_comandos_autorizacion.js).
  estaAutorizadoParaComandos,
  // Resolución de @lid -> número real (09-09-2026) — exportada aparte
  // para poder probarla directo (ver test_whatsapp_comandos_autorizacion.js).
  resolverNumeroRealDelRemitente,
  // Caché de metadata de grupo + avisar() (16-09-2026, arreglo del error
  // "not-acceptable" al mandar al grupo) — exportadas aparte para poder
  // probarlas directo con un `sock` falso (ver
  // test_whatsapp_metadata_grupo_cache.js), sin necesitar
  // @whiskeysockets/baileys instalado — ninguna de las 3 toca esa
  // librería, solo reciben un `sock`/jid ya armados.
  obtenerMetadataGrupoCacheada,
  invalidarCacheMetadataGrupo,
  avisar,
  // Extractor de detalle de error (16-09-2026) — exportado aparte para
  // poder probarlo directo con distintas formas de error fabricadas a
  // mano (ver test_whatsapp_metadata_grupo_cache.js).
  extraerDetalleError,
  // Diagnóstico "¿quién traba el envío?" (16-09-2026) — exportado aparte
  // para poder probarlo directo con un `sock` falso (ver
  // test_whatsapp_diagnostico_sesiones.js), sin necesitar
  // @whiskeysockets/baileys instalado.
  diagnosticarSesionesGrupo,
  // Alerta por correo si se cae la sesión (18-09-2026) — exportadas
  // aparte para poder probar el "debounce" directo, con setTimeout real
  // pero tiempos cortos (ver test_whatsapp_alerta.js), sin necesitar
  // @whiskeysockets/baileys instalado ni esperar los 3 minutos reales.
  programarOAlertarCaidaWhatsapp,
  limpiarAlertaCaidaWhatsapp
};
