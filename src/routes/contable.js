const express = require('express');
const { createHmac, randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const asyncHandler = require('../middleware/asyncHandler');
const { listarPrestamos, crearPrestamo, registrarAbono } = require('../services/contablePrestamos');
const { cotizar, convertirCentavos } = require('../services/contableTasas');
const { calcularManual, extraerLista } = require('../services/contableImportacion');
const { hoy, esFecha, exigir, prepararEsquema, calcularCierre, obtenerCuentas } = require('../services/contable');

const router = express.Router();
const portal = express.Router();
const intentos = new Map();
const ventana = 15 * 60 * 1000;
const hashDummy = bcrypt.hashSync(randomUUID(), 12);

function credenciales(body, exigirClave) {
  const usuario = typeof body.usuario === 'string' ? body.usuario.trim().toLowerCase() : '';
  const clave = typeof body.clave === 'string' ? body.clave : '';
  exigir(/^[a-z0-9][a-z0-9._@+-]{2,79}$/.test(usuario), 'Ingresa un usuario de 3 a 80 caracteres.');
  exigir(!exigirClave && !clave || clave.length >= 8 && Buffer.byteLength(clave) <= 72,
    'La clave debe tener al menos 8 caracteres y un máximo de 72 bytes.');
  return { usuario, clave };
}

function claveSesion() {
  return createHmac('sha256', process.env.JWT_SECRET).update('ludox-contable-cuenta-v1').digest();
}

const iniciarSesionContable = ruta(async (req, res) => {
  const compartido = req.body?.permitirContable === true && typeof req.body.email === 'string';
  const { usuario, clave } = compartido
    ? { usuario: req.body.email.trim().toLowerCase(), clave: req.body.password }
    : credenciales(req.body || {}, true);
  exigir(/^[a-z0-9][a-z0-9._@+-]{2,79}$/.test(usuario) && typeof clave === 'string' &&
    clave.length >= 8 && Buffer.byteLength(clave) <= 72, 'Usuario o contraseña incorrectos.', 401);
  const ahora = Date.now();
  for (const [key, intento] of intentos) if (intento.hasta <= ahora) intentos.delete(key);
  const claves = ['usuario:' + usuario, 'ip:' + req.ip];
  const limites = [8, 30];
  exigir(intentos.size < 10000 && claves.every((k, i) => (intentos.get(k)?.total || 0) < limites[i]),
    'Demasiados intentos. Espera 15 minutos y vuelve a intentar.', 429);
  for (const key of claves) {
    const intento = intentos.get(key) || { hasta: ahora + ventana, total: 0 };
    intento.total++;
    intentos.set(key, intento);
  }
  const { rows: [cuenta] } = await db.query(
    'SELECT id, nombre, clave_hash, acceso_version FROM contable_libros WHERE usuario = $1', [usuario]);
  const valida = await bcrypt.compare(clave, cuenta?.clave_hash || hashDummy);
  exigir(valida && cuenta, 'El usuario o la clave de Contable son incorrectos.', 401);
  intentos.delete(claves[0]);
  const token = jwt.sign({ sub: cuenta.id, version: cuenta.acceso_version }, claveSesion(),
    { audience: 'ludox-contable', expiresIn: '12h' });
  res.set('Cache-Control', 'no-store').json({ token, tipo: 'contable' });
});

portal.post('/sesion', iniciarSesionContable);

portal.use(ruta(async (req, res, next) => {
  const token = /^Bearer (.+)$/.exec(req.get('Authorization') || '')?.[1];
  let sesion;
  try {
    sesion = jwt.verify(token, claveSesion(), { algorithms: ['HS256'], audience: 'ludox-contable' });
  } catch {
    exigir(false, 'Inicia sesión en Contable.', 401);
  }
  exigir(uuid.test(sesion.sub || ''), 'Inicia sesión en Contable.', 401);
  const { rows: [cuenta] } = await db.query(
    'SELECT nombre, usuario FROM contable_libros WHERE id = $1 AND acceso_version = $2 AND clave_hash IS NOT NULL',
    [sesion.sub, sesion.version]);
  exigir(cuenta, 'La sesión de Contable expiró. Vuelve a iniciar sesión.', 401);
  req.libroContableId = sesion.sub;
  req.nombreActor = cuenta.usuario;
  res.set('Cache-Control', 'no-store');
  next();
}));
portal.use(router);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let esquema;

function ruta(fn) {
  return asyncHandler(async (req, res, next) => {
    try {
      esquema ||= prepararEsquema(db).catch(error => {
        esquema = null;
        throw error;
      });
      await esquema;
      await fn(req, res, next);
    } catch (error) {
      if (!error.statusContable) throw error;
      res.status(error.statusContable).json({ error: error.message });
    }
  });
}

function texto(valor, maximo) {
  return typeof valor === 'string' ? valor.trim().slice(0, maximo) : '';
}

async function buscarLibro(tx, id, bloquear = false) {
  exigir(uuid.test(id), 'Contabilidad no encontrada.', 404);
  const { rows } = await tx.query(
    `SELECT l.id, l.nombre, l.grupo_id, l.moneda, l.usuario, l.inicio::text AS inicio, g.nombre AS grupo
       FROM contable_libros l LEFT JOIN grupos g ON g.id = l.grupo_id
      WHERE l.id = $1 ${bloquear ? 'FOR UPDATE OF l' : ''}`, [id]);
  exigir(rows.length, 'Contabilidad no encontrada.', 404);
  return rows[0];
}

async function libroAutorizado(tx, req, bloquear = false) {
  exigir(req.libroContableId || req.grupoId, 'Usa el portal de Contable para abrir esta cuenta.', 403);
  exigir(!req.libroContableId || req.libroContableId === req.params.id, 'Contabilidad no encontrada.', 404);
  const libro = await buscarLibro(tx, req.params.id, bloquear);
  if (!req.grupoId) return libro;
  exigir(req.empleadoId && req.grupoId === libro.grupo_id, 'Contabilidad no encontrada.', 404);
  const acceso = await tx.query('SELECT 1 FROM contable_accesos WHERE libro_id = $1 AND empleado_id = $2',
    [libro.id, req.empleadoId]);
  exigir(acceso.rows.length, 'Contabilidad no encontrada.', 404);
  return libro;
}

async function leerCierres(tx, id) {
  const { rows } = await tx.query(
    `SELECT desde::text, hasta::text, version, datos, creado_en, actor
       FROM contable_cierres WHERE libro_id = $1 ORDER BY desde DESC, version DESC`, [id]);
  return rows;
}

function vigentes(historial) {
  const vistos = new Set();
  return historial.filter(cierre => {
    if (vistos.has(cierre.desde)) return false;
    vistos.add(cierre.desde);
    return true;
  });
}

async function leerMovimientos(tx, id) {
  const { rows } = await tx.query(
    `SELECT id, semana::text, cliente, fecha::text, tipo, centavos, metodo, referencia, contraparte, creado_en, actor, lote, detalle_pago
       FROM contable_movimientos WHERE libro_id = $1 ORDER BY fecha, creado_en, id`, [id]);
  return rows;
}

router.get('/', ruta(async (req, res) => {
  if (req.libroContableId) {
    const libro = await buscarLibro(db, req.libroContableId);
    return res.json({ libros: [libro], grupos: [], hoy: hoy(), delegado: true });
  }
  if (req.grupoId) {
    const { rows } = await db.query(
      `SELECT l.id, l.nombre, l.moneda, g.nombre AS grupo FROM contable_libros l
        LEFT JOIN grupos g ON g.id = l.grupo_id JOIN contable_accesos a ON a.libro_id = l.id
       WHERE l.grupo_id = $1 AND a.empleado_id = $2 ORDER BY l.nombre`, [req.grupoId, req.empleadoId || null]);
    return res.json({ libros: rows, grupos: [], hoy: hoy(), delegado: true });
  }
  const { rows } = await db.query(
    'SELECT id, nombre, usuario FROM contable_libros ORDER BY nombre');
  res.json({ libros: rows });
}));

router.post('/', ruta(async (req, res) => {
  exigir(!req.grupoId && !req.libroContableId, 'Solo Súper-admin puede crear contabilidades.', 403);
  const nombre = texto(req.body?.nombre, 100);
  exigir(nombre, 'Completa el nombre del grupo Contable.');
  const { usuario, clave } = credenciales(req.body || {}, true);
  const hash = await bcrypt.hash(clave, 12);
  const { rows } = await db.query(
    `INSERT INTO contable_libros (nombre, usuario, clave_hash) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING RETURNING id`, [nombre, usuario, hash]);
  exigir(rows.length, 'El nombre o el usuario ya existe.', 409);
  res.status(201).json(rows[0]);
}));

router.put('/:id/configuracion', ruta(async (req, res) => {
  exigir(req.libroContableId === req.params.id, 'Inicia sesión en esta cuenta Contable.', 403);
  const { inicio, moneda, tokenGrupo } = req.body || {};
  exigir(esFecha(inicio) && inicio <= hoy() && ['USD', 'BS'].includes(moneda), 'Indica el inicio del registro y la moneda.');
  let grupoId = null;
  if (tokenGrupo) {
    let sesion;
    try {
      sesion = jwt.verify(tokenGrupo, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
      exigir(false, 'La sesión del grupo de origen expiró. Vuelve a identificarte.', 401);
    }
    exigir(sesion && !sesion.empleadoId && uuid.test(sesion.grupoId || ''), 'Usa el acceso de administrador del grupo de origen.', 403);
    grupoId = sesion.grupoId;
  }
  await db.transaccion(async tx => {
    const libro = await libroAutorizado(tx, req, true);
    exigir(!libro.inicio, 'La cuenta ya está configurada.', 409);
    if (grupoId) {
      const { rows } = await tx.query(
        `SELECT id FROM grupos WHERE id = $1 AND activo
          AND (modulo_hipismo_habilitado OR modulo_hipismo_oficinas_habilitado)`, [grupoId]);
      exigir(rows.length, 'El grupo de origen debe estar activo y tener Hipismo habilitado.');
    }
    await tx.query('UPDATE contable_libros SET inicio = $2, moneda = $3, grupo_id = $4 WHERE id = $1',
      [libro.id, inicio, moneda, grupoId]);
  });
  res.json({ configurado: true });
}));

router.get('/:id', ruta(async (req, res) => {
  const datos = await db.transaccion(async tx => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const libro = await libroAutorizado(tx, req);
    const historial = await leerCierres(tx, libro.id);
    const movimientos = await leerMovimientos(tx, libro.id);
    const cierres = vigentes(historial);
    return { libro, historial, cierres, movimientos, cuentas: obtenerCuentas(cierres, movimientos), hoy: hoy() };
  });
  res.json(datos);
}));

router.get('/:id/previa', ruta(async (req, res) => {
  const libro = await libroAutorizado(db, req);
  exigir(libro.inicio, 'Configura esta cuenta en el portal de Contable.');
  exigir(libro.grupo_id, 'Esta contabilidad usa importación manual.');
  const previa = await calcularCierre(libro, req.query.fecha);
  const anterior = (await leerCierres(db, libro.id)).find(cierre => cierre.desde === previa.desde);
  res.json({ ...previa, anterior: anterior || null });
}));

router.post('/:id/importar/datos', ruta(async (req, res) => {
  await libroAutorizado(db, req);
  const { lista, foto } = req.body || {};
  exigir(typeof lista === 'string' && lista.length <= 250000 || typeof foto === 'string',
    'Pega una lista o adjunta una foto válida.');
  const resultado = typeof foto === 'string'
    ? extraerLista(await require('../services/contableOcr').leerFoto(foto))
    : extraerLista(lista);
  res.json(resultado);
}));

router.post('/:id/importar/previa', ruta(async (req, res) => {
  const libro = await libroAutorizado(db, req);
  exigir(libro.inicio, 'Configura esta cuenta en el portal de Contable.');
  const previa = calcularManual(libro, req.body);
  const anterior = (await leerCierres(db, libro.id)).find(cierre => cierre.desde === previa.desde);
  res.json({ ...previa, anterior: anterior || null });
}));

router.post('/:id/cierres', ruta(async (req, res) => {
  const libro = await libroAutorizado(db, req);
  exigir(libro.inicio, 'Configura esta cuenta en el portal de Contable.');
  if (!req.body.importacion) exigir(libro.grupo_id, 'Esta contabilidad usa importación manual.');
  const cierre = req.body.importacion ? calcularManual(libro, req.body.importacion) : await calcularCierre(libro, req.body.fecha);
  exigir(cierre.huella === req.body.huella, 'El balance cambió. Vuelve a revisar la vista previa.', 409);
  const version = await db.transaccion(async tx => {
    await libroAutorizado(tx, req, true);
    const historial = vigentes(await leerCierres(tx, libro.id));
    const anterior = historial.find(fila => fila.desde === cierre.desde);
    const coincide = anterior && anterior.hasta === cierre.hasta && anterior.datos.comision === cierre.datos.comision && anterior.datos.origen === cierre.datos.origen &&
      anterior.datos.clientes.length === cierre.datos.clientes.length &&
      anterior.datos.clientes.every((fila, i) => Object.keys(cierre.datos.clientes[i]).every(k => fila[k] === cierre.datos.clientes[i][k]));
    if (coincide) return anterior.version;
    exigir(cierre.datos.clientes.length || cierre.datos.comision, 'El grupo no tiene datos de Balance General para esa semana.', 422);
    exigir((anterior?.version || 0) === req.body.version, 'Otro cierre fue confirmado. Actualiza la vista previa.', 409);
    exigir(!anterior || anterior.hasta === cierre.hasta, 'La revisión debe conservar las fechas del cierre original.', 409);
    exigir(!historial.some(fila => fila.desde !== cierre.desde && fila.desde <= cierre.hasta && fila.hasta >= cierre.desde),
      'El rango se superpone con otro cierre importado.', 409);
    const nueva = (anterior?.version || 0) + 1;
    await tx.query('INSERT INTO contable_cierres (libro_id, desde, hasta, version, datos, actor) VALUES ($1, $2, $3, $4, $5, $6)',
      [libro.id, cierre.desde, cierre.hasta, nueva, cierre.datos, req.nombreActor || 'Súper-admin']);
    return nueva;
  });
  res.json({ version });
}));

router.get('/:id/tasa', ruta(async (req, res) => {
  const libro = await libroAutorizado(db, req);
  exigir(libro.inicio, 'Configura esta cuenta en el portal de Contable.');
  res.json(await cotizar(db, req.query.fuente, req.query.fecha));
}));

router.post('/:id/movimientos', ruta(async (req, res) => {
  const { id, semana, fecha, tipo, monto, semanaDestino, contraparte, monedaPago, tasaId } = req.body;
  const clienteDestino = texto(req.body.clienteDestino, 240);
  const banco = texto(req.body.banco, 100);
  const bancoDestino = texto(req.body.bancoDestino, 100);
  const referenciaDestino = texto(req.body.referenciaDestino, 240);
  const cliente = texto(req.body.cliente, 240);
  const metodo = texto(req.body.metodo, 100);
  const referencia = texto(req.body.referencia, 240);
  const importeOriginal = typeof monto === 'string' && /^\d{1,12}(?:[.,]\d{1,2})?$/.test(monto)
    ? Math.round(Number(monto.replace(',', '.')) * 100) : 0;
  exigir(typeof id === 'string' && uuid.test(id) && esFecha(fecha) && fecha <= hoy(), 'Revisa la fecha del movimiento.');
  exigir(['cobro', 'pago', 'inicial', 'compensacion', 'reversion'].includes(tipo), 'Elige un tipo de movimiento.');
  await db.transaccion(async tx => {
    const libro = await libroAutorizado(tx, req, true);
    exigir(libro.inicio, 'Configura esta cuenta en el portal de Contable.');
    const movimientos = await leerMovimientos(tx, libro.id);
    if (movimientos.some(m => m.id === id)) return;
    async function guardar(movId, periodo, nombre, clase, valor, extras = {}) {
      const { reverso = null, lote = null, detalle = null, ref = referencia, via = metodo } = extras;
      await tx.query(
        `INSERT INTO contable_movimientos (libro_id, id, semana, cliente, fecha, tipo, centavos, metodo, referencia, contraparte, actor, lote, detalle_pago)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [libro.id, movId, periodo, nombre, fecha, clase, valor, via, ref, reverso, req.nombreActor || 'Súper-admin', lote, detalle]);
    }
    if (tipo === 'reversion') {
      const original = movimientos.find(m => m.id === contraparte && m.tipo !== 'reversion');
      exigir(original && fecha >= original.fecha && referencia &&
        !movimientos.some(m => m.contraparte === contraparte), 'El movimiento ya fue revertido o la corrección es inválida.', 409);
      const originales = original.lote ? movimientos.filter(m => m.lote === original.lote) : [original];
      for (const [indice, m] of originales.entries()) {
        await guardar(indice ? randomUUID() : id, m.semana, m.cliente, tipo, -Number(m.centavos), { reverso: m.id, detalle: m.detalle_pago, via: m.metodo });
      }
      return;
    }
    exigir(cliente && esFecha(semana) && importeOriginal > 0 && fecha >= semana && fecha >= libro.inicio,
      'Completa el cliente, la semana, la fecha y el importe.');
    if (tipo === 'inicial') {
      exigir(['cobro', 'pago'].includes(req.body.sentido), 'Indica si el saldo inicial es por cobrar o por pagar.');
      await guardar(id, semana, cliente, tipo, req.body.sentido === 'cobro' ? importeOriginal : -importeOriginal);
      return;
    }
    const cierres = vigentes(await leerCierres(tx, libro.id));
    const cuentas = obtenerCuentas(cierres, movimientos);
    const fechaOrigen = periodo => cierres.find(c => c.desde === periodo)?.hasta || periodo;
    exigir(fecha >= fechaOrigen(semana), 'La fecha es anterior al cierre del saldo.');
    const saldoDe = (periodo, nombre = cliente) => cuentas.find(c => c.semana === periodo && c.cliente === nombre)?.saldo || 0;
    const saldo = saldoDe(semana);
    if (tipo === 'compensacion') {
      exigir(esFecha(semanaDestino) && fecha >= fechaOrigen(semanaDestino) && saldo >= importeOriginal &&
        saldoDe(semanaDestino) <= -importeOriginal, 'La compensación supera el saldo por cobrar o por pagar de ese cliente.', 409);
      await guardar(id, semana, cliente, tipo, -importeOriginal, { lote: id });
      await guardar(randomUUID(), semanaDestino, cliente, tipo, importeOriginal, { lote: id });
      return;
    }
    const moneda = monedaPago || libro.moneda;
    exigir(['BS', 'USD'].includes(moneda), 'Elige la moneda del pago.');
    let tasa = null;
    if (moneda !== libro.moneda) {
      exigir(typeof tasaId === 'string' && uuid.test(tasaId), 'Consulta la tasa antes de guardar el pago.');
      const { rows } = await tx.query(
        `SELECT fuente, tasa, fecha::text, vigencia::text, consultada_en
           FROM contable_tasas WHERE id = $1 AND fecha = $2`, [tasaId, fecha]);
      tasa = rows[0];
      exigir(tasa, 'La tasa no corresponde a la fecha del pago.', 409);
      exigir(fecha < hoy() || Date.now() - new Date(tasa.consultada_en).getTime() <= 30 * 60000,
        'La cotización venció. Actualiza la tasa antes de guardar.', 409);
    }
    const importe = convertirCentavos(importeOriginal, moneda, libro.moneda, tasa?.tasa);
    exigir(tipo === 'cobro' ? saldo >= importe : saldo <= -importe,
      'El importe supera el saldo pendiente de esa semana.', 409);
    const detalle = { banco, moneda, centavos: importeOriginal, tasa: tasa || null };
    if (clienteDestino) {
      exigir(tipo === 'cobro' && clienteDestino !== cliente && esFecha(semanaDestino) && fecha >= fechaOrigen(semanaDestino),
        'Elige otro cliente con un saldo por pagar y una semana válida.');
      exigir(saldoDe(semanaDestino, clienteDestino) <= -importe,
        'El importe supera el saldo por pagar al cliente destinatario.', 409);
      await guardar(id, semana, cliente, 'cobro', -importe, { lote: id, detalle: { ...detalle, clienteVinculado: clienteDestino } });
      await guardar(randomUUID(), semanaDestino, clienteDestino, 'pago', importe, {
        lote: id, ref: referenciaDestino || referencia,
        detalle: { ...detalle, banco: bancoDestino, clienteVinculado: cliente }
      });
      return;
    }
    await guardar(id, semana, cliente, tipo, tipo === 'cobro' ? -importe : importe, { detalle });
  });
  res.status(201).json({ id });
}));

function comprobarAccesoPrestamos(req) {
  exigir(req.libroContableId === req.params.id, 'Inicia sesión con el acceso propio de esta cuenta Contable.', 403);
}

router.get('/:id/prestamos', ruta(async (req, res) => {
  comprobarAccesoPrestamos(req);
  await libroAutorizado(db, req);
  res.json({ prestamos: await listarPrestamos(db, req.params.id), hoy: hoy() });
}));

router.post('/:id/prestamos', ruta(async (req, res) => {
  comprobarAccesoPrestamos(req);
  const id = await db.transaccion(async tx => {
    await libroAutorizado(tx, req, true);
    return crearPrestamo(tx, req.params.id, req.body);
  });
  res.status(201).json({ id });
}));

router.post('/:id/prestamos/:prestamoId/abonos', ruta(async (req, res) => {
  comprobarAccesoPrestamos(req);
  const id = await db.transaccion(async tx => {
    await libroAutorizado(tx, req);
    return registrarAbono(tx, req.params.id, req.params.prestamoId, req.body);
  });
  res.status(201).json({ id });
}));

router.get('/:id/accesos', ruta(async (req, res) => {
  exigir(!req.grupoId && !req.libroContableId, 'Solo Súper-admin puede administrar el acceso.', 403);
  const libro = await buscarLibro(db, req.params.id);
  const { rows } = await db.query(
    `SELECT e.id, e.nombre, e.email, e.activo, a.empleado_id IS NOT NULL AS autorizado
       FROM empleados e LEFT JOIN contable_accesos a ON a.empleado_id = e.id AND a.libro_id = $1
      WHERE e.grupo_id = $2 ORDER BY e.nombre`, [libro.id, libro.grupo_id]);
  res.json(rows);
}));

router.put('/:id/accesos', ruta(async (req, res) => {
  exigir(!req.grupoId && !req.libroContableId, 'Solo Súper-admin puede administrar el acceso.', 403);
  const { empleadoId, autorizado } = req.body;
  exigir(typeof empleadoId === 'string' && uuid.test(empleadoId) && typeof autorizado === 'boolean', 'Selecciona un empleado.');
  await db.transaccion(async tx => {
    const libro = await buscarLibro(tx, req.params.id, true);
    if (!autorizado) {
      await tx.query('DELETE FROM contable_accesos WHERE libro_id = $1 AND empleado_id = $2', [libro.id, empleadoId]);
      return;
    }
    const resultado = await tx.query(
      `INSERT INTO contable_accesos (libro_id, empleado_id)
       SELECT $1, id FROM empleados WHERE id = $2 AND grupo_id = $3 AND activo
       ON CONFLICT (libro_id, empleado_id) DO UPDATE SET empleado_id = EXCLUDED.empleado_id`,
      [libro.id, empleadoId, libro.grupo_id]);
    exigir(resultado.rowCount, 'El empleado no está activo en el grupo de origen.', 409);
  });
  res.json({ autorizado });
}));

router.put('/:id/credenciales', ruta(async (req, res) => {
  exigir(!req.grupoId && !req.libroContableId, 'Solo Súper-admin puede cambiar las credenciales.', 403);
  const { usuario, clave } = credenciales(req.body || {}, false);
  const hash = clave ? await bcrypt.hash(clave, 12) : null;
  try {
    await db.transaccion(async tx => {
      const libro = await buscarLibro(tx, req.params.id, true);
      exigir(libro.usuario || hash, 'Asigna una clave para habilitar el acceso.');
      await tx.query(
        `UPDATE contable_libros SET usuario = $2, clave_hash = COALESCE($3, clave_hash),
           acceso_version = acceso_version + 1 WHERE id = $1`, [libro.id, usuario, hash]);
    });
  } catch (error) {
    if (error.code === '23505') exigir(false, 'Ese usuario ya está en uso.', 409);
    throw error;
  }
  res.json({ usuario });
}));

module.exports = router;
module.exports.portal = portal;
module.exports.iniciarSesionContable = iniciarSesionContable;
