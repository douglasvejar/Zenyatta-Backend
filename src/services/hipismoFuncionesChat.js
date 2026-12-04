const FUNCIONES_CHAT = {
  carreras: 'Abrir y cerrar carreras',
  paradas: 'Leer y registrar paradas citadas, validar saldo y tope y retirar con «Se fue»',
  tardias: 'Confirmar respuestas tardías',
  errores: 'Gestionar reclamos con «Error»',
  retirados: 'Anotar ejemplares retirados',
  registro: 'Asociar clientes y autorizar administradores',
  plano: 'Publicar el plano de jugadas',
  pizarra: 'Cargar la pizarra y calcular la carrera',
  resultado: 'Publicar el resultado calculado',
  observacion: 'Observación de jugadas (modo silencioso)',
  bitacora: 'Registrar actividad en la bitácora',
  totalesAdministrativo: 'Envío de totales administrativo',
  pozosAdministrativo: 'Pozos grupo administrativo (incluye saldos de clientes)'
};

function configuracionValida(config) {
  return config && Array.isArray(config.funciones)
    && config.funciones.every(f => typeof f === 'string' && (f === 'control' || Object.hasOwn(FUNCIONES_CHAT, f)))
    && ['texto', 'imagen'].includes(config.formato);
}

module.exports = { FUNCIONES_CHAT, configuracionValida };
