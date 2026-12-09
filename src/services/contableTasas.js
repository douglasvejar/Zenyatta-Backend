const { hoy, esFecha, exigir } = require('./contable');

const dolarApi = 'https://ve.dolarapi.com/v1/';
const binanceP2P = 'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search';
const consultas = new Map();
const cincoMinutos = 5 * 60 * 1000;

async function consultarJson(url, opciones = {}) {
  const respuesta = await fetch(url, { ...opciones, signal: AbortSignal.timeout(6500) });
  if (!respuesta.ok) throw new Error('HTTP ' + respuesta.status);
  return respuesta.json();
}

function tasaValida(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0.000001 && numero < 1e9;
}

async function tasaBcv(fecha, fechaActual) {
  if (fecha === fechaActual) {
    try {
      const actual = await consultarJson(dolarApi + 'dolares/oficial');
      const vigencia = actual.fechaActualizacion?.slice(0, 10);
      if (actual.fuente === 'oficial' && vigencia === fecha && tasaValida(actual.promedio)) {
        return { tasa: actual.promedio, vigencia };
      }
    } catch {
      // Si falla la última publicación, se consulta el histórico oficial.
    }
  }
  const url = dolarApi + 'historicos/dolares/oficial';
  const historial = await consultarJson(url);
  const vigente = historial.filter(fila => fila.fuente === 'oficial' && esFecha(fila.fecha) &&
    fila.fecha <= fecha && tasaValida(fila.promedio))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  if (!vigente || Date.parse(fecha) - Date.parse(vigente.fecha) > 7 * 86400000) throw new Error('Sin publicación vigente');
  return { tasa: vigente.promedio, vigencia: vigente.fecha };
}

async function tasaBinance(fecha) {
  const datos = await consultarJson(binanceP2P, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page: 1, rows: 10, asset: 'USDT', fiat: 'VES', tradeType: 'BUY', payTypes: [], publisherType: null })
  });
  const precios = datos.data.filter(fila => fila.adv?.asset === 'USDT' && fila.adv?.fiatUnit === 'VES' &&
    tasaValida(fila.adv.price)).slice(0, 5).map(fila => Number(fila.adv.price)).sort((a, b) => a - b);
  if (precios.length < 3) throw new Error('No hay suficientes anuncios P2P');
  const inferior = precios[Math.floor((precios.length - 1) / 2)];
  const superior = precios[Math.floor(precios.length / 2)];
  return { tasa: (inferior + superior) / 2, vigencia: fecha };
}

async function cotizar(db, fuente, fecha) {
  const fechaActual = hoy();
  exigir(['bcv', 'binance'].includes(fuente) && esFecha(fecha) && fecha <= fechaActual,
    'Elige la fuente y una fecha de pago válida.');
  const { rows: [guardada] } = await db.query(
    `SELECT id, fuente, fecha::text, vigencia::text, tasa, consultada_en FROM contable_tasas
       WHERE fuente = $1 AND fecha = $2 ORDER BY consultada_en DESC LIMIT 1`, [fuente, fecha]);
  if (guardada && (fecha < fechaActual || Date.now() - new Date(guardada.consultada_en).getTime() < cincoMinutos)) {
    return guardada;
  }
  exigir(fuente !== 'binance' || fecha === fechaActual, 'No hay una cotización de Binance guardada para ese día.', 422);
  const clave = fuente + ':' + fecha;
  if (!consultas.has(clave)) {
    const consultar = fuente === 'bcv' ? tasaBcv(fecha, fechaActual) : tasaBinance(fecha);
    consultas.set(clave, consultar.catch(() => {
      exigir(false, 'La tasa de ' + (fuente === 'bcv' ? 'BCV' : 'Binance P2P') + ' no está disponible en este momento.', 503);
    }).then(async ({ tasa, vigencia }) => {
      const { rows: [fila] } = await db.query(
        `INSERT INTO contable_tasas (fuente, fecha, vigencia, tasa) VALUES ($1, $2, $3, $4)
         RETURNING id, fuente, fecha::text, vigencia::text, tasa, consultada_en`, [fuente, fecha, vigencia, tasa]);
      return fila;
    }).finally(() => consultas.delete(clave)));
  }
  return consultas.get(clave);
}

function convertirCentavos(centavos, desde, hacia, tasa) {
  if (desde === hacia) return centavos;
  const [entero, decimales = ''] = String(tasa).split('.');
  const escala = 1000000n;
  const tasaEscalada = BigInt(entero) * escala + BigInt(decimales.padEnd(6, '0'));
  const [factor, divisor] = desde === 'BS' ? [escala, tasaEscalada] : [tasaEscalada, escala];
  const convertido = Number((BigInt(centavos) * factor + divisor / 2n) / divisor);
  exigir(Number.isSafeInteger(convertido) && convertido > 0, 'El equivalente en la moneda contable queda fuera del rango permitido.');
  return convertido;
}

module.exports = { cotizar, convertirCentavos };
