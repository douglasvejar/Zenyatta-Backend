require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const superadminRoutes = require('./routes/superadmin');
const sabanaRoutes = require('./routes/sabana');
const jugadoresRoutes = require('./routes/jugadores');
const avalesRoutes = require('./routes/avales');
const transferenciasRoutes = require('./routes/transferencias');
const pollaRoutes = require('./routes/polla');
const reportesRoutes = require('./routes/reportes');
const clienteRoutes = require('./routes/cliente');
const equiposRoutes = require('./routes/equipos');
const imagenesRoutes = require('./routes/imagenes');
const whatsappRoutes = require('./routes/whatsapp');
const contactoRoutes = require('./routes/contacto');
const pagosRoutes = require('./routes/pagos');
const empleadosRoutes = require('./routes/empleados');
const grupoRoutes = require('./routes/grupo');
const descargasRoutes = require('./routes/descargas');
const sociosRoutes = require('./routes/socios'); // 🤝 Administrar Socios — grupos de clientes para 'Saldos de Socios y sus Avalados' (ver routes/socios.js)
const hipismoRoutes = require('./routes/hipismo'); // Módulo Hipismo (22-09-2026) — ver routes/hipismo.js
const hipismoClienteRoutes = require('./routes/hipismoCliente'); // Portal público del Cliente de Hipismo (22-09-2026) — pública, sin login (ver comentario en routes/hipismoCliente.js)
const gruposClientesRoutes = require('./routes/gruposClientes'); // 🗂️ Grupo de Clientes — Deportes (30-09-2026, ver routes/gruposClientes.js; el de Hipismo vive dentro de routes/hipismo.js)
const gruposClientesPublicoRoutes = require('./routes/gruposClientesPublico'); // Link público de Grupo de Clientes, compartido Deportes+Hipismo — pública, sin login (ver routes/gruposClientesPublico.js)
const parleyRoutes = require('./routes/parley'); // 🎯 Logros automáticos de la Calculadora Parley (01-10-2026) — pública, sin login (ver routes/parley.js)

const app = express();
// El día que esto corra detrás de un proxy (Cloudflare Tunnel en la Fase
// 1, o Railway en la Fase 2 — ver README), sin esto "req.ip" devuelve la
// IP del proxy en vez de la del navegador real que se conectó. Se deja
// activado desde ya (no afecta en nada corriendo local) para que el
// registro de "último login" (ver src/routes/auth.js) ya guarde la IP
// correcta apenas se despliegue, sin tener que acordarse de este detalle
// más adelante.
app.set('trust proxy', true);
app.use(cors());
// El límite subió de 2mb a 8mb el 15-09-2026 por "💳 Pagos" (ver
// routes/pagos.js): la captura de un pago viaja adentro del JSON como
// base64, y un base64 crece ~33% sobre el binario original — una
// captura de hasta 4MB (el tope que valida pagos.js) codifica a ~5.4MB
// de texto, así que 2mb la rechazaba de entrada (413) antes de que la
// ruta llegara siquiera a validar su propio tope de tamaño.
app.use(express.json({ limit: '14mb' })); // la sábana pegada puede ser un texto largo; la captura de pago en base64 (hasta 4MB reales) puede pesar ~5.4MB codificada; los adjuntos del chat (26-09-2026, hasta ~8MB reales) pueden pesar ~10.9MB codificados — 14mb deja margen de sobra para el resto del JSON

app.get('/api/salud', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/superadmin', superadminRoutes);
app.use('/api/contable', require('./middleware/auth').requiereGrupo, require('./routes/contable'));
app.use('/api/contable-cuenta', require('./routes/contable').portal);
app.use('/api/sabana', sabanaRoutes);
app.use('/api/jugadores', jugadoresRoutes);
app.use('/api/avales', avalesRoutes);
app.use('/api/transferencias', transferenciasRoutes);
app.use('/api/polla', pollaRoutes);
app.use('/api/reportes', reportesRoutes);
app.use('/api/cliente', clienteRoutes); // pública, sin login (ver comentario en routes/cliente.js)
app.use('/api/equipos', equiposRoutes);
app.use('/api/imagenes', imagenesRoutes); // proxy de logos, pública a propósito (ver routes/imagenes.js)
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/contacto', contactoRoutes); // pública, sin login (ver comentario en routes/contacto.js) — formulario del portal de bienvenida
app.use('/api/pagos', pagosRoutes); // 💳 Pagos del Grupo a Ludox (con login, ver comentario en routes/pagos.js)
app.use('/api/empleados', empleadosRoutes); // Cuentas por empleado dentro de un Grupo, exclusivo del Administrador (ver routes/empleados.js)
app.use('/api/grupo', grupoRoutes); // Configuración propia del Grupo (moneda_modo, ver routes/grupo.js)
app.use('/api/descargas', descargasRoutes); // ⬇️ Descargar — Saldos Semana/Excel/PDF (ver routes/descargas.js)
app.use('/api/socios', sociosRoutes); // 🤝 Administrar Socios (ver routes/socios.js)
app.use('/api/hipismo', hipismoRoutes); // Módulo Hipismo — Hipódromos + Cargar Planos (ver routes/hipismo.js)
app.use('/api/hipismo-cliente', hipismoClienteRoutes); // pública, sin login — portal del cliente de Hipismo (ver routes/hipismoCliente.js)
app.use('/api/grupos-clientes', gruposClientesRoutes); // 🗂️ Grupo de Clientes — Deportes (ver routes/gruposClientes.js)
app.use('/api/grupo-cliente', gruposClientesPublicoRoutes); // pública, sin login — link de Grupo de Clientes (Deportes+Hipismo, ver routes/gruposClientesPublico.js)
app.use('/api/parley', parleyRoutes); // 🎯 Calculadora Parley — logros automáticos (ver routes/parley.js)

// =================================================================
// BOT DE WHATSAPP (03-09-2026) — 100% opcional, apagado por defecto. Se
// arranca acá, DESPUÉS de que el servidor ya está armado, y solo si el
// Grupo puso WHATSAPP_BOT_ACTIVADO=true en su .env (ver .env.example
// para el paso a paso completo). Si falla al arrancar (por ejemplo,
// porque todavía no se instaló "npm install @whiskeysockets/baileys
// @hapi/boom qrcode-terminal"), el error queda en el log pero NUNCA tumba
// el resto del servidor — la sábana se sigue pudiendo cargar a mano como
// siempre.
// =================================================================
const whatsappLocal = process.env.WHATSAPP_BOT_ACTIVADO === 'true' && !require('./services/whatsappServicio').remoto();
if (whatsappLocal) {
  require('./services/whatsappBot').iniciarBotWhatsApp().catch((err) => {
    console.error('[whatsappBot] No se pudo arrancar el bot de WhatsApp (el resto del servidor sigue funcionando normal):', err);
  });
  // Números propios por grupo (17-11-2026, "Corredores y Administración Inteligente"): se levantan, de a uno, los grupos que ya
  // tenían su número vinculado. Un error acá nunca tumba el servidor.
  require('./services/whatsappSesionesGrupo').arrancarSesionesGuardadas().catch((err) => {
    console.error('[whatsappSesionesGrupo] No se pudieron arrancar los números propios por grupo:', err);
  });
}

// =================================================================
// BOT DE TELEGRAM (08-10-2026) — 100% opcional, apagado por defecto, igual
// que el de WhatsApp: solo arranca si TELEGRAM_BOT_ACTIVADO=true y hay un
// TELEGRAM_BOT_TOKEN (el que da @BotFather). Usa la API OFICIAL de bots de
// Telegram (sin librerías nuevas, sin riesgo de baneo). Un error al arrancar
// queda en el log y NUNCA tumba el resto del servidor. Ver telegramBot.js y
// .env.example.
// =================================================================
if (process.env.TELEGRAM_BOT_ACTIVADO === 'true') {
  require('./services/telegramBot').iniciarBotTelegram().catch((err) => {
    console.error('[telegramBot] No se pudo arrancar el bot de Telegram (el resto del servidor sigue funcionando normal):', err.message);
  });
}

// =================================================================
// LOGROS AUTOMÁTICOS DE LA CALCULADORA PARLEY (01-10-2026) — 100%
// opcional, igual que FOOTBALL_DATA_API_KEY/API_FOOTBALL_KEY: si no hay
// ODDS_API_KEY en el .env, esto no hace nada y la Calculadora Parley
// sigue funcionando en modo 100% manual, como hasta ahora (ver
// .env.example para el paso a paso de cómo conseguir la clave gratis).
// Corre UNA vez apenas arranca el servidor y después cada
// ODDS_API_INTERVALO_MINUTOS (default 30) — un setInterval alcanza acá,
// no hace falta agregar una librería de cron nueva para un solo job tan
// simple. Un error de un refresco puntual (proveedor caído, créditos
// agotados, etc.) queda en el log y NUNCA tumba el servidor — se
// reintenta solo en el próximo intervalo.
// =================================================================
if (process.env.ODDS_API_KEY) {
  const { refrescarLogrosParley } = require('./services/parleyLogros');
  const intervaloMin = parseInt(process.env.ODDS_API_INTERVALO_MINUTOS, 10) || 30;
  const corridaProgramada = () => {
    refrescarLogrosParley().catch((err) => {
      console.error('[parleyLogros] Falló un refresco de logros (se reintenta en ' + intervaloMin + ' min, el resto del servidor sigue funcionando normal):', err);
    });
  };
  corridaProgramada();
  setInterval(corridaProgramada, intervaloMin * 60 * 1000);
} else {
  console.log('ODDS_API_KEY no configurada — la Calculadora Parley funciona en modo manual (sin logros automáticos). Ver .env.example para activarlos.');
}

// =================================================================
// FRONTEND: sirve la carpeta public/ (index.html = panel del Grupo,
// cliente.html = vista pública del Cliente vía ?token=). Así con
// "npm start" alcanza — no hace falta levantar un servidor aparte para
// la pantalla, ver public/app.js.
//
// "Cache-Control: no-cache" en HTML/JS: sin esto, el navegador puede
// quedarse con una copia vieja de app.js/index.html guardada en caché y
// no darse cuenta de que hay una versión nueva en el disco, aunque el
// servidor ya se haya reiniciado con los archivos actualizados — eso
// puede producir errores rarísimos y difíciles de explicar (variables
// que "no existen todavía", botones que no hacen nada) porque en
// realidad el navegador ni siquiera está corriendo el código nuevo.
// "no-cache" no significa "nunca guardar nada": el navegador igual
// puede guardar una copia, pero está OBLIGADO a preguntarle primero al
// servidor "¿sigue siendo esta la versión más reciente?" antes de
// usarla — así que un F5 normal (sin necesidad de Ctrl+Shift+R) siempre
// trae los cambios apenas se reinicia el servidor con el archivo nuevo.
// =================================================================
app.use(require('./services/portadaRemota').portadaRemota(process.env.LUDOX_PORTADA_URL));
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html') || filePath.endsWith('.js')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (filePath.endsWith('.png') && filePath.includes(path.sep + 'hipodromos' + path.sep)) {
      // Logos de hipódromos para la imagen del plano (12-11-2026): archivos estáticos; el navegador los guarda 1 día.
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else if (filePath.endsWith('.woff2')) {
      // Fuente de banderas para Windows (public/banderas.js): no cambia, el navegador la guarda 30 días.
      res.setHeader('Cache-Control', 'public, max-age=2592000');
    }
  }
}));

app.use((err, req, res, next) => {
  if (err.whatsappServicio) return res.status(err.status).json({ error: err.message });
  console.error(err);
  // Registro de errores (07-10-2026, ver services/erroresServidor.js): queda
  // guardado con ruta/grupo/usuario para verlo en el panel sin que nadie lo
  // reporte. No espera ni puede romper la respuesta.
  const esCaidaDeRedLog = ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EPIPE'].includes(err && err.code);
  require('./services/erroresServidor').registrarError(req, err, esCaidaDeRedLog ? 503 : 500);
  // ECONNRESET/ETIMEDOUT/etc contra la base de datos: no es culpa de lo
  // que mandó el usuario, es un hipo de red hacia Supabase. Se distingue
  // del 500 genérico para que en el panel se vea un mensaje que invita a
  // reintentar, no un error confuso.
  const esCaidaDeRed = ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EPIPE'].includes(err.code);
  res.status(esCaidaDeRed ? 503 : 500).json({
    error: esCaidaDeRed
      ? 'Se perdió la conexión con la base de datos por un instante. Intenta de nuevo.'
      : 'Error interno del servidor.'
  });
});

// Red de seguridad final: si a pesar de asyncHandler (ver
// src/middleware/asyncHandler.js) y el listener de pool.on('error') (ver
// src/db.js) algo se sigue escapando, esto lo deja en el log en vez de
// tumbar el proceso sin ninguna pista de qué pasó.
process.on('unhandledRejection', (err) => {
  console.error('Promesa rechazada sin atrapar (revisar si falta algún asyncHandler):', err);
});

// Lo mismo para una excepción que nadie atrapó (por ejemplo, un error que lanza la librería de WhatsApp dentro de un evento de la
// conexión): antes tumbaba todo el servidor ("Deploy Crashed" en Railway, y el bot quedaba mudo hasta el reinicio). Ahora se deja
// en el log con su detalle y el servidor sigue atendiendo. (Si es algo de verdad fatal, Railway igual lo reinicia al fallar.)
process.on('uncaughtException', (err, origen) => {
  console.error('[CRASH EVITADO] Excepción sin atrapar (' + (origen || '?') + '):', err && err.stack ? err.stack : err);
});

// =================================================================
// DIAGNÓSTICO DE CLAVES DE "1H" (03-10-2026) — a pedido del usuario,
// después de un caso real (ticket de HANRY, "Colombia rl 1h -0.5") que
// seguía mostrando "sin-clave" (ver evaluador.js/apiFootballApi.js)
// incluso DESPUÉS de agregar API_FOOTBALL_KEY en Railway y redeployar.
// Antes no había forma de confirmar, sin tocar código, si el proceso
// que está corriendo de verdad ve la variable en su process.env — el
// dashboard de Railway solo muestra lo que está CONFIGURADO, no lo que
// el proceso actual tiene cargado (si el redeploy no agarró, o la
// variable quedó en el servicio/ambiente equivocado, el dashboard se ve
// bien igual). Este log corre una sola vez al arrancar y deja bien claro,
// en los Deployment Logs de Railway, si cada clave llegó o no — y si
// llegó, sus primeros 4 caracteres (nunca la clave completa) para poder
// confirmar que es la que se espera sin exponerla entera en el log.
// =================================================================
function logEstadoClave(nombreVariable, etiqueta) {
  const valor = process.env[nombreVariable];
  if (valor) {
    console.log('[claves] ' + nombreVariable + ' configurada (empieza con "' + valor.slice(0, 4) + '...", ' + valor.length + ' caracteres) — ' + etiqueta);
  } else {
    console.log('[claves] ' + nombreVariable + ' NO configurada — ' + etiqueta + ' — revisar que esté puesta en el servicio/ambiente correcto en Railway y que el último deploy sea POSTERIOR a haberla agregado.');
  }
}
logEstadoClave('FOOTBALL_DATA_API_KEY', 'primera mitad de fútbol, 6 ligas de clubes (football-data.org)');
logEstadoClave('API_FOOTBALL_KEY', 'primera mitad de fútbol, selecciones: Nations League/Copa América/Amistoso Internacional/Eliminatorias Conmebol (api-football.com)');

// Revisión automática de cuadre cada noche (07-10-2026, ver
// services/hipismoCuadreNocturno.js): un setInterval alcanza, igual que el
// refresco de Odds API de arriba. Solo corre si hay base de datos.
if (process.env.DATABASE_URL) {
  require('./services/hipismoCuadreNocturno').iniciarCuadreNocturno();
}

const PORT = process.env.PORT || 3000;
const servidor = app.listen(PORT, () => {
  console.log('Ludox backend corriendo en http://localhost:' + PORT);
});

// APAGADO LIMPIO (19-11-2026): Railway manda SIGTERM al servidor viejo cuando entra el nuevo. Antes de salir se cierran los
// números de WhatsApp y se suelta su "turno" en la base, así el servidor nuevo toma la sesión al instante y el bot no se queda mudo.
let apagandoServidor = false;
async function apagarLimpio(senal) {
  if (apagandoServidor) return;
  apagandoServidor = true;
  console.log('[apagado] Recibí ' + senal + ': cierro WhatsApp con calma y suelto el turno antes de salir.');
  const tope = setTimeout(() => process.exit(0), 8000); // nunca quedarse colgado
  try {
    if (whatsappLocal) await Promise.allSettled([
      require('./services/whatsappSesionesGrupo').apagar(),
      require('./services/whatsappBot').apagarConexion()
    ]);
  } catch (e) { console.error('[apagado] Error al cerrar WhatsApp:', e && e.message ? e.message : e); }
  try { servidor.close(); } catch (e) { /* nada */ }
  clearTimeout(tope);
  process.exit(0);
}
process.on('SIGTERM', () => { apagarLimpio('SIGTERM'); });
process.on('SIGINT', () => { apagarLimpio('SIGINT'); });
