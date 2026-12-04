(() => {
  const asistente = document.getElementById('asistenteLudox');
  const lanzador = document.getElementById('abrirAsistenteLudox');
  const textoLanzador = lanzador.querySelector('span');
  const invitacion = textoLanzador.textContent;
  const formulario = document.getElementById('preguntaLudox');
  const entrada = formulario.elements.pregunta;
  const conversar = document.getElementById('conversacionLudox');
  const enviar = formulario.querySelector('[type="submit"]');
  let temaAnterior = null;
  let precios;

  const enlace = (texto, href) => ({ texto, href });
  const planes = enlace('Ver planes y precios', 'precios.html');
  const hipismo = enlace('Ver Hipismo', 'producto-hipico.html');
  const deportes = enlace('Ver Deportes', 'producto-deportes.html');
  const bot = enlace('Ver LudoXbot2.0', 'producto-hipico-ia.html#probar-bot');
  const ia = enlace('Consultar precio de Hipismo con IA', 'precios.html#planes-con-ia');
  const demo = { texto: 'Solicitar demo', contacto: 'demo' };
  const contacto = { texto: 'Contactar al equipo', contacto: 'contacto' };

  async function leerPrecios() {
    precios ??= fetch('precios.html', { cache: 'no-cache', signal: AbortSignal.timeout(6000) })
      .then(respuesta => {
        if (!respuesta.ok) throw new Error('Precios no disponibles');
        return respuesta.text();
      })
      .then(html => {
        const pagina = new DOMParser().parseFromString(html, 'text/html');
        return Array.from(pagina.querySelectorAll('#gridPrecios .tarjeta-precio'), tarjeta => ({
          nombre: tarjeta.querySelector('.tp-titulo')?.textContent.trim(),
          importe: tarjeta.querySelector('.tp-precio')?.textContent.trim().replace(/^(\$\d+)(?=USD)/, '$1 '),
          descuento: pagina.querySelector('.franja-notas .nota-titulo')?.textContent.trim()
        })).filter(plan => plan.nombre && plan.importe);
      })
      .catch(() => { precios = null; return []; });
    return precios;
  }

  async function responder(pregunta) {
    const texto = pregunta.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const cobra = /\b(precios?|costos?|cuesta|cuestan|tarifas?|pagos?|pagar|mensual(?:idad)?|semanal|descuentos?|cuanto\s+(?:es|sale|vale|cobran)|planes?|cotiz\w*|suscripcion)\b/.test(texto);
    const consultaBot = /\b(ludoxbot\w*|robot|bot|ia|inteligencia artificial)\b/.test(texto);
    const consultaHipismo = /\b(hipism[oa]|hipic[oa]|caballos|carreras|remates|planos|h[ií]pica)\b/.test(texto);
    const consultaDeportes = /\b(deportes?|parleys?|tickets?|sabanas?|marcadores)\b/.test(texto);
    const ambas = /\b(amb[oa]s|combinado|combo|promocion|todo incluido|paquete)\b/.test(texto) || (consultaHipismo && consultaDeportes);
    const tema = consultaBot ? 'ia' : ambas ? 'ambos' : consultaHipismo ? 'hipismo' : consultaDeportes ? 'deportes' : null;
    const seguimiento = /^\W*(y|cuanto|cual|tambien)\b/.test(texto);
    if (cobra || (tema && seguimiento && temaAnterior === 'precios')) {
      temaAnterior = 'precios';
      if (tema === 'ia') return { texto: 'El precio de Hipismo con LudoXbot2.0 se confirma por consulta. El plan publicado de Automatización Hípica tiene su propio precio.', acciones: [ia, contacto] };
      if (/\boficinas?\b/.test(texto)) return { texto: 'La página de precios publica tarifas para los planes de grupos. Para confirmar el costo y la configuración de una oficina, consulta con el equipo de Ludox.', acciones: [planes, contacto] };
      const lista = await leerPrecios();
      const encontrado = tema ? lista.filter(plan => {
        const nombre = plan.nombre.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
        return tema === 'ambos' ? nombre.includes('ambas') : nombre.includes(tema === 'hipismo' ? 'hipica' : 'deportes');
      }) : lista;
      return {
        texto: encontrado.length
          ? encontrado.map(plan => plan.nombre + ' — ' + plan.importe).join('\n') +
            (/\b(mensual|descuento)\b/.test(texto) && lista[0].descuento ? '\n\n' + lista[0].descuento + '.' : '')
          : 'Consulta la página de planes para ver la tarifa publicada o pide una cotización al equipo.',
        acciones: [planes, tema ? demo : ia]
      };
    }
    temaAnterior = tema;
    if (/\b(demo|demostracion|probar|prueba|contratar|activar|instalar)\b/.test(texto)) {
      return { texto: 'Puedes solicitar una demostración desde aquí. Indica si manejas un grupo u oficina y si te interesa Hipismo, Deportes o ambos.', acciones: [demo, ...(consultaBot ? [bot] : [])] };
    }
    if (consultaBot) return { texto: 'LudoXbot2.0 trabaja en grupos de WhatsApp autorizados. Interpreta paradas, confirma jugadas según las reglas del grupo, abre y cierra carreras por orden de los administradores y comparte planos.', acciones: [bot, ia] };
    if (/\boficinas?\b/.test(texto)) return { texto: 'Hipismo Oficinas incluye Balance General, cierre del día, saldos con pozos, traspasos, recargas y retiros. El equipo puede mostrarte el flujo en una demo.', acciones: [demo, contacto] };
    if (tema === 'hipismo') return { texto: 'Hipismo Grupos permite cargar planos y remates, revisar resultados y ver comisiones, saldos por cliente y el cierre semanal.', acciones: [hipismo, demo] };
    if (tema === 'deportes') return { texto: 'Ludox Deportes procesa sábanas de WhatsApp, muestra marcadores y clasifica los tickets por resultado. También prepara el Balance General y el Cierre Final.', acciones: [deportes, demo] };
    if (ambas || /\b(ofrec\w*|funciones|ludox|programa|software|contable|modulos|servicios?|saldos?|comisiones|balances?)\b/.test(texto)) {
      return { texto: 'Ludox es un programa contable de Hipismo y Deportes para grupos y oficinas. Reúne planos, sábanas, resultados, balances y saldos. Hipismo también ofrece LudoXbot2.0 para operar en chats de WhatsApp autorizados.', acciones: [hipismo, deportes, bot] };
    }
    if (/\b(contact\w*|soporte|correo|telefono)\b/.test(texto)) return { texto: 'Puedes escribir a contacto@ludoxapp.com o abrir el formulario de contacto de Ludox.', acciones: [contacto] };
    return { texto: 'Puedo orientarte sobre los planes, el robot de WhatsApp, Hipismo, Deportes y cómo pedir una demo. Para otra consulta, puedes hablar con el equipo de Ludox.', acciones: [planes, contacto] };
  }

  function mensaje(texto, autor, acciones = []) {
    const fila = document.createElement('div');
    fila.className = 'asistente-mensaje ' + autor;
    const contenido = document.createElement('p');
    contenido.textContent = texto;
    fila.append(contenido);
    if (acciones.length) {
      const opciones = document.createElement('div');
      opciones.className = 'asistente-opciones';
      for (const accion of acciones) {
        const elemento = document.createElement(accion.href ? 'a' : 'button');
        elemento.textContent = accion.texto;
        if (accion.href) elemento.href = accion.href;
        else {
          elemento.type = 'button';
          elemento.addEventListener('click', () => {
            mostrarChat(false);
            abrirContacto(accion.contacto);
          });
        }
        opciones.append(elemento);
      }
      fila.append(opciones);
    }
    conversar.append(fila);
    conversar.scrollTop = conversar.scrollHeight;
    return fila;
  }

  function mostrarChat(abierto) {
    asistente.hidden = !abierto;
    lanzador.setAttribute('aria-expanded', String(abierto));
    textoLanzador.textContent = abierto ? 'Cerrar chat' : invitacion;
    if (abierto) {
      asistente.querySelector('[data-cerrar-chat]').focus({ preventScroll: true });
      conversar.scrollTop = conversar.scrollHeight;
    } else lanzador.focus({ preventScroll: true });
  }

  lanzador.addEventListener('click', () => mostrarChat(asistente.hidden));
  asistente.querySelector('[data-cerrar-chat]').addEventListener('click', () => mostrarChat(false));
  document.addEventListener('keydown', evento => {
    if (evento.key === 'Escape' && !asistente.hidden) mostrarChat(false);
  });

  asistente.querySelector('[data-enfocar-chat]').addEventListener('click', () => entrada.focus());
  asistente.querySelector('[data-contactar-equipo]').addEventListener('click', () => {
    mostrarChat(false);
    abrirContacto('contacto');
  });
  document.getElementById('asistenteCorreo').href = document.getElementById('canalEmail').href;

  asistente.querySelectorAll('[data-pregunta]').forEach(boton => boton.addEventListener('click', () => {
    if (enviar.disabled) return;
    entrada.value = boton.dataset.pregunta;
    formulario.requestSubmit();
  }));
  formulario.addEventListener('submit', async evento => {
    evento.preventDefault();
    const pregunta = entrada.value.trim();
    if (!pregunta || enviar.disabled) return;
    entrada.value = '';
    enviar.disabled = true;
    mensaje(pregunta, 'visitante');
    const esperando = mensaje('Buscando la información…', 'robot');
    try {
      const respuesta = await responder(pregunta);
      esperando.remove();
      mensaje(respuesta.texto, 'robot', respuesta.acciones);
    } catch {
      esperando.remove();
      mensaje('No pude consultar esa información. Puedes contactar al equipo de Ludox.', 'robot', [contacto]);
    } finally {
      enviar.disabled = false;
    }
  });
})();
