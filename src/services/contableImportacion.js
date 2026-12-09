const { createHash } = require('node:crypto');
const { hoy, esFecha, exigir } = require('./contable');

const normalizar = nombre => nombre.normalize('NFKC').trim().replace(/\s+/g, ' ');
const patronImporte = '[-+−]?\\s*(?:USD|Bs\\.?|\\$)?\\s*[-+−]?\\s*\\d[\\d.,]*(?:\\s*(?:USD|Bs\\.?))?';
const reImporte = new RegExp('^' + patronImporte + '$', 'i');

function importeEnCentavos(valor) {
  const entrada = String(valor ?? '').trim();
  if (!reImporte.test(entrada)) return null;
  const limpio = entrada.replace(/USD|Bs\.?|\$|\s/gi, '').replace('−', '-');
  if (!/^[+-]?\d/.test(limpio)) return null;
  const signo = limpio.startsWith('-') ? -1 : 1;
  const digitos = limpio.replace(/^[+-]/, '');
  const punto = Math.max(digitos.lastIndexOf('.'), digitos.lastIndexOf(','));
  const decimal = punto >= 0 && digitos.length - punto <= 3;
  const entero = decimal ? digitos.slice(0, punto) : digitos;
  if (!/^\d+$|^\d{1,3}(?:\.\d{3})+$|^\d{1,3}(?:,\d{3})+$/.test(entero)) return null;
  const cents = signo * (Number(entero.replace(/[.,]/g, '')) * 100 +
    (decimal ? Number(digitos.slice(punto + 1).padEnd(2, '0')) : 0));
  return Number.isSafeInteger(cents) && Math.abs(cents) <= 99999999999999 ? cents : null;
}

function extraerLista(texto) {
  const filas = [], avisos = [];
  let comision = null;
  const saldoDeLinea = new RegExp('^(.+?)\\s+(' + patronImporte + ')$', 'i');
  const modulo = new RegExp('(.+?)\\s+(' + patronImporte + ')(?=\\s|$)', 'gi');
  for (const original of texto.split(/\r?\n/)) {
    if (original.length > 1000) {
      avisos.push(original.slice(0, 1000) + '…');
      continue;
    }
    const linea = original.trim().replace(/[|;]/g, ' ');
    if (!linea || /^(cliente\s+(saldo|monto)|balance general\b|pierden\s+ganan$|pierden$|ganan$|\d{1,2}\/\d{1,2}\/\d{2,4}\b)/i.test(linea)) continue;
    const columnas = original.split(/	|;/).map(valor => valor.trim()).filter(Boolean);
    const saldoFinal = saldoDeLinea.exec(linea);
    const varias = linea.match(/[-+−]\s*(?:\$\s*)?\d/g)?.length > 1;
    const partidos = columnas.length === 2
      ? columnas[0] && importeEnCentavos(columnas[1]) !== null ? [['', columnas[0], columnas[1]]] : []
      : varias ? [...linea.matchAll(modulo)] : saldoFinal ? [saldoFinal] : [];
    if (!partidos.length) {
      avisos.push(original);
      continue;
    }
    for (const [, nombre, saldo] of partidos) {
      const cliente = normalizar(nombre.replace(/^[^\p{L}\p{N}]+|[\s:]+$/gu, ''));
      if (/^comisi[oó]n(?:\s+(?:del\s+)?grupo)?$/i.test(cliente)) {
        const valor = importeEnCentavos(saldo);
        if (valor !== null) comision = valor;
      } else if (cliente && !/^total\b/i.test(cliente)) {
        filas.push({ cliente, saldo: saldo.trim() });
      }
    }
  }
  return { filas, comision: comision === null ? '' : (comision / 100).toFixed(2), avisos };
}

function calcularManual(libro, importacion) {
  const { desde, hasta, filas, comision, origen } = importacion || {};
  exigir(['excel', 'lista', 'foto'].includes(origen), 'Selecciona un origen de importación.');
  exigir(esFecha(desde) && esFecha(hasta) && desde >= libro.inicio && hasta >= desde && hasta < hoy() &&
    Date.parse(hasta) - Date.parse(desde) <= 30 * 86400000, 'Indica un rango cerrado de máximo 31 días desde el inicio de la cuenta.');
  exigir(Array.isArray(filas) && filas.length > 0 && filas.length <= 2000, 'Incluye entre 1 y 2.000 clientes.');
  const vistos = new Set();
  const clientes = filas.map((fila, idx) => {
    const cliente = typeof fila?.cliente === 'string' ? normalizar(fila.cliente) : '';
    const saldo = importeEnCentavos(fila?.saldo);
    exigir(cliente && cliente.length <= 240 && saldo !== null, `Revisa el cliente y el saldo de la fila ${idx + 1}.`);
    const clave = cliente.toLocaleLowerCase('es');
    exigir(!vistos.has(clave), `El cliente «${cliente}» aparece más de una vez. Consolida su saldo antes de guardar.`);
    vistos.add(clave);
    return { cliente, saldo, ganado: Math.max(0, saldo), perdido: Math.max(0, -saldo), comision: null };
  }).sort((a, b) => a.cliente.localeCompare(b.cliente, 'es'));
  const comisionCentavos = importeEnCentavos(comision);
  exigir(comisionCentavos !== null, 'Indica la comisión del grupo. Escribe 0 si no hubo comisión.');
  const datos = { clientes, comision: comisionCentavos, origen };
  const huella = createHash('sha256').update(JSON.stringify({ desde, hasta, datos })).digest('hex');
  return { desde, hasta, datos, huella };
}

module.exports = { importeEnCentavos, extraerLista, calcularManual };
