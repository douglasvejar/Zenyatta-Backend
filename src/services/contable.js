const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { rangoSemanaGrupo } = require('./hipismoSemana');
const { construirCierreFinalHipismo } = require('./hipismoResumenCliente');

const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Caracas' }).format(new Date());
const esFecha = fecha => typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha) &&
  !Number.isNaN(Date.parse(fecha)) && new Date(fecha).toISOString().slice(0, 10) === fecha;
const huella = datos => createHash('sha256').update(JSON.stringify(datos)).digest('hex');
const centavos = monto => Math.round(Number(monto) * 100);

function exigir(condicion, mensaje, status = 400) {
  if (condicion) return;
  const error = new Error(mensaje);
  error.statusContable = status;
  throw error;
}

async function prepararEsquema(db) {
  return db.transaccion(async tx => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('ludox_contable_schema'))");
    await tx.query(fs.readFileSync(path.join(__dirname, '../../sql/contable.sql'), 'utf8'));
  });
}

async function calcularCierre(libro, fecha) {
  exigir(esFecha(fecha), 'Elige una fecha de la semana.');
  const rango = await rangoSemanaGrupo(libro.grupo_id, new Date(fecha + 'T00:00:00Z'), 0);
  exigir(rango.desde >= libro.inicio, 'La semana es anterior al inicio de esta contabilidad.');
  exigir(rango.hasta < hoy(), 'La semana todavía está abierta.');
  const balance = await construirCierreFinalHipismo(libro.grupo_id, rango.desde, rango.hasta, { comisionPorCliente: true });
  const clientes = balance.clientes.map(c => ({
    cliente: c.nombre,
    saldo: centavos(c.saldo),
    ganado: centavos(c.gano || 0),
    perdido: centavos(c.perdio || 0),
    comision: centavos((balance.comisionBrutaPorCliente?.[c.nombre] || 0) - (balance.devueltoPorOrigen?.[c.nombre] || 0))
  })).sort((a, b) => a.cliente.localeCompare(b.cliente, 'es'));
  const datos = { clientes, comision: centavos(balance.comisionSemana) };
  exigir(clientes.every(c => [c.saldo, c.ganado, c.perdido, c.comision].every(Number.isSafeInteger)) &&
    Number.isSafeInteger(datos.comision), 'El balance contiene importes inválidos.', 422);
  return { ...rango, datos, huella: huella({ ...rango, datos }) };
}

function obtenerCuentas(cierres, movimientos) {
  const cuentas = new Map();
  function cuenta(semana, cliente) {
    const clave = JSON.stringify([semana, cliente]);
    if (!cuentas.has(clave)) cuentas.set(clave, { semana, cliente, saldo: 0, original: 0 });
    return cuentas.get(clave);
  }
  for (const cierre of cierres) {
    for (const partida of cierre.datos.clientes) {
      const fila = cuenta(cierre.desde, partida.cliente);
      fila.original = -partida.saldo;
      fila.saldo = fila.original;
    }
  }
  for (const movimiento of movimientos) {
    const fila = cuenta(movimiento.semana, movimiento.cliente);
    fila.saldo += Number(movimiento.centavos);
  }
  return [...cuentas.values()].sort((a, b) => a.semana.localeCompare(b.semana) || a.cliente.localeCompare(b.cliente, 'es'));
}

module.exports = { hoy, esFecha, exigir, prepararEsquema, calcularCierre, obtenerCuentas };
