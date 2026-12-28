// =================================================================
// PRUEBA: planoWhatsAppTexto.js — el texto que arma el propio SERVIDOR
// para mandar por WhatsApp (listado en vivo + cierre), sin navegador de
// por medio (03-09-2026, más tarde todavía).
//
// 100% pura — sin base de datos ni red. Los "resp" de acá tienen
// exactamente la misma forma que devuelve procesarSabana() (ver
// test_sabana_polla_y_mayusculas.js, que prueba esos mismos campos:
// tickets[].{cliente,ticket,jugadas,arriesga,paga,estado} y
// planoWhatsApp.{totalesClientes[].{cliente,totalBanca,devolucion,polla,
// jugoHoy,jugoPolla}, totalBanca, totalBancaPolla, pollaRegistrada}),
// así que las fórmulas se verifican con la MISMA convención que ya usa
// el resto del proyecto (resultadoSabana = -totalBanca - devolucion).
// =================================================================
const {
  formatMontoPlano,
  formatDineroPlano,
  formatLineaResultadoPlano,
  agruparTicketsPorCliente,
  generarTextoListadoSabana,
  generarTextoTotalesDia
} = require('../src/services/planoWhatsAppTexto');

let pasaron = 0, fallaron = 0;
function check(cond, msg) {
  if (cond) { pasaron++; console.log('OK:', msg); }
  else { fallaron++; console.error('FALLÓ:', msg); }
}

// --- 1) formatMontoPlano: siempre 2 decimales, separador de mil
// (30-09-2026, a pedido del usuario: "el formato para todos los numeros
// de la pagina... debe ser separador de mil con dos decimales" — esto
// incluye los mensajes de WhatsApp; antes recortaba ceros de más, ahora
// es igual de consistente que el resto de la página: es-VE, "1.234,56") ---
check(formatMontoPlano(100) === '100,00', 'formatMontoPlano(100) = "100,00"');
check(formatMontoPlano(100.5) === '100,50', 'formatMontoPlano(100.5) = "100,50"');
check(formatMontoPlano(90) === '90,00', 'formatMontoPlano(90) = "90,00"');
check(formatMontoPlano(45.25) === '45,25', 'formatMontoPlano(45.25) conserva los 2 decimales');
check(formatMontoPlano(12345.6) === '12.345,60', 'formatMontoPlano(12345.6) = "12.345,60" (separador de mil)');

// --- 2) formatDineroPlano: signo +/- siempre, 2 decimales, "$" al final ---
check(formatDineroPlano(70) === '+70,00$', 'formatDineroPlano(70) = "+70,00$"');
check(formatDineroPlano(-70) === '-70,00$', 'formatDineroPlano(-70) = "-70,00$"');
check(formatDineroPlano(0) === '+0,00$', 'formatDineroPlano(0) = "+0,00$" (cero cuenta como positivo)');

// --- 3) formatLineaResultadoPlano: un ícono distinto por estado ---
check(formatLineaResultadoPlano(100, 90, 'GANADA') === '100,00//90,00✅', 'GANADA: "arriesga//paga✅"');
check(formatLineaResultadoPlano(100, 90, 'PERDIDA') === '❌100,00//90,00', 'PERDIDA: "❌arriesga//paga"');
check(formatLineaResultadoPlano(100, 0, 'ANULADA') === '⭕100,00//', 'ANULADA: "⭕arriesga//" (sin monto de pago)');
check(formatLineaResultadoPlano(100, 0, 'SUSPENDIDA') === '⭕100,00//', 'SUSPENDIDA: mismo ícono que ANULADA');
check(formatLineaResultadoPlano(100, 0, 'PENDIENTE') === '100,00//', 'PENDIENTE (o cualquier estado abierto): "arriesga//" sin ícono todavía');

// --- 4) agruparTicketsPorCliente: agrupa preservando orden de aparición ---
const ticketsCrudos = [
  { cliente: 'GIANCO', ticket: 'Ticket #1', jugadas: ['houston -120'], arriesga: 100, paga: 90, estado: 'GANADA' },
  { cliente: 'MANOLO', ticket: 'Ticket #1', jugadas: ['miami -110'], arriesga: 50, paga: 0, estado: 'PENDIENTE' },
  { cliente: 'GIANCO', ticket: 'Ticket #2', jugadas: ['dallas +150'], arriesga: 40, paga: 0, estado: 'PERDIDA' }
];
const grupos = agruparTicketsPorCliente(ticketsCrudos);
check(grupos.length === 2, 'agruparTicketsPorCliente: 2 clientes distintos -> 2 grupos');
check(grupos[0].cliente === 'GIANCO' && grupos[0].boletos.length === 2, 'GIANCO aparece primero (orden de aparición) con sus 2 tickets');
check(grupos[1].cliente === 'MANOLO' && grupos[1].boletos.length === 1, 'MANOLO aparece después, con su único ticket');
check(grupos[0].boletos[0].estadoFinal === 'GANADA' && grupos[0].boletos[1].estadoFinal === 'PERDIDA', 'cada boleto agrupado conserva su propio estado');

// --- 5) generarTextoListadoSabana: título distinto según opciones.esFinal ---
const respListado = {
  fecha: '2026-09-03',
  tickets: [
    { cliente: 'GIANCO', ticket: 'Ticket #1', jugadas: ['houston -120'], arriesga: 100, paga: 90, estado: 'GANADA' },
    { cliente: 'MANOLO', ticket: 'Ticket #1', jugadas: ['miami -110'], arriesga: 50, paga: 0, estado: 'PENDIENTE' }
  ]
};
const textoActualizacion = generarTextoListadoSabana(respListado, { esFinal: false });
check(textoActualizacion.includes('🔄 *Actualización de resultados*'), 'esFinal:false -> título de "Actualización de resultados"');
check(!textoActualizacion.includes('SÁBANA FINAL'), 'esFinal:false -> NO dice "SÁBANA FINAL" en ningún lado');
check(textoActualizacion.includes('03-09-2026'), 'la fecha se muestra en formato DD-MM-YYYY');
check(textoActualizacion.includes('*GIANCO*') && textoActualizacion.includes('*MANOLO*'), 'ambos clientes aparecen, cada uno con su nombre en negrita');
check(textoActualizacion.includes('100,00//90,00✅'), 'el ticket GANADA de GIANCO trae su línea de resultado con el ícono correcto');
check(textoActualizacion.includes('50,00//'), 'el ticket PENDIENTE de MANOLO todavía no trae ícono (sigue abierto)');

const textoCierre = generarTextoListadoSabana(respListado, { esFinal: true });
check(textoCierre.includes('✅ *SÁBANA FINAL — todos los resultados*'), 'esFinal:true -> título de cierre "SÁBANA FINAL"');

const textoSinTickets = generarTextoListadoSabana({ fecha: '2026-09-03', tickets: [] }, {});
check(textoSinTickets.includes('(sin tickets todavía)'), 'un día sin tickets todavía no revienta, avisa "(sin tickets todavía)"');

// --- 6) Cuadre del día con el nombre del grupo, los tickets y el saldo neto ---
const textoTotales = generarTextoTotalesDia({
  fecha: '2026-12-27',
  tickets: [
    { cliente: 'Camille', estado: 'GANADA' },
    { cliente: 'Camille', estado: 'GANADA' },
    { cliente: 'Camille', estado: 'GANADA' },
    { cliente: 'Camille', estado: 'PERDIDA' },
    { cliente: 'Camille', estado: 'ANULADA' },
    { cliente: 'Gianco', estado: 'PERDIDA' }
  ],
  planoWhatsApp: {
    totalesClientes: [
      { cliente: 'Gianco', totalBanca: 31, jugoHoy: true },
      { cliente: 'Camille', totalBanca: -690, devolucion: 5, polla: 10, jugoHoy: true, jugoPolla: true }
    ]
  }
}, { nombreGrupo: 'Deportes Extra' });
check(textoTotales === [
  '*CUADRE DEPORTES EXTRA*',
  '*Fecha:* 27-12-2026 (Domingo)',
  '➖➖➖➖➖➖➖➖',
  '*Camille:* +700.00 (3-1) ✅',
  '*Gianco:* -31.00 (0-1) ❌',
  '➖➖➖➖➖➖➖➖',
  '🎟️ *Total tickets jugados en el día:* 6',
  '❌ *Total tickets sin premios:* 2',
  '🏆 *Total tickets con premios:* 3',
  '⭕ *Total tickets push:* 1',
  '*Total Clientes:* +669.00',
  '*Total Banca:* -669.00',
  '',
  'Gracias por jugar en su grupo Deportes Extra 🏀⚽🏈⚾. Quedo atento ante cualquier reclamo y/o diferencia. ¡Éxitos a todos!'
].join('\n'), 'cuadre ordenado con saldo neto y conteo de tickets decididos');

console.log('\n' + pasaron + ' pruebas OK, ' + fallaron + ' fallaron.');
process.exit(fallaron > 0 ? 1 : 0);
