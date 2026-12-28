// =================================================================
// TEXTO LISTO PARA WHATSAPP — versión de SERVIDOR (03-09-2026, más tarde
// todavía, a pedido del usuario: "el programa envie la sabana a medida
// de que se vaya teniendo resultados... al enviar sabana final...
// enviar la sabana y despues otro mensaje con todos los totales del
// dia").
//
// El botón "Generar Plano de WhatsApp" (public/app.js, generarPlanoWhatsApp()
// + construirPlanoDesdeRespuesta()) ya arma exactamente este mismo texto
// para cuando un humano copia/pega a mano — pero esa versión vive en el
// NAVEGADOR (usa `document`) y whatsappBot.js necesita mandar estos
// mismos mensajes SOLO, sin ningún navegador de por medio. Por eso este
// archivo es un PORT 1 a 1 de esas mismas fórmulas al backend (mismos
// nombres de función, mismo criterio de redondeo) — a propósito
// duplicado en vez de compartido con app.js, porque ese archivo corre en
// el navegador y este en Node, y no valía la pena montar un bundler para
// este proyecto solo por esto.
//
// A diferencia del botón manual (que arma UN SOLO texto con tickets +
// totales juntos), acá se separan en 2 funciones — porque el usuario
// pidió 2 mensajes DISTINTOS al cerrar el día: primero la sábana (el
// listado de tickets), después un mensaje aparte con los totales. La
// misma función de listado (generarTextoListadoSabana) también es la
// que se manda cada hora mientras el día sigue abierto — con o sin la
// palabra "FINAL" en el título, según corresponda (ver `opciones.esFinal`).
// (30-09-2026, a pedido del usuario: separador de mil + 2 decimales
// también en los mensajes de WhatsApp) — PORT 1 a 1 del mismo cambio en
// public/app.js (ver el comentario grande ahí): esto es solo para el
// Plano de WhatsApp (confirmación de tickets, una sola vía), nunca para
// texto de sábana que se vuelva a parsear.
const { redondear2 } = require('./redondeo');

function formatMontoPlano(numero) {
  const redondeado = redondear2(numero);
  return redondeado.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDineroPlano(numero) {
  const redondeado = redondear2(numero);
  const signo = redondeado < 0 ? '-' : '+';
  return signo + Math.abs(redondeado).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '$';
}

function formatLineaResultadoPlano(arriesga, pagaMostrado, estadoFinal) {
  const arr = formatMontoPlano(arriesga);
  if (estadoFinal === 'GANADA') return arr + '//' + formatMontoPlano(pagaMostrado) + '✅';
  if (estadoFinal === 'PERDIDA') return '❌' + arr + '//' + formatMontoPlano(pagaMostrado);
  if (estadoFinal === 'ANULADA' || estadoFinal === 'SUSPENDIDA') return '⭕' + arr + '//';
  return arr + '//';
}

// Agrupa los tickets de la respuesta de procesarSabana() por cliente,
// preservando el orden de aparición — mismo criterio que
// construirPlanoDesdeRespuesta() en app.js.
function agruparTicketsPorCliente(tickets) {
  const gruposMap = new Map();
  (tickets || []).forEach(t => {
    if (!gruposMap.has(t.cliente)) gruposMap.set(t.cliente, { cliente: t.cliente, boletos: [] });
    gruposMap.get(t.cliente).boletos.push({
      ticket: t.ticket,
      jugadas: t.jugadas,
      arriesga: t.arriesga,
      pagaMostrado: t.paga,
      estadoFinal: t.estado
    });
  });
  return Array.from(gruposMap.values());
}

function formatFechaPlano(fechaISO) {
  if (!fechaISO) return null;
  const [anio, mes, dia] = fechaISO.split('-');
  return (anio && mes && dia) ? (dia + '-' + mes + '-' + anio) : null;
}

// Mensaje 1: el LISTADO de la sábana (ticket por ticket, agrupado por
// cliente, con el resultado actual de cada uno) — SIN los totales. Es el
// mismo mensaje que se manda cada hora mientras el día sigue abierto, y
// también el primer mensaje del cierre cuando llega "SABANA FINAL" y ya
// todo tiene resultado (`opciones.esFinal: true` le cambia el título).
function generarTextoListadoSabana(resp, opciones = {}) {
  const grupos = agruparTicketsPorCliente(resp.tickets);
  const partes = [];
  // OJO (04-09-2026, a pedido del usuario: "dice arriba deportes zenyatta
  // y debe decir es como se llama el grupo, como se puede cambiar eso"):
  // mismo arreglo que en app.js (construirPlanoDesdeRespuesta(), el botón
  // manual) — el encabezado usa el nombre REAL del Grupo dueño de esta
  // sábana (opciones.nombreGrupo, que whatsappBot.js completa desde
  // grupos.nombre antes de llamar esta función), con el nombre viejo como
  // respaldo solo si por algún motivo no se pasó ninguno.
  partes.push('*' + (opciones.nombreGrupo || 'Ludox') + '*');
  partes.push('🏀⚽🏈⚾');
  const fechaFmt = formatFechaPlano(resp.fecha);
  if (fechaFmt) partes.push(fechaFmt);
  partes.push(opciones.esFinal ? '✅ *SÁBANA FINAL — todos los resultados*' : '🔄 *Actualización de resultados*');
  partes.push('');

  if (grupos.length === 0) {
    partes.push('(sin tickets todavía)');
  }
  grupos.forEach(grupo => {
    partes.push('*' + grupo.cliente + '*');
    grupo.boletos.forEach(b => {
      partes.push((b.ticket || '').replace(/^Ticket #/, 'Ticket '));
      (b.jugadas || []).forEach(j => partes.push(j));
      partes.push(formatLineaResultadoPlano(b.arriesga, b.pagaMostrado, b.estadoFinal));
      partes.push('');
    });
  });

  return partes.join('\n').replace(/\n+$/, '');
}

// Segundo mensaje del cierre. El saldo neto incluye las devoluciones y la polla.
function generarTextoTotalesDia(resp, { nombreGrupo = 'Ludox' } = {}) {
  const tickets = resp.tickets || [];
  const conteos = new Map();
  for (const { cliente, estado } of tickets) {
    if (estado !== 'GANADA' && estado !== 'PERDIDA') continue;
    if (!conteos.has(cliente)) conteos.set(cliente, { GANADA: 0, PERDIDA: 0 });
    conteos.get(cliente)[estado] += 1;
  }

  const formatoSaldo = monto => (monto < 0 ? '-' : '+') + Math.abs(monto).toFixed(2);
  const separador = '➖➖➖➖➖➖➖➖';
  const partes = ['*CUADRE ' + nombreGrupo.toLocaleUpperCase('es') + '*'];
  const fecha = formatFechaPlano(resp.fecha);
  if (fecha) {
    const dia = nombreDiaSemana(resp.fecha).replace('miercoles', 'miércoles');
    partes.push('*Fecha:* ' + fecha + ' (' + dia.charAt(0).toUpperCase() + dia.slice(1) + ')');
  }
  partes.push(separador);

  const clientes = (resp.planoWhatsApp?.totalesClientes || [])
    .map(c => ({ ...c, saldo: redondear2(-c.totalBanca + (c.polla || 0)) }))
    .filter(c => c.jugoHoy || c.jugoPolla || c.saldo !== 0)
    .sort((a, b) => b.saldo - a.saldo);

  for (const { cliente, saldo } of clientes) {
    const { GANADA = 0, PERDIDA = 0 } = conteos.get(cliente) || {};
    const indicador = saldo > 0 ? '✅' : saldo < 0 ? '❌' : '➖';
    partes.push('*' + cliente + ':* ' + formatoSaldo(saldo) + ' (' + GANADA + '-' + PERDIDA + ') ' + indicador);
  }

  const total = redondear2(clientes.reduce((suma, cliente) => suma + cliente.saldo, 0));
  const ticketsPerdidos = tickets.filter(ticket => ticket.estado === 'PERDIDA').length;
  const ticketsGanados = tickets.filter(ticket => ticket.estado === 'GANADA').length;
  partes.push(
    separador,
    '🎟️ *Total tickets jugados en el día:* ' + tickets.length,
    '❌ *Total tickets sin premios:* ' + ticketsPerdidos,
    '🏆 *Total tickets con premios:* ' + ticketsGanados
  );
  const ticketsPush = tickets.filter(ticket => ticket.estado === 'ANULADA').length;
  if (ticketsPush > 0) partes.push('⭕ *Total tickets push:* ' + ticketsPush);
  partes.push(
    '*Total Clientes:* ' + formatoSaldo(total),
    '*Total Banca:* ' + formatoSaldo(-total),
    '',
    'Gracias por jugar en su grupo ' + nombreGrupo + ' 🏀⚽🏈⚾. Quedo atento ante cualquier reclamo y/o diferencia. ¡Éxitos a todos!'
  );
  return partes.join('\n');
}

// =================================================================
// TEXTOS DEL "CORTE SEMANA" (09-09-2026, a pedido del usuario: "corte
// semana... envias el total por dia y total semana de cada cliente...
// separado en mensajes diferentes... si el cliente tiene % se lo
// colocas separado" — ver balanceGeneral.calcularBalanceSemanalPorCliente
// y whatsappBot.js, comandos "corte semana"/"saldo total semana
// <nombre>"). Formato pedido textualmente por el usuario:
//
//   cliente : bernal
//   lunes: +200
//   martes : -100
//   miercoles: xxx
//   total semana : xxxx
//
// y, en un SEGUNDO mensaje aparte, lo mismo pero solo con su %.
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

function nombreDiaSemana(fechaISO) {
  const d = new Date(fechaISO + 'T00:00:00Z');
  return DIAS_SEMANA[d.getUTCDay()] || fechaISO;
}

// Mensaje 1: el balance día por día (todo lo que le movió el saldo —
// jugadas de la sábana, Polla y transferencias — SIN la comisión, que va
// aparte en el mensaje 2; ver la nota grande en
// balanceGeneral.calcularBalanceSemanalPorCliente) + el total de la
// semana.
function generarTextoBalanceSemanalCliente(cliente, datosCliente) {
  const partes = [];
  partes.push('*Cliente: ' + cliente + '*');
  partes.push('');
  const fechas = Object.keys((datosCliente && datosCliente.porFecha) || {}).sort();
  if (fechas.length === 0) {
    partes.push('(sin jugadas esta semana)');
  } else {
    fechas.forEach(fecha => {
      partes.push(nombreDiaSemana(fecha) + ': ' + formatDineroPlano(datosCliente.porFecha[fecha].resultado));
    });
  }
  partes.push('');
  partes.push('*TOTAL SEMANA*');
  partes.push(formatDineroPlano((datosCliente && datosCliente.totalResultado) || 0));
  return partes.join('\n');
}

// Mensaje 2: "igualito pero solo su %" — mismo formato de arriba, pero
// con la comisión de cada día en vez del resultado de sus jugadas. Solo
// tiene sentido mandarlo si el cliente tuvo alguna comisión distinta de
// cero en la semana (whatsappBot.js decide eso antes de llamar acá, ver
// hayComisionEnLaSemana).
function generarTextoPorcentajeSemanalCliente(cliente, datosCliente) {
  const partes = [];
  partes.push('*Cliente: ' + cliente + ' (%)*');
  partes.push('');
  const fechas = Object.keys((datosCliente && datosCliente.porFecha) || {})
    .filter(f => Math.abs(datosCliente.porFecha[f].comision) > 0.001)
    .sort();
  fechas.forEach(fecha => {
    partes.push(nombreDiaSemana(fecha) + ': ' + formatDineroPlano(datosCliente.porFecha[fecha].comision));
  });
  partes.push('');
  partes.push('*TOTAL SEMANA %*');
  partes.push(formatDineroPlano((datosCliente && datosCliente.totalComision) || 0));
  return partes.join('\n');
}

// Mensaje final del "corte semana" (08-10-2026, a pedido del usuario:
// "solo enviame los clientes con jugadas en la semana y de ultimo total
// por dia del grupo"): el total de TODOS los clientes día por día + el
// total de la semana. Mismo criterio de signo y de montos que las líneas
// de cada cliente (suma de sus balances, sin la comisión), para que los
// números del grupo cuadren con lo que se mandó arriba.
function generarTextoTotalGrupoSemanal(totalPorFecha, fechasConJugadas) {
  const partes = [];
  partes.push('*TOTAL DEL GRUPO*');
  partes.push('');
  const fechas = (fechasConJugadas || []).slice().sort();
  let total = 0;
  fechas.forEach(fecha => {
    const monto = (totalPorFecha && totalPorFecha[fecha] && totalPorFecha[fecha].resultado) || 0;
    total += monto;
    partes.push(nombreDiaSemana(fecha) + ': ' + formatDineroPlano(monto));
  });
  partes.push('');
  partes.push('*TOTAL SEMANA*');
  partes.push(formatDineroPlano(total));
  return partes.join('\n');
}

module.exports = {
  formatMontoPlano,
  formatDineroPlano,
  formatLineaResultadoPlano,
  agruparTicketsPorCliente,
  generarTextoListadoSabana,
  generarTextoTotalesDia,
  nombreDiaSemana,
  generarTextoBalanceSemanalCliente,
  generarTextoPorcentajeSemanalCliente,
  generarTextoTotalGrupoSemanal
};
