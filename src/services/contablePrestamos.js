const { hoy, esFecha, exigir } = require('./contable');
const { importeEnCentavos } = require('./contableImportacion');

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dia = 86400000;
const nota = valor => typeof valor === 'string' ? valor.trim().slice(0, 240) : '';

function proximaFecha(fecha, periodo, corte, incluirPrimera = false) {
  const inicio = new Date(fecha + 'T00:00:00Z');
  const hoyMs = Date.parse(corte);
  if (periodo !== 'mensual') {
    const intervalo = (periodo === 'semanal' ? 7 : 15) * dia;
    const saltos = Math.max(1, Math.ceil((hoyMs - inicio.getTime()) / intervalo));
    return new Date(inicio.getTime() + saltos * intervalo).toISOString().slice(0, 10);
  }
  const hasta = new Date(hoyMs);
  const meses = (hasta.getUTCFullYear() - inicio.getUTCFullYear()) * 12 + hasta.getUTCMonth() - inicio.getUTCMonth();
  function enMes(desplazamiento) {
    const fecha = new Date(inicio);
    fecha.setUTCDate(1);
    fecha.setUTCMonth(fecha.getUTCMonth() + desplazamiento + 1, 0);
    fecha.setUTCDate(Math.min(inicio.getUTCDate(), fecha.getUTCDate()));
    return fecha.getTime();
  }
  const salto = Math.max(meses, incluirPrimera ? 0 : 1);
  let proxima = enMes(salto);
  if (proxima < hoyMs) proxima = enMes(salto + 1);
  return new Date(proxima).toISOString().slice(0, 10);
}

async function listarPrestamos(db, id) {
  const { rows } = await db.query(
    `SELECT p.id, direccion, COALESCE(c.nombre, p.persona) AS persona,
            COALESCE(c.id, p.persona_id) AS "personaId", moneda, principal, tasa_unidades, periodo, p.fecha::text, p.primer_corte::text AS "primerCorte", nota,
            COALESCE(abonos, '[]'::json) AS abonos
       FROM contable_prestamos p
       LEFT JOIN contable_prestamos_personas c ON c.libro_id = p.libro_id AND c.id = p.persona_id
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object('id', a.id, 'fecha', a.fecha::text, 'capital', a.capital::text,
            'interes', a.interes::text, 'referencia', a.referencia, 'reversionDe', a.reversion_de)
            ORDER BY a.fecha DESC, a.creado_en DESC, a.id) AS abonos
           FROM contable_prestamos_abonos a WHERE a.libro_id = p.libro_id AND a.prestamo_id = p.id
       ) pagos ON true
      WHERE p.libro_id = $1 ORDER BY p.fecha DESC, p.creado_en DESC`, [id]);
  const corte = hoy();
  return rows.map(p => {
    const saldo = Number(p.principal) - p.abonos.reduce((total, a) => total + Number(a.capital), 0);
    const interesPeriodo = Number((BigInt(saldo) * BigInt(p.tasa_unidades) + 500000n) / 1000000n);
    return {
      ...p, saldo, interesPeriodo, tasa: p.tasa_unidades / 10000,
      proximaFecha: saldo > 0 ? proximaFecha(p.primerCorte || p.fecha, p.periodo, corte, Boolean(p.primerCorte)) : null
    };
  });
}

async function crearPrestamo(tx, libroId, datos = {}) {
  const { id, direccion, moneda, monto, tasa, periodo, personaId, fechaCorte } = datos;
  const fecha = datos.fecha || hoy();
  const primerCorte = periodo === 'mensual' ? fechaCorte || null : null;
  const persona = nota(datos.persona).normalize('NFKC').replace(/\s+/g, ' ');
  const capital = importeEnCentavos(monto);
  const porcentaje = typeof tasa === 'string' && /^\d{1,3}(?:[.,]\d{1,4})?$/.test(tasa)
    ? Math.round(Number(tasa.replace(',', '.')) * 10000) : -1;
  exigir(typeof id === 'string' && uuid.test(id) && ['otorgado', 'recibido'].includes(direccion) &&
    (personaId ? typeof personaId === 'string' && uuid.test(personaId) : persona) &&
    ['USD', 'BS'].includes(moneda) && capital > 0 && porcentaje >= 0 &&
    ['semanal', 'quincenal', 'mensual'].includes(periodo) && esFecha(fecha) && fecha <= hoy(),
  'Revisa el monto, la persona, la tasa y la frecuencia del préstamo.');
  if (periodo === 'mensual') {
    exigir(primerCorte ? esFecha(primerCorte) && primerCorte >= fecha : esFecha(datos.fecha),
      'Indica la fecha del primer corte mensual.');
  }
  const previo = await tx.query('SELECT 1 FROM contable_prestamos WHERE libro_id = $1 AND id = $2', [libroId, id]);
  if (previo.rows.length) return id;
  const { rows: [contacto] } = personaId
    ? await tx.query('SELECT id, nombre FROM contable_prestamos_personas WHERE libro_id = $1 AND id = $2', [libroId, personaId])
    : await tx.query(
      `INSERT INTO contable_prestamos_personas (libro_id, nombre, clave)
       VALUES ($1,$2,contable_clave_persona($2)) ON CONFLICT (libro_id, clave)
       DO UPDATE SET nombre = contable_prestamos_personas.nombre RETURNING id, nombre`,
      [libroId, persona]);
  exigir(contacto, 'Esa persona no pertenece a esta contabilidad.', 404);
  await tx.query(
    `INSERT INTO contable_prestamos (libro_id, id, direccion, persona, moneda, principal, tasa_unidades, periodo, fecha, nota, persona_id, primer_corte)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (libro_id,id) DO NOTHING`,
    [libroId, id, direccion, contacto.nombre, moneda, capital, porcentaje, periodo, fecha, nota(datos.nota), contacto.id, primerCorte]);
  return id;
}

async function registrarAbono(tx, libroId, prestamoId, datos = {}) {
  const { id, fecha, reversionDe } = datos;
  const referencia = nota(datos.referencia);
  exigir(typeof id === 'string' && uuid.test(id) && uuid.test(prestamoId) && esFecha(fecha) && fecha <= hoy(),
    'Revisa la fecha y el préstamo.');
  const { rows: [prestamo] } = await tx.query(
    'SELECT principal, fecha::text FROM contable_prestamos WHERE libro_id = $1 AND id = $2 FOR UPDATE', [libroId, prestamoId]);
  exigir(prestamo, 'Préstamo no encontrado.', 404);
  exigir(fecha >= prestamo.fecha, 'El movimiento no puede ser anterior al préstamo.');
  const { rows } = await tx.query(
    'SELECT id, fecha::text, capital, interes, reversion_de FROM contable_prestamos_abonos WHERE libro_id = $1 AND prestamo_id = $2',
    [libroId, prestamoId]);
  if (rows.some(fila => fila.id === id)) return id;
  let capital, interes;
  if (reversionDe) {
    const original = rows.find(a => a.id === reversionDe && !a.reversion_de);
    exigir(original && referencia && fecha >= original.fecha && !rows.some(a => a.reversion_de === reversionDe),
      'El abono ya fue revertido o faltan los datos de la corrección.', 409);
    capital = -Number(original.capital);
    interes = -Number(original.interes);
  } else {
    capital = importeEnCentavos(datos.capital || '0');
    interes = importeEnCentavos(datos.interes || '0');
    exigir(capital !== null && interes !== null && capital >= 0 && interes >= 0 && capital + interes > 0,
      'Indica cuánto del pago corresponde a capital o intereses.');
    const porFecha = new Map([[fecha, capital]]);
    for (const abono of rows) {
      porFecha.set(abono.fecha, (porFecha.get(abono.fecha) || 0) + Number(abono.capital));
    }
    let saldo = Number(prestamo.principal);
    for (const dia of [...porFecha.keys()].sort()) {
      saldo -= porFecha.get(dia);
      exigir(saldo >= 0, 'El abono supera el capital pendiente en la fecha registrada.', 409);
    }
  }
  await tx.query(
    `INSERT INTO contable_prestamos_abonos (libro_id, prestamo_id, id, fecha, capital, interes, referencia, reversion_de)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [libroId, prestamoId, id, fecha, capital, interes, referencia, reversionDe || null]);
  return id;
}

module.exports = { listarPrestamos, crearPrestamo, registrarAbono, proximaFecha };
