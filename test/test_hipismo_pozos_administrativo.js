const assert = require('node:assert/strict');
const Module = require('node:module');

const enviados = [];
const chat = '111@g.us';
const grupo = 'grupo-prueba';
const jugadores = [
  { nombre: 'ADOLFO', tipo_cuenta: 'avalado', pozo_inicial: 300 },
  { nombre: 'ALBERTO', tipo_cuenta: 'avalado', pozo_inicial: 300 },
  { nombre: 'CAMILLE', tipo_cuenta: 'avalado', pozo_inicial: 1000 }
];
let saldo = -312.5;
let destinoActivo = true;
const cierre = () => ({ clientes: [{ nombre: 'ADOLFO', saldo }, { nombre: 'CAMILLE', saldo: -270.5 }] });
const reemplazos = {
  '../db': { query: async sql => {
    if (sql.includes('FROM grupos')) return { rows: [{ nombre: 'Hipismo Zenyatta', chats: [chat, '222@g.us'],
      funciones: { [chat]: { funciones: destinoActivo ? ['pozosAdministrativo'] : [] } } }] };
    if (sql.includes('FROM jugadores')) return { rows: jugadores };
    if (sql.includes('FROM tickets_historial')) return { rows: [] };
    throw new Error(sql);
  } },
  './pozo': { rangoSemanaActualPozo: async () => ({ desde: '2026-11-23', hasta: '2026-11-29' }) },
  './hipismoPozo': { liquidadoHipismoPorCliente: async () => new Map([['ADOLFO', saldo], ['CAMILLE', -270.5]]) },
  './hipismoResumenCliente': { construirCierreFinalHipismo: async () => cierre() },
  './fechaVenezuela': { fechaVenezuelaHoy: () => '2026-11-29' },
  './hipismoControlPozos': { semaforo: (_, pct) => pct < 15 ? 'rojo' : pct < 80 ? 'amarillo' : 'verde' },
  './whatsappSesionesGrupo': {
    estaConectada: () => true,
    enviarTextoGrupo: async (grupoId, jid, texto) => {
      enviados.push({ grupoId, jid, texto });
      return true;
    }
  }
};
const cargar = Module._load;
Module._load = function (id, parent) {
  if (parent?.filename.endsWith('/hipismoPozosAdministrativo.js') && Object.hasOwn(reemplazos, id)) return reemplazos[id];
  return cargar.apply(this, arguments);
};

(async () => {
  const { programar } = require('../src/services/hipismoPozosAdministrativo');
  const setTimeoutOriginal = global.setTimeout;
  let tarea;
  global.setTimeout = callback => { tarea = callback; return { unref() {} }; };
  try {
    const emitir = async () => { programar(grupo); await tarea(); };
    await emitir();
    assert.deepEqual(enviados.map(m => [m.grupoId, m.jid]), [[grupo, chat]]);
    const [alerta, lista] = enviados[0].texto.split('*LISTA COMPLETA*');
    assert.match(alerta, /🚨🚨🚨🚨\n\*ATENCIÓN CON ESTOS TERCIOS\*/);
    assert.match(alerta, /🔴 ADOLFO: \*-12,50\* de 300,00 \(0% vivo\)/);
    assert.match(alerta, /🟡 CAMILLE: \*729,50\* de 1.000,00 \(73% vivo\)/);
    assert.doesNotMatch(alerta, /ALBERTO/);
    assert.match(lista, /ADOLFO[\s\S]+ALBERTO[\s\S]+CAMILLE/);
    await emitir();
    assert.equal(enviados.length, 1);
    saldo = -30;
    await emitir();
    assert.equal(enviados.length, 2);
    assert.match(enviados.at(-1).texto, /🟢 ADOLFO: \*270,00\*/);
    saldo = -315;
    await emitir();
    assert.equal(enviados.length, 3);
    destinoActivo = false;
    saldo = 100;
    await emitir();
    assert.equal(enviados.length, 3);
  } finally {
    global.setTimeout = setTimeoutOriginal;
    Module._load = cargar;
  }
  console.log('OK: formato, cambios positivos y negativos, deduplicación y envío exclusivo al chat seleccionado.');
})().catch(error => { console.error(error); process.exitCode = 1; });
