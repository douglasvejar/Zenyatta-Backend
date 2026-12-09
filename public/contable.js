(() => {
  const panel = document.getElementById('vistaContable');
  const cuentaPropia = !new URLSearchParams(location.search).has('empleado');
  const claveLocal = 'ludox_contable_sesion';
  const base = cuentaPropia ? '/api/contable-cuenta' : '/api/contable';
  const acceso = panel.querySelector('[data-login]');
  const cerrarSesion = panel.querySelector('[data-salir]');
  const tituloAcceso = panel.querySelector('[data-titulo-acceso]');
  async function solicitar(ruta, opciones = {}) {
    const respuesta = await fetch(ruta, {
      ...opciones,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ((cuentaPropia ? sessionStorage.getItem(claveLocal) : localStorage.getItem('zenyatta_token')) || '') }
    });
    const datos = await respuesta.json();
    if (respuesta.status === 401 && cuentaPropia && !ruta.endsWith('/sesion')) mostrarAcceso();
    if (!respuesta.ok) throw new Error(datos.error || 'No se pudo consultar Contable.');
    return datos;
  }
  const status = panel.querySelector('[role=status]');
  const catalogo = panel.querySelector('[data-catalogo]');
  const contenido = panel.querySelector('[data-contenido]');
  const etiquetas = { cobro: 'Cobro / abono', pago: 'Pago a cliente', inicial: 'Saldo inicial', compensacion: 'Compensación', reversion: 'Reversión' };
  const esc = valor => String(valor ?? '').replace(/[&<>"']/g, letra => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[letra]);
  const opcion = (valor, nombre) => `<option value="${esc(valor)}">${esc(nombre)}</option>`;
  const boton = (texto, attrs = '') => `<button class="btn-chico" ${attrs}>${texto}</button>`;
  const iconosMenu = {
    resumen: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 15v2m5-6v6m5-10v10"/>',
    cierres: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 2 2 4-4"/>',
    movimientos: '<path d="M3 8h15m-4-4 4 4-4 4m7 4H6m4-4-4 4 4 4"/>',
    prestamos: '<path d="M5 3h10l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM15 3v5h4M9 12h6m-6 4h6"/>',
    cobro: '<path d="M12 4v11m-4-4 4 4 4-4M4 16v4h16v-4"/>',
    pago: '<path d="M12 15V4m-4 4 4-4 4 4M4 16v4h16v-4"/>',
    importar: '<path d="M7 3h8l4 4v5M15 3v5h4M5 4v16h6m5-1v-6m-3 3 3-3 3 3"/>',
    excel: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/><path d="M9 20h6"/>',
    nuevo: '<path d="M12 5v14M5 12h14"/>'
  };
  const botonMenu = (icono, texto, atributos) => `<button type="button" ${atributos}>
    <span class="ct-icono-menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${iconosMenu[icono]}</svg></span>
    <span>${texto}</span>
  </button>`;
  const formData = form => Object.fromEntries(new FormData(form));
  const post = (ruta, datos) => solicitar(base + ruta, { method: 'POST', body: JSON.stringify(datos) });
  const numero = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let estado, previa, importacionRevision, fechaRevision, revision = 0, esperando = false, destinoExportacion, vistaActual = 'resumen';
  const vistasInforme = [
    ['saldos', 'Saldos', [0]],
    ['produccion', 'Producción', [1, 2, 3]],
    ['movimientos', 'Movimientos', [4]],
    ['historial', 'Historial de cierres', [5]]
  ];
  const fechaCorta = new Intl.DateTimeFormat('es-VE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  let vistaInforme = 'saldos';
  const frecuenciasPrestamos = { semanal: 'Semanal', quincenal: 'Cada 15 días', mensual: 'Mensual' };
  const formatoTasaPrestamo = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 4 });
  let filtroPrestamos = 'todos';
  let registrosPrestamos = null;
  let personaPrestamoActiva = '';
  let textoPersonaPrestamo = '';
  let revisionTasa = 0;
  let cotizacionPago;
  const importe = n => numero.format(n / 100) + ' ' + estado.libro.moneda;

  function tabla(encabezados, filas, columnasImporte = []) {
    if (!filas.length) return '<p class="ct-muted">Sin registros para esta selección.</p>';
    const celda = (tag, valores) => valores.map((v, i) =>
      `<${tag}${tag === 'th' ? ' scope="col"' : ''}${columnasImporte.includes(i) ? ' class="ct-num"' : ''}>${esc(v)}</${tag}>`).join('');
    return `<div class="ct-scroll"><table><thead><tr>${celda('th', encabezados)}</tr></thead><tbody>
      ${filas.map(fila => '<tr>' + celda('td', fila) + '</tr>').join('')}</tbody></table></div>`;
  }

  async function operar(tarea, mensaje) {
    if (esperando) return;
    esperando = true;
    panel.setAttribute('aria-busy', 'true');
    status.classList.remove('ct-error');
    status.textContent = 'Cargando…';
    try {
      await tarea();
      status.textContent = mensaje || '';
    } catch (error) {
      status.classList.add('ct-error');
      status.textContent = error.message;
    } finally {
      esperando = false;
      panel.removeAttribute('aria-busy');
    }
  }

  function mostrarAcceso() {
    sessionStorage.removeItem(claveLocal);
    estado = previa = destinoExportacion = cotizacionPago = null;
    panel.insertBefore(status, catalogo);
    contenido.replaceChildren();
    catalogo.replaceChildren();
    acceso.hidden = false;
    cerrarSesion.hidden = true;
    tituloAcceso.hidden = false;
    vistaActual = 'resumen';
    vistaInforme = 'saldos';
    registrosPrestamos = null;
    filtroPrestamos = 'todos';
    personaPrestamoActiva = textoPersonaPrestamo = '';
    status.textContent = '';
  }

  async function cargarCatalogo(id) {
    const datos = await solicitar(base);
    catalogo.innerHTML = `<div class="ct-tools" ${cuentaPropia ? 'hidden' : ''}><label>Contabilidad
      <select data-libro>${opcion('', 'Selecciona una contabilidad')}${datos.libros.map(l => opcion(l.id, l.nombre + (l.grupo ? ' · ' + l.grupo : ''))).join('')}</select></label></div>
      ${datos.delegado && !datos.libros.length ? '<p>Pídele a Súper-admin que te autorice en una contabilidad de tu grupo.</p>' : ''}`;
    if (cuentaPropia) {
      id = datos.libros[0].id;
      acceso.hidden = true;
      cerrarSesion.hidden = false;
    }
    if (id && datos.libros.some(l => l.id === id)) {
      catalogo.querySelector('[data-libro]').value = id;
      await abrirLibro(id);
    } else {
      estado = previa = destinoExportacion = null;
      contenido.replaceChildren();
    }
  }

  async function abrirLibro(id, filtros) {
    const solicitud = ++revision;
    const datos = await solicitar(base + '/' + id);
    if (solicitud !== revision || catalogo.querySelector('[data-libro]').value !== id) return;
    if (estado?.libro.id !== id) {
      vistaActual = 'resumen';
      vistaInforme = 'saldos';
      registrosPrestamos = null;
      filtroPrestamos = 'todos';
      personaPrestamoActiva = textoPersonaPrestamo = '';
    }
    estado = datos;
    estado.filtros = filtros || { cliente: '', desde: datos.hoy.slice(0, 4) + '-01-01', hasta: datos.hoy };
    previa = importacionRevision = cotizacionPago = null;
    renderLibro();
  }

  function renderLibro() {
    origenImportacion = 'lista';
    panel.insertBefore(status, catalogo);
    const { libro, cuentas, movimientos, filtros, hoy } = estado;
    tituloAcceso.hidden = true;
    if (!libro.inicio) {
      contenido.innerHTML = `
        <section class="ct-configuracion" data-area="configuracion">
        <h1>${esc(libro.nombre)}</h1>
        <h2>Configurar cuenta Contable</h2>
        <form data-configuracion class="ct-form">
          <label>Origen de los cierres <select name="origen"><option value="manual">Excel, lista o foto</option>
            <option value="grupo">Balance General de un grupo Ludox</option></select></label>
          <label data-origen-grupo hidden>Correo del administrador del grupo <input name="email" type="email" autocomplete="off"></label>
          <label data-origen-grupo hidden>Clave del grupo de origen <input type="password" name="password" autocomplete="off"></label>
          <label>Inicio del registro <input name="inicio" type="date" max="${hoy}" required></label>
          <label>Moneda <select name="moneda"><option>USD</option><option>BS</option></select></label>
          ${boton('Guardar configuración')}
        </form>
        ${cuentaPropia ? boton('Ir a Préstamos', 'type="button" data-vista="prestamos"') : ''}
        </section>${cuentaPropia ? panelPrestamos(true) : ''}`;
      mostrarVista(vistaActual === 'prestamos' ? 'prestamos' : 'configuracion');
      return;
    }
    const clientes = [...new Set(cuentas.map(c => c.cliente))].sort((a, b) => a.localeCompare(b, 'es'));
    const pendientes = cuentas.filter(c => c.saldo);
    const listaClientes = clientes.map(c => opcion(c, c)).join('');
    contenido.innerHTML = `
      <div class="ct-encabezado-cuenta">
        <h1>${esc(libro.nombre)}</h1>
        <p class="ct-muted" data-origen-contable>${libro.grupo ? 'Balance General de ' + esc(libro.grupo) : 'Importación manual'} <span class="ct-moneda">${esc(libro.moneda)}</span></p>
      </div>
      <div class="ct-escritorio">
      <aside class="ct-lateral" aria-label="Menú administrativo">
        <nav aria-label="Secciones de Contable">
          ${botonMenu('resumen', 'Estado de cuentas', 'data-vista="resumen" aria-controls="ct-resumen"')}
          ${botonMenu('cierres', 'Cierres semanales', 'data-vista="cierres" aria-controls="ct-cierres"')}
          ${botonMenu('movimientos', 'Cobros y pagos', 'data-vista="movimientos" aria-controls="ct-movimientos"')}
          ${cuentaPropia ? botonMenu('prestamos', 'Préstamos', 'data-vista="prestamos" aria-controls="ct-prestamos"') : ''}
        </nav>
        <div class="ct-acciones" data-acciones-grupo>
          <h2>Acciones rápidas</h2>
          ${botonMenu('cobro', 'Registrar cobro', 'data-registrar="cobro"')}
          ${botonMenu('pago', 'Registrar pago', 'data-registrar="pago"')}
          ${botonMenu('importar', 'Importar semana', 'data-importar-atajo')}
          ${botonMenu('excel', 'Descargar Excel', 'data-excel')}
        </div>
        ${cuentaPropia ? `<div class="ct-acciones" data-acciones-prestamos hidden>${botonMenu('nuevo', 'Nuevo préstamo', 'data-nuevo-prestamo')}</div>` : ''}
      </aside>
      <section class="ct-area" id="ct-cierres" data-area="cierres" aria-labelledby="ct-titulo-cierres" hidden>
      <h2 id="ct-titulo-cierres" tabindex="-1">Cierres semanales</h2>
      ${libro.grupo ? `<form data-previa class="ct-form"><label>Fecha dentro de la semana <input type="date" name="fecha" min="${esc(libro.inicio)}" max="${hoy}" required></label>
        ${boton('Revisar cierre')}</form>` : ''}
      <details class="ct-block" ${libro.grupo ? '' : 'open'}>
        <summary>Importar semana desde Excel, lista o foto</summary>
        <div class="ct-tools">
          <label>Excel <input type="file" data-excel-entrada accept=".xlsx,.xls,.csv"></label>
          ${boton('Descargar plantilla', 'type="button" data-plantilla')}
          <label>Foto de los saldos <input type="file" data-foto accept="image/jpeg,image/png"></label>
        </div>
        <form data-importar class="ct-form">
          <label>Desde <input name="desde" type="date" min="${libro.inicio}" max="${hoy}" required></label>
          <label>Hasta <input name="hasta" type="date" min="${libro.inicio}" max="${hoy}" required></label>
          <label>Comisión del grupo <input name="comision" inputmode="decimal" placeholder="0,00"></label>
          <label class="ct-lista">Lista de clientes y saldos
            <textarea name="lista" rows="6" required placeholder="Ana   -500,00&#10;Luis   +400,00"></textarea>
          </label>
          <p class="ct-muted ct-lista">Pon un cliente y su saldo por línea. Usa signo negativo para quien perdió y positivo para quien ganó.</p>
          <div class="ct-lista" data-importar-aviso></div>
          ${boton('Revisar importación')}
        </form>
      </details>
      <div data-previa-resultado></div></section>
      <section class="ct-area" id="ct-movimientos" data-area="movimientos" aria-labelledby="ct-titulo-movimientos" hidden>
      <h2 id="ct-titulo-movimientos" tabindex="-1">Registrar movimiento</h2>
      <form data-mov class="ct-form">
        <label>Tipo <select name="tipo">${Object.entries(etiquetas).map(([v, n]) => opcion(v, n)).join('')}</select></label>
        <label data-partida>Cuenta pendiente <select name="cuenta">
          ${opcion('', 'Elige una semana y cliente')}${pendientes.map(c => opcion(JSON.stringify([c.semana, c.cliente]), c.cliente + ' · ' + c.semana + ' · ' + (c.saldo > 0 ? 'Por cobrar ' : 'Por pagar ') + importe(Math.abs(c.saldo)))).join('')}
        </select></label>
        <label data-cliente hidden>Cliente <input name="cliente" list="ct-clientes" maxlength="240"><datalist id="ct-clientes">${listaClientes}</datalist></label>
        <label data-origen hidden>Fecha de origen <input name="semana" type="date" max="${hoy}"></label>
        <label data-sentido hidden>Saldo <select name="sentido"><option value="cobro">Por cobrar</option><option value="pago">Por pagar</option></select></label>
        <label data-destino hidden>Semana del premio <select name="semanaDestino"></select></label>
        <label data-reversion hidden>Movimiento a revertir <select name="contraparte">${opcion('', 'Selecciona un movimiento')}
          ${movimientos.filter(m => (['cobro', 'pago', 'inicial'].includes(m.tipo) || m.tipo === 'compensacion' && Number(m.centavos) < 0) && !movimientos.some(o => o.contraparte === m.id))
          .map(m => opcion(m.id, m.fecha + ' · ' + m.cliente + ' · ' + etiquetas[m.tipo] + ' · ' + importe(Math.abs(Number(m.centavos))))).join('')}</select></label>
        <label>Fecha <input type="date" name="fecha" min="${libro.inicio}" max="${hoy}" value="${hoy}" required></label>
        <label data-monto>Monto <input name="monto" inputmode="decimal" placeholder="0,00"></label>
        <label data-moneda-pago hidden>Moneda del pago <select name="monedaPago">
          <option value="USD" ${libro.moneda === 'USD' ? 'selected' : ''}>USD</option>
          <option value="BS" ${libro.moneda === 'BS' ? 'selected' : ''}>Bolívares</option></select></label>
        <label data-fuente hidden>Tasa de cambio <select name="fuenteTasa"><option value="bcv">BCV</option>
          <option value="binance">Binance P2P (USDT/VES)</option></select></label>
        <div class="ct-lista ct-cotizacion" data-cotizacion hidden>
          <output aria-live="polite"></output>
          ${boton('Actualizar tasa', 'type="button" data-recargar-tasa')}
        </div>
        <label data-metodo>Método <input name="metodo" maxlength="100" placeholder="Zelle, transferencia, efectivo…"></label>
        <label data-banco hidden>Banco o plataforma <input name="banco" maxlength="100" placeholder="Banco de Venezuela, Zelle…"></label>
        <label>Referencia o nota <input name="referencia" maxlength="240"></label>
        <fieldset data-pago-vinculado hidden>
          <legend>Aplicar el cobro al pago de otro cliente</legend>
          <div class="ct-form">
            <label>Cliente destinatario <select name="cuentaDestino">
              ${opcion('', 'Solo registrar el cobro')}${pendientes.filter(c => c.saldo < 0).map(c => opcion(JSON.stringify([c.semana,c.cliente]),
                c.cliente + ' · ' + c.semana + ' · Por pagar ' + importe(-c.saldo))).join('')}
            </select></label>
            <label data-banco-destino hidden>Banco o plataforma destino <input name="bancoDestino" maxlength="100"></label>
            <label data-ref-destino hidden>Referencia del pago enviado <input name="referenciaDestino" maxlength="240"></label>
          </div>
        </fieldset>
        ${boton('Guardar movimiento')}
      </form></section>
      <section class="ct-area" id="ct-resumen" data-area="resumen" aria-labelledby="ct-titulo-resumen">
        <div class="ct-titulo-seccion">
          <h2 id="ct-titulo-resumen" tabindex="-1">Estado de cuentas</h2>
          <span data-corte class="ct-corte"></span>
        </div>
        <form data-filtros class="ct-filtros">
          <label class="ct-filtro-cliente">Cliente <select name="cliente">${opcion('', 'Todos los clientes')}${listaClientes}</select></label>
          <label>Desde <input name="desde" type="date" required value="${filtros.desde}"></label>
          <label>Hasta <input name="hasta" type="date" required value="${filtros.hasta}"></label>
          ${boton('Aplicar filtros')}
          <div class="ct-periodos" role="group" aria-label="Períodos rápidos">
            ${boton('Mes actual', 'type="button" data-periodo="mes"')}
            ${boton('Año actual', 'type="button" data-periodo="anio"')}
          </div>
        </form>
        <div data-informe></div>
      </section>
      ${cuentaPropia ? panelPrestamos(false) : ''}
      </div>`;
    contenido.querySelector('[data-filtros] select').value = filtros.cliente;
    ajustarMovimiento();
    renderInforme();
    mostrarVista(vistaActual === 'configuracion' ? 'resumen' : vistaActual);
  }

  function mostrarVista(vista, enfocar = false) {
    vistaActual = vista;
    for (const area of contenido.querySelectorAll('[data-area]')) area.hidden = area.dataset.area !== vista;
    for (const botonNav of contenido.querySelectorAll('[data-vista]')) {
      botonNav.setAttribute('aria-pressed', botonNav.dataset.vista === vista ? 'true' : 'false');
    }
    for (const zona of contenido.querySelectorAll('[data-acciones-grupo], [data-origen-contable]')) {
      zona.hidden = vista === 'prestamos';
    }
    const accionesPrestamos = contenido.querySelector('[data-acciones-prestamos]');
    if (accionesPrestamos) accionesPrestamos.hidden = vista !== 'prestamos';
    if (vista === 'prestamos') {
      contenido.querySelector('[data-mensajes-prestamos]').append(status);
      if (registrosPrestamos) pintarPrestamos();
      else operar(cargarPrestamos);
    } else if (status.parentNode !== panel) {
      panel.insertBefore(status, catalogo);
    }
    if (vista === 'movimientos') refrescarTasa(contenido.querySelector('[data-mov]'));
    if (enfocar) contenido.querySelector('[data-area]:not([hidden]) h2')?.focus();
  }

  function panelPrestamos(sinConfigurar) {
    return `<section class="ct-area ${sinConfigurar ? 'ct-configuracion' : ''}" id="ct-prestamos" data-area="prestamos" aria-labelledby="ct-titulo-prestamos" hidden>
      <div class="ct-titulo-seccion">
        <h2 id="ct-titulo-prestamos" tabindex="-1">Préstamos</h2>
        ${sinConfigurar ? boton('Configurar cierres del grupo', 'type="button" data-vista="configuracion"') : ''}
      </div>
      <div data-mensajes-prestamos></div>
      <div data-resumen-prestamos></div>
      <details class="ct-block" data-alta-prestamo>
        <summary>Registrar un préstamo</summary>
        <form data-form-prestamo class="ct-form ct-form-prestamo">
          <label>Persona o entidad <select name="personaId" required></select></label>
          <label data-nombre-prestamo hidden>Nombre de la nueva persona <input name="persona" maxlength="240"></label>
          <label>Operación <select name="direccion"><option value="otorgado">Yo presté</option><option value="recibido">Me prestaron</option></select></label>
          <label>Monto del préstamo <input name="monto" inputmode="decimal" placeholder="0,00" required></label>
          <label>Moneda <select name="moneda"><option>USD</option><option>BS</option></select></label>
          <label>Interés por período (%) <input name="tasa" inputmode="decimal" placeholder="Ej. 5" required></label>
          <label>Frecuencia <select name="periodo">${Object.entries(frecuenciasPrestamos).map(([id, texto]) => opcion(id, texto)).join('')}</select></label>
          <label data-corte-prestamo hidden>Fecha del primer corte mensual <input type="date" name="fechaCorte" min="${estado.hoy}"></label>
          <label class="ct-nota-prestamo">Nota <input name="nota" maxlength="240"></label>
          <div class="ct-guardar-prestamo">${boton('Guardar préstamo')}</div>
        </form>
        <p class="ct-muted">El interés de referencia se calcula sobre el capital pendiente. Registra los pagos de interés por separado de los abonos a capital.</p>
      </details>
      <div data-lista-prestamos></div>
    </section>`;
  }

  const monedaPrestamo = (centavos, moneda) => numero.format(Number(centavos) / 100) + ' ' + moneda;
  const nombrePrestamo = direccion => direccion === 'otorgado' ? 'Otorgado' : 'Recibido';

  async function cargarPrestamos(idAbierto) {
    const id = estado.libro.id;
    const datos = await solicitar(base + '/' + id + '/prestamos');
    if (estado?.libro.id !== id) return;
    registrosPrestamos = datos.prestamos;
    pintarPrestamos(idAbierto);
  }

  function fichasPrestamos() {
    const personas = new Map();
    for (const p of registrosPrestamos) {
      if (!personas.has(p.personaId)) personas.set(p.personaId, { id: p.personaId, nombre: p.persona, prestamos: [] });
      personas.get(p.personaId).prestamos.push(p);
    }
    return [...personas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  function ajustarFormularioPrestamo() {
    const form = contenido.querySelector('[data-form-prestamo]');
    const nueva = form.elements.personaId.value === 'nueva';
    const mensual = form.elements.periodo.value === 'mensual';
    for (const [nombre, etiqueta, activo] of [['persona', 'nombre', nueva], ['fechaCorte', 'corte', mensual]]) {
      form.querySelector('[data-' + etiqueta + '-prestamo]').hidden = !activo;
      form.elements[nombre].disabled = !activo;
      form.elements[nombre].required = activo;
    }
  }

  function abrirFormularioPrestamo(personaId) {
    const alta = contenido.querySelector('[data-alta-prestamo]');
    const form = alta.querySelector('form');
    if (personaId) form.elements.personaId.value = personaId;
    ajustarFormularioPrestamo();
    alta.open = true;
    (personaId ? form.elements.monto : form.elements.personaId).focus();
  }

  function pintarResumenPrestamos(destino, prestamos) {
    const acumulados = new Map();
    for (const p of prestamos) {
      if (!acumulados.has(p.moneda)) acumulados.set(p.moneda, { otorgado: 0, recibido: 0 });
      acumulados.get(p.moneda)[p.direccion] += p.saldo;
    }
    const filas = [...acumulados.entries()].sort();
    destino.innerHTML = filas.length ? `
      <dl class="ct-totales-prestamos" aria-label="Capital pendiente por moneda">
        <div class="ct-monto-prestamo ct-capital-cobrar">
          <dt>Capital por cobrar</dt>
          <dd>${filas.map(([moneda, valores]) => `<span>${monedaPrestamo(valores.otorgado, moneda)}</span>`).join('')}</dd>
        </div>
        <div class="ct-monto-prestamo ct-capital-pagar">
          <dt>Capital por pagar</dt>
          <dd>${filas.map(([moneda, valores]) => `<span>${monedaPrestamo(valores.recibido, moneda)}</span>`).join('')}</dd>
        </div>
      </dl>` : '';
  }

  function filtrarDirectorioPrestamos() {
    const texto = textoPersonaPrestamo.normalize('NFKC').trim().toLocaleLowerCase('es');
    let visibles = 0;
    for (const entrada of contenido.querySelectorAll('[data-persona-lista]')) {
      entrada.hidden = !entrada.querySelector('strong').textContent.normalize('NFKC').toLocaleLowerCase('es').includes(texto);
      if (!entrada.hidden) visibles++;
    }
    contenido.querySelector('[data-sin-personas]').hidden = Boolean(visibles);
  }

  function pintarPrestamos(idAbierto) {
    const resumen = contenido.querySelector('[data-resumen-prestamos]');
    if (!resumen || !registrosPrestamos) return;
    pintarResumenPrestamos(resumen, registrosPrestamos);
    const personas = fichasPrestamos();
    const alta = contenido.querySelector('[data-alta-prestamo]');
    const personaForm = alta.querySelector('[name=personaId]');
    const anterior = personaForm.value;
    personaForm.innerHTML = opcion('', 'Selecciona una persona') +
      personas.map(p => opcion(p.id, p.nombre)).join('') + opcion('nueva', 'Agregar una persona nueva');
    personaForm.value = !personas.length ? 'nueva' : anterior === 'nueva' || personas.some(p => p.id === anterior) ? anterior : '';
    ajustarFormularioPrestamo();

    const lista = contenido.querySelector('[data-lista-prestamos]');
    if (!personas.length) {
      alta.open = true;
      lista.innerHTML = '<p class="ct-muted">Registra el primer préstamo para abrir una ficha.</p>';
      return;
    }
    const abierto = registrosPrestamos.find(p => p.id === idAbierto);
    if (abierto) personaPrestamoActiva = abierto.personaId;
    const activa = personas.find(p => p.id === personaPrestamoActiva) || personas[0];
    personaPrestamoActiva = activa.id;
    const visibles = activa.prestamos.filter(p => filtroPrestamos === 'todos' || p.direccion === filtroPrestamos);
    lista.innerHTML = `
      <div class="ct-fichas-prestamos">
        <section class="ct-directorio-prestamos" aria-labelledby="ct-titulo-personas">
          <h3 id="ct-titulo-personas">Personas y entidades</h3>
          <label>Buscar <input type="search" data-buscar-persona value="${esc(textoPersonaPrestamo)}" placeholder="Nombre"></label>
          <ul>
            ${personas.map(persona => `<li data-persona-lista>
              <button type="button" data-ficha-persona="${persona.id}" aria-pressed="${persona.id === personaPrestamoActiva}">
                <strong>${esc(persona.nombre)}</strong>
                <small>${persona.prestamos.length} ${persona.prestamos.length === 1 ? 'préstamo' : 'préstamos'}</small>
              </button>
            </li>`).join('')}
          </ul>
          <p class="ct-muted" data-sin-personas hidden>No hay coincidencias.</p>
        </section>
        <section class="ct-ficha-prestamos" aria-labelledby="ct-titulo-ficha-prestamos">
          <div class="ct-titulo-seccion ct-encabezado-prestamos">
            <h3 id="ct-titulo-ficha-prestamos">${esc(activa.nombre)}</h3>
            ${boton('Agregar préstamo', 'type="button" data-prestamo-en-ficha')}
          </div>
          <div data-resumen-ficha></div>
          <div class="ct-prestamos-barra">
            <h4>${activa.prestamos.length} ${activa.prestamos.length === 1 ? 'préstamo' : 'préstamos'}</h4>
            <label class="ct-filtro-prestamos">Tipo <select data-filtro-prestamos>
            ${opcion('todos','Todos los préstamos')}${opcion('otorgado','Otorgados')}${opcion('recibido','Recibidos')}
            </select></label>
          </div>
          ${visibles.length ? visibles.map(p => tarjetaPrestamo(p, idAbierto)).join('') :
            '<p class="ct-muted">No hay préstamos de este tipo para la persona seleccionada.</p>'}
        </section>
      </div>`;
    pintarResumenPrestamos(lista.querySelector('[data-resumen-ficha]'), activa.prestamos);
    lista.querySelector('[data-filtro-prestamos]').value = filtroPrestamos;
    filtrarDirectorioPrestamos();
  }

  function tarjetaPrestamo(p, idAbierto) {
    const fmt = n => monedaPrestamo(n, p.moneda);
    const intereses = p.abonos.reduce((total, a) => total + Number(a.interes), 0);
    const reversados = new Set(p.abonos.map(a => a.reversionDe).filter(Boolean));
    const otorgado = p.direccion === 'otorgado';
    const capital = Number(p.principal);
    const abonado = capital - p.saldo;
    const fechaPrestamo = fechaCorta.format(new Date(p.fecha + 'T00:00:00Z'));
    const corte = p.proximaFecha ? fechaCorta.format(new Date(p.proximaFecha + 'T00:00:00Z')) : null;
    return `<details class="ct-prestamo" data-prestamo-id="${p.id}" ${p.id === idAbierto ? 'open' : ''}>
      <summary>
        <span class="ct-prestamo-clasificacion">
          <span class="ct-prestamo-tipo ${otorgado ? 'ct-capital-cobrar' : 'ct-capital-pagar'}">${nombrePrestamo(p.direccion)}</span>
          <span class="ct-prestamo-fecha">${fechaPrestamo}</span>
          <small>${frecuenciasPrestamos[p.periodo]} · ${formatoTasaPrestamo.format(p.tasa)} % por período</small>
        </span>
        <span class="ct-prestamo-saldo">${fmt(p.saldo)}
          <small>${corte ? 'Próximo corte · ' + corte : 'Capital liquidado'}</small>
        </span>
      </summary>
      <div class="ct-prestamo-avance">
        <div><strong>Capital abonado</strong><span>${fmt(abonado)}</span></div>
        <progress value="${abonado}" max="${capital}" aria-label="Progreso del capital abonado"></progress>
      </div>
      <dl class="ct-prestamo-cifras">
        <div><dt>Capital inicial</dt><dd>${fmt(capital)}</dd></div>
        <div><dt>Interés por período</dt><dd>${fmt(p.interesPeriodo)}</dd></div>
        <div><dt>${otorgado ? 'Interés cobrado' : 'Interés pagado'}</dt><dd>${fmt(intereses)}</dd></div>
        ${p.primerCorte ? `<div><dt>Primer corte</dt><dd>${fechaCorta.format(new Date(p.primerCorte + 'T00:00:00Z'))}</dd></div>` : ''}
      </dl>
      ${p.nota ? '<p class="ct-muted ct-prestamo-nota">' + esc(p.nota) + '</p>' : ''}
      <details class="ct-block"><summary>${p.direccion === 'otorgado' ? 'Registrar cobro' : 'Registrar pago'}</summary>
        <form data-abono-prestamo class="ct-form">
          <label>Fecha <input name="fecha" type="date" min="${p.fecha}" max="${estado.hoy}" value="${estado.hoy}" required></label>
          <label>Abono a capital (${p.moneda}) <input name="capital" inputmode="decimal" placeholder="0,00"></label>
          <label>Interés (${p.moneda}) <input name="interes" inputmode="decimal" placeholder="0,00"></label>
          <label>Referencia o nota <input name="referencia" maxlength="240"></label>
          ${boton('Guardar movimiento del préstamo')}
        </form>
      </details>
      ${p.abonos.length ? `<details class="ct-block"><summary>Movimientos del préstamo</summary>
        <ul class="ct-abonos-prestamo">${p.abonos.map(a => `<li>
          <div><strong>${a.reversionDe ? 'Reversión' : 'Abono'} · ${fechaCorta.format(new Date(a.fecha + 'T00:00:00Z'))}</strong>
            <p>Capital ${fmt(a.capital)} · Interés ${fmt(a.interes)}${a.referencia ? ' · ' + esc(a.referencia) : ''}</p></div>
          ${!a.reversionDe && !reversados.has(a.id) ? `<details><summary>Revertir</summary>
            <form data-abono-prestamo class="ct-form">
              <input type="hidden" name="fecha" value="${estado.hoy}">
              <input type="hidden" name="reversionDe" value="${a.id}">
              <label>Motivo <input name="referencia" maxlength="240" required></label>
              ${boton('Confirmar reversión')}
            </form></details>` : ''}
        </li>`).join('')}</ul>
      </details>` : ''}
    </details>`;
  }

  function ajustarMovimiento() {
    const f = contenido.querySelector('[data-mov]');
    const tipo = f.elements.tipo.value;
    const inicial = tipo === 'inicial', reversion = tipo === 'reversion', compensacion = tipo === 'compensacion';
    const esPago = tipo === 'cobro' || tipo === 'pago';
    const requiereTasa = esPago && f.elements.monedaPago.value !== estado.libro.moneda;
    const pagoVinculado = tipo === 'cobro' && Boolean(f.elements.cuentaDestino.value);
    const campos = { partida: !inicial && !reversion, cliente: inicial, origen: inicial, sentido: inicial,
      monto: !reversion, metodo: esPago, banco: esPago, 'moneda-pago': esPago, fuente: requiereTasa,
      destino: compensacion, reversion, 'banco-destino': pagoVinculado, 'ref-destino': pagoVinculado };
    f.querySelector('[data-cotizacion]').hidden = !requiereTasa;
    const vinculo = f.querySelector('[data-pago-vinculado]');
    vinculo.hidden = vinculo.disabled = tipo !== 'cobro';
    for (const [nombre, visible] of Object.entries(campos)) {
      const label = f.querySelector('[data-' + nombre + ']');
      label.hidden = !visible;
      const input = label.querySelector('input, select');
      input.disabled = !visible;
      input.required = visible && !['metodo', 'sentido', 'banco', 'banco-destino', 'ref-destino'].includes(nombre);
    }
    f.elements.referencia.required = reversion;
    for (const opcionCuenta of f.elements.cuenta.options) {
      if (!opcionCuenta.value) continue;
      const [semana, cliente] = JSON.parse(opcionCuenta.value);
      const saldo = estado.cuentas.find(c => c.semana === semana && c.cliente === cliente)?.saldo || 0;
      const valida = tipo === 'pago' ? saldo < 0 : saldo > 0;
      opcionCuenta.hidden = opcionCuenta.disabled = !valida;
      if (!valida && opcionCuenta.selected) f.elements.cuenta.value = '';
    }
    const seleccion = f.elements.cuenta.value ? JSON.parse(f.elements.cuenta.value) : [];
    if (compensacion) {
      f.elements.semanaDestino.innerHTML = opcion('', 'Elige el premio') + estado.cuentas
        .filter(c => c.cliente === seleccion[1] && c.saldo < 0)
        .map(c => opcion(c.semana, c.semana + ' · ' + importe(-c.saldo))).join('');
    }
  }

  function consultarClaveTasa(form) {
    if (form.elements.fuenteTasa.disabled || !form.elements.fecha.value) return '';
    return form.elements.fuenteTasa.value + ':' + form.elements.fecha.value;
  }

  function mostrarTasa(form) {
    const cotizacion = cotizacionPago?.tasa;
    if (!cotizacion || cotizacionPago.clave !== consultarClaveTasa(form)) return;
    const { tasa, fuente, vigencia, fecha } = cotizacion;
    const valor = Number(tasa);
    const digitado = form.elements.monto.value.trim();
    const monto = /^\d+(?:[.,]\d{1,2})?$/.test(digitado) ? Number(digitado.replace(',', '.')) : null;
    const esBs = form.elements.monedaPago.value === 'BS';
    const precio = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 6 }).format(valor);
    const equivalente = monto === null ? '' : ' · Equivale a ' + importe(Math.round((esBs ? monto / valor : monto * valor) * 100));
    form.querySelector('output').textContent = (fuente === 'bcv' ? 'BCV' : 'Binance P2P') + ' · ' + precio +
      (fuente === 'bcv' ? ' Bs/USD' : ' Bs/USDT (referencia)') + (fecha === vigencia ? '' : ' · Vigente desde ' + vigencia) + equivalente;
  }

  async function refrescarTasa(form, forzar = false) {
    if (!form || vistaActual !== 'movimientos') return;
    const clave = consultarClaveTasa(form);
    if (!clave) {
      revisionTasa++;
      cotizacionPago = null;
      return;
    }
    if (!forzar && cotizacionPago?.clave === clave && cotizacionPago.tasa) {
      mostrarTasa(form);
      return;
    }
    const solicitud = ++revisionTasa;
    if (cotizacionPago?.clave !== clave) cotizacionPago = null;
    const output = form.querySelector('output');
    if (!cotizacionPago) output.textContent = 'Consultando tasa…';
    const params = new URLSearchParams({ fuente: form.elements.fuenteTasa.value, fecha: form.elements.fecha.value });
    try {
      const tasa = await solicitar(base + '/' + estado.libro.id + '/tasa?' + params);
      if (solicitud !== revisionTasa || !form.isConnected) return;
      cotizacionPago = { clave, tasa };
      mostrarTasa(form);
    } catch (error) {
      if (solicitud === revisionTasa && form.isConnected) {
        cotizacionPago = null;
        output.textContent = error.message;
      }
    }
  }

  let origenImportacion = 'lista';

  async function cargarArchivo(archivo, origen) {
    if (!archivo) return;
    if (archivo.size > 5 * 1024 * 1024) throw new Error('El archivo debe pesar como máximo 5 MB.');
    const formulario = contenido.querySelector('[data-importar]');
    let resultado;
    const avisos = formulario.querySelector('[data-importar-aviso]');
    if (origen === 'excel') {
      if (!window.XLSX) throw new Error('La herramienta de Excel está cargando. Vuelve a intentar.');
      const libro = XLSX.read(await archivo.arrayBuffer(), { sheetRows: 2100 });
      const hoja = libro.Sheets[libro.SheetNames[0]];
      if (!hoja) throw new Error('El Excel está vacío.');
      if (hoja['!fullref'] && XLSX.utils.decode_range(hoja['!fullref']).e.r >= 2100) {
        throw new Error('La primera hoja supera el límite de filas.');
      }
      const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, blankrows: false, raw: true });
      const normalizar = v => String(v || '').trim().toLowerCase();
      const cabecera = filas.findIndex(f => f.some(v => /^(cliente|nombre)$/.test(normalizar(v))) &&
        f.some(v => /^(saldo|monto|saldo del cliente)$/.test(normalizar(v))));
      if (cabecera < 0) throw new Error('La primera hoja debe tener las columnas Cliente y Saldo. Puedes descargar la plantilla.');
      const cliente = filas[cabecera].findIndex(v => /^(cliente|nombre)$/.test(normalizar(v)));
      const saldo = filas[cabecera].findIndex(v => /^(saldo|monto|saldo del cliente)$/.test(normalizar(v)));
      const lista = filas.slice(cabecera + 1).filter(f => f[cliente] != null || f[saldo] != null)
        .map(f => String(f[cliente] ?? '') + '\t' + String(f[saldo] ?? '')).join('\n');
      resultado = await post('/' + estado.libro.id + '/importar/datos', { lista });
    } else {
      const foto = await new Promise((resolve, reject) => {
        const lector = new FileReader();
        lector.onload = () => resolve(lector.result);
        lector.onerror = () => reject(new Error('No se pudo abrir la foto.'));
        lector.readAsDataURL(archivo);
      });
      resultado = await post('/' + estado.libro.id + '/importar/datos', { foto });
    }
    if (!resultado.filas.length) throw new Error('No se detectaron saldos. Revisa el archivo o pega los datos manualmente.');
    origenImportacion = origen;
    formulario.elements.lista.value = resultado.filas.map(f => f.cliente + '\t' + f.saldo).join('\n');
    if (resultado.comision !== '') formulario.elements.comision.value = resultado.comision;
    avisos.innerHTML = resultado.avisos.length
      ? `<details><summary>${resultado.avisos.length} líneas sin interpretar</summary><pre>${esc(resultado.avisos.join('\n'))}</pre></details>`
      : '';
    if (origen === 'foto') {
      avisos.insertAdjacentHTML('afterbegin', '<p class="ct-muted">Compara cada fila con la foto y corrige nombres, signos o montos antes de revisar.</p>');
    }
    contenido.querySelector('[data-previa-resultado]').replaceChildren();
    previa = importacionRevision = null;
  }

  function descargarPlantilla() {
    if (!window.XLSX) throw new Error('La herramienta de Excel está cargando. Vuelve a intentar.');
    const archivo = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(archivo, XLSX.utils.aoa_to_sheet([['Cliente', 'Saldo']]), 'Semana');
    XLSX.writeFile(archivo, 'plantilla-semana-contable.xlsx');
  }

  function renderPrevia() {
    const bloque = contenido.querySelector('[data-previa-resultado]');
    const anterior = new Map((previa.anterior?.datos.clientes || []).map(c => [c.cliente, c]));
    const actual = new Map(previa.datos.clientes.map(c => [c.cliente, c]));
    const clientes = [...new Set([...actual.keys(), ...anterior.keys()])].sort((a, b) => a.localeCompare(b, 'es'));
    bloque.innerHTML = `<h3>${previa.desde} a ${previa.hasta}</h3><p>${previa.datos.clientes.length} clientes · Revisa los nombres y los saldos.</p>
      <p>${previa.datos.origen ? 'Importación · ' + esc(previa.datos.origen) + ' · ' : ''}Comisión del grupo <strong>${importe(previa.datos.comision)}</strong>
      ${previa.anterior ? ' · Diferencia de comisión ' + importe(previa.datos.comision - previa.anterior.datos.comision) : ''}</p>
      ${tabla(['Cliente', 'Saldo del cliente', ...(previa.anterior ? ['Cambio de saldo'] : [])],
      clientes.map(c => [c, importe(actual.get(c)?.saldo || 0),
        ...(previa.anterior ? [importe((actual.get(c)?.saldo || 0) - (anterior.get(c)?.saldo || 0))] : [])]), [1, 2])}
      ${boton(previa.anterior ? 'Confirmar revisión' : 'Confirmar cierre', 'type="button" data-confirmar')}`;
  }

  function renderInforme() {
    const { cierres, cuentas, movimientos, historial, filtros } = estado;
    const { desde, hasta, cliente } = filtros;
    const fechas = fecha => fecha >= desde && fecha <= hasta;
    const clienteVisible = nombre => !cliente || cliente === nombre;
    const cierresPeriodo = cierres.filter(c => fechas(c.hasta));
    const historialPeriodo = historial.filter(c => fechas(c.hasta));
    const movimientosPeriodo = movimientos.filter(m => fechas(m.fecha) && clienteVisible(m.cliente));
    const porId = new Map(movimientos.map(m => [m.id, m]));
    const signoCaja = m => m.tipo === 'reversion' ? porId.get(m.contraparte)?.tipo : m.tipo;
    const cobrado = movimientosPeriodo.filter(m => signoCaja(m) === 'cobro').reduce((s, m) => s - Number(m.centavos), 0);
    const pagado = movimientosPeriodo.filter(m => signoCaja(m) === 'pago').reduce((s, m) => s + Number(m.centavos), 0);
    const cierrePorSemana = new Map(cierres.map(c => [c.desde, c]));
    const saldos = cuentas.filter(c => clienteVisible(c.cliente)).map(c => ({ ...c, pendiente: 0 }));
    const porCuenta = new Map(saldos.map(c => [JSON.stringify([c.semana, c.cliente]), c]));
    for (const cuenta of saldos) {
      if ((cierrePorSemana.get(cuenta.semana)?.hasta || cuenta.semana) <= hasta) cuenta.pendiente = cuenta.original;
    }
    for (const m of movimientos) {
      if (m.fecha <= hasta && clienteVisible(m.cliente)) porCuenta.get(JSON.stringify([m.semana, m.cliente])).pendiente += Number(m.centavos);
    }
    const pendientes = saldos.filter(c => c.pendiente);
    const porCobrar = pendientes.reduce((s, c) => s + Math.max(c.pendiente, 0), 0);
    const porPagar = pendientes.reduce((s, c) => s + Math.max(-c.pendiente, 0), 0);
    const desglose = cierresPeriodo.flatMap(c => c.datos.clientes.filter(f => clienteVisible(f.cliente))
      .map(f => [c.desde, c.hasta, f.cliente, f.ganado, f.perdido, f.saldo, f.comision]));
    const produccion = cierresPeriodo.map(c => {
      const filas = c.datos.clientes.filter(f => clienteVisible(f.cliente));
      return [c.desde, c.hasta, filas.reduce((s, f) => s + Math.max(-f.saldo, 0), 0),
        filas.reduce((s, f) => s + Math.max(f.saldo, 0), 0),
        cliente ? filas.some(f => f.comision === null) ? null : filas.reduce((s, f) => s + f.comision, 0) : c.datos.comision, c.version];
    });
    const meses = new Map();
    for (const [, fin, pierden, ganan, valor] of produccion) {
      const mes = fin.slice(0, 7);
      const totales = meses.get(mes) || [mes, 0, 0, 0];
      totales[1] += pierden;
      totales[2] += ganan;
      totales[3] = valor === null || totales[3] === null ? null : totales[3] + valor;
      meses.set(mes, totales);
    }
    const comision = produccion.some(f => f[4] === null) ? null : produccion.reduce((s, f) => s + f[4], 0);
    const alCierre = c => cierrePorSemana.get(c.semana)?.hasta || c.semana;
    const dias = c => Math.max(0, (Date.parse(hasta) - Date.parse(alCierre(c))) / 86400000);
    const registros = movimientosPeriodo.map(m => {
      const pago = m.detalle_pago;
      const tasa = pago?.tasa;
      return [m.fecha, m.semana, m.cliente, etiquetas[m.tipo], Number(m.centavos), m.metodo,
        pago?.banco || '', m.referencia, pago?.moneda || '', pago ? pago.centavos / 100 : null,
        tasa ? Number(tasa.tasa) : null, tasa?.fuente || '', tasa?.vigencia || '', pago?.clienteVinculado || '', m.actor, m.id];
    });
    const nombreOrigen = { excel: 'Excel', lista: 'Lista', foto: 'Foto' };
    const versiones = historialPeriodo.flatMap(c => {
      if (!cliente) return [[c.desde, c.hasta, c.version, c.creado_en.slice(0, 10), c.datos.comision, nombreOrigen[c.datos.origen] || 'Grupo']];
      return c.datos.clientes.filter(f => f.cliente === cliente)
        .map(f => [c.desde, c.hasta, c.version, c.creado_en.slice(0, 10), f.saldo, nombreOrigen[c.datos.origen] || 'Grupo']);
    });
    const secciones = [
      ['Por cobrar y por pagar', ['Cliente', 'Semana de origen', 'Por cobrar', 'Por pagar', 'Días desde el cierre'],
        pendientes.map(c => [c.cliente, c.semana, Math.max(c.pendiente,0), Math.max(-c.pendiente,0), dias(c)]), [2, 3]],
      ['Producción semanal', ['Desde', 'Hasta', 'Pierden (neto)', 'Ganan (neto)', cliente ? 'Comisión atribuida' : 'Comisión del grupo', 'Versión'], produccion, [2, 3, 4]],
      ['Producción mensual', ['Mes', 'Pierden (neto)', 'Ganan (neto)', cliente ? 'Comisión atribuida' : 'Comisión del grupo'], [...meses.values()], [1, 2, 3]],
      ['Detalle por cliente y semana', ['Desde', 'Hasta', 'Cliente', 'Ganado', 'Perdido', 'Saldo del cliente', 'Comisión atribuida'], desglose, [3, 4, 5, 6]],
      ['Movimientos', ['Fecha', 'Semana aplicada', 'Cliente', 'Tipo', 'Impacto en cuenta', 'Método', 'Banco o plataforma', 'Referencia', 'Moneda del pago', 'Monto original', 'Tasa aplicada', 'Fuente', 'Vigencia', 'Cliente vinculado', 'Registrado por', 'ID'], registros, [4]],
      ['Historial de cierres', ['Desde', 'Hasta', 'Versión', 'Fecha de registro', cliente ? 'Saldo del cliente' : 'Comisión', 'Origen'], versiones, [4]]
    ];
    const indicadores = [['Me deben al corte', porCobrar], ['Debo al corte', porPagar],
      ['Cobrado en el período', cobrado], ['Pagado en el período', pagado],
      ['Flujo de caja del período', cobrado - pagado], [cliente ? 'Comisión atribuida' : 'Comisión generada', comision]];
    contenido.querySelector('[data-corte]').textContent = 'Corte al ' + fechaCorta.format(new Date(hasta + 'T00:00:00Z'));
    const totalesPrincipales = indicadores.slice(0, 2).map(([nombre, monto], i) =>
      `<div class="ct-total ${i === 0 ? 'ct-por-cobrar' : 'ct-por-pagar'}">
        <dt>${nombre}</dt><dd>${importe(monto)}</dd>
      </div>`).join('');
    const totalesPeriodo = indicadores.slice(2).map(([nombre, monto]) =>
      `<div><dt>${nombre}</dt><dd>${monto === null ? '—' : importe(monto)}</dd></div>`).join('');
    contenido.querySelector('[data-informe]').innerHTML = `
      <dl class="ct-saldos-principales">${totalesPrincipales}</dl>
      <dl class="ct-kpis">${totalesPeriodo}</dl>
      <div class="ct-vistas-informe" role="tablist" aria-label="Detalle del informe">
        ${vistasInforme.map(([id, etiqueta]) => `<button type="button" role="tab" id="ct-tab-${id}" aria-controls="ct-informe-${id}" data-informe-tab="${id}">${etiqueta}</button>`).join('')}
      </div>
      ${vistasInforme.map(([id, , grupos]) => `
        <div class="ct-vista-informe" id="ct-informe-${id}" role="tabpanel" aria-labelledby="ct-tab-${id}" data-informe-vista="${id}" tabindex="0" hidden>
          ${grupos.map(i => {
            const [titulo, columnas, filas, indices] = secciones[i];
            return `<section class="ct-informe-bloque"><h3>${titulo}</h3>
              ${tabla(columnas, filas.map(f => f.map((v, col) => indices.includes(col) && v !== null ? importe(v) : v ?? '—')), indices)}
            </section>`;
          }).join('')}
        </div>`).join('')}`;
    mostrarInforme(vistaInforme);
    destinoExportacion = { indicadores, secciones };
  }

  function mostrarInforme(id, enfocar = false) {
    vistaInforme = id;
    for (const botonTab of contenido.querySelectorAll('[data-informe-tab]')) {
      const seleccionado = botonTab.dataset.informeTab === id;
      botonTab.setAttribute('aria-selected', String(seleccionado));
      botonTab.tabIndex = seleccionado ? 0 : -1;
      if (seleccionado && enfocar) botonTab.focus();
    }
    for (const elemento of contenido.querySelectorAll('[data-informe-vista]')) elemento.hidden = elemento.dataset.informeVista !== id;
  }

  function exportar() {
    if (!window.XLSX) throw new Error('Excel no está disponible. Recarga e intenta de nuevo.');
    const libro = XLSX.utils.book_new();
    const { indicadores, secciones } = destinoExportacion;
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([
      [estado.libro.nombre, estado.libro.grupo, estado.libro.moneda],
      [estado.filtros.desde, estado.filtros.hasta, estado.filtros.cliente || 'Todos'],
      ...indicadores.map(([nombre, monto]) => [nombre, monto === null ? null : monto / 100])
    ]), 'Resumen');
    for (const [titulo, columnas, filas, indices] of secciones) {
      const datos = filas.map(f => f.map((v, i) => indices.includes(i) && v !== null ? v / 100 : v));
      const hoja = XLSX.utils.aoa_to_sheet([columnas, ...datos]);
      hoja['!cols'] = columnas.map(c => ({ wch: Math.max(c.length + 2, 17) }));
      XLSX.utils.book_append_sheet(libro, hoja, titulo);
    }
    XLSX.writeFile(libro, 'contable-' + estado.filtros.hasta + '.xlsx');
  }

  let intentoMovimiento;
  let intentoPrestamo;
  panel.addEventListener('submit', event => {
    const f = event.target;
    event.preventDefault();
    const datos = formData(f);
    if (f.matches('[data-login]')) {
      operar(async () => {
        const { token } = await post('/sesion', datos);
        sessionStorage.setItem(claveLocal, token);
        f.reset();
        await cargarCatalogo();
      });
    } else if (f.matches('[data-form-prestamo], [data-abono-prestamo]')) {
      operar(async () => {
        const prestamoId = f.closest('[data-prestamo-id]')?.dataset.prestamoId;
        if (datos.personaId === 'nueva') delete datos.personaId;
        const ruta = '/' + estado.libro.id + '/prestamos' + (prestamoId ? '/' + prestamoId + '/abonos' : '');
        const clave = JSON.stringify([ruta, datos]);
        if (intentoPrestamo?.clave !== clave) intentoPrestamo = { clave, id: crypto.randomUUID() };
        const respuesta = await post(ruta, { ...datos, id: intentoPrestamo.id });
        if (!prestamoId) {
          filtroPrestamos = 'todos';
          textoPersonaPrestamo = '';
          f.reset();
        }
        await cargarPrestamos(prestamoId || respuesta.id);
        if (!prestamoId) contenido.querySelector('[data-alta-prestamo]').open = false;
        contenido.querySelector('.ct-prestamo[open] > summary')?.focus();
        intentoPrestamo = null;
      }, f.matches('[data-form-prestamo]') ? 'Préstamo registrado.' : 'Movimiento de préstamo registrado.');
    } else if (f.matches('[data-configuracion]')) {
      operar(async () => {
        const { inicio, moneda } = datos;
        let tokenGrupo;
        if (datos.origen === 'grupo') {
          const respuesta = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: datos.email, password: datos.password })
          });
          const accesoGrupo = await respuesta.json();
          if (!respuesta.ok || accesoGrupo.grupo?.rol !== 'administrador') {
            throw new Error(accesoGrupo.error || 'Usa el acceso del administrador del grupo de origen.');
          }
          tokenGrupo = accesoGrupo.token;
        }
        await solicitar(base + '/' + estado.libro.id + '/configuracion', {
          method: 'PUT', body: JSON.stringify({ inicio, moneda, tokenGrupo })
        });
        await abrirLibro(estado.libro.id);
      }, 'Configuración guardada.');
    } else if (f.matches('[data-previa]')) {
      operar(async () => {
        previa = importacionRevision = null;
        contenido.querySelector('[data-previa-resultado]').replaceChildren();
        fechaRevision = datos.fecha;
        previa = await solicitar(base + '/' + estado.libro.id + '/previa?fecha=' + encodeURIComponent(datos.fecha));
        renderPrevia();
      });
    } else if (f.matches('[data-importar]')) {
      operar(async () => {
        previa = importacionRevision = null;
        contenido.querySelector('[data-previa-resultado]').replaceChildren();
        const extraido = await post('/' + estado.libro.id + '/importar/datos', { lista: datos.lista });
        if (extraido.avisos.length) throw new Error('Hay líneas que no se pudieron leer: ' + extraido.avisos.slice(0, 3).join(' · '));
        const { desde, hasta } = datos;
        const comision = datos.comision.trim() || extraido.comision;
        if (comision) f.elements.comision.value = comision;
        importacionRevision = { desde, hasta, comision, filas: extraido.filas, origen: origenImportacion };
        previa = await post('/' + estado.libro.id + '/importar/previa', importacionRevision);
        renderPrevia();
      });
    } else if (f.matches('[data-mov]')) {
      operar(async () => {
        if (datos.cuenta) [datos.semana, datos.cliente] = JSON.parse(datos.cuenta);
        if (datos.cuentaDestino) [datos.semanaDestino, datos.clienteDestino] = JSON.parse(datos.cuentaDestino);
        const clave = JSON.stringify([estado.libro.id, datos]);
        if (!f.elements.fuenteTasa.disabled) {
          if (!cotizacionPago?.tasa || cotizacionPago.clave !== consultarClaveTasa(f)) throw new Error('Consulta la tasa antes de guardar el pago.');
          datos.tasaId = cotizacionPago.tasa.id;
        }
        if (intentoMovimiento?.clave !== clave) intentoMovimiento = { clave, id: crypto.randomUUID() };
        await post('/' + estado.libro.id + '/movimientos', { ...datos, id: intentoMovimiento.id });
        await abrirLibro(estado.libro.id, estado.filtros);
        intentoMovimiento = null;
      }, 'Movimiento registrado.');
    } else if (f.matches('[data-filtros]')) {
      operar(() => {
        if (datos.desde > datos.hasta) throw new Error('La fecha inicial debe ser anterior a la final.');
        estado.filtros = datos;
        renderInforme();
      });
    }
  });

  panel.addEventListener('input', event => {
    if (event.target.matches('[data-buscar-persona]')) {
      textoPersonaPrestamo = event.target.value;
      filtrarDirectorioPrestamos();
    }
    if (event.target.matches('[data-mov] [name=monto]')) mostrarTasa(event.target.form);
    if (event.target.closest('[data-importar]') && importacionRevision) {
      previa = importacionRevision = null;
      contenido.querySelector('[data-previa-resultado]').replaceChildren();
    }
  });
  panel.addEventListener('change', event => {
    if (event.target.matches('[data-form-prestamo] [name=personaId], [data-form-prestamo] [name=periodo]')) ajustarFormularioPrestamo();
    if (event.target.matches('[data-filtro-prestamos]')) {
      filtroPrestamos = event.target.value;
      pintarPrestamos();
      contenido.querySelector('[data-filtro-prestamos]').focus();
    }
    if (event.target.matches('[data-configuracion] [name=origen]')) {
      const visible = event.target.value === 'grupo';
      for (const campo of contenido.querySelectorAll('[data-origen-grupo]')) {
        campo.hidden = !visible;
        campo.querySelector('input').required = visible;
      }
    }
    if (event.target.matches('[data-excel-entrada], [data-foto]')) {
      const archivo = event.target.files[0];
      const origen = event.target.matches('[data-foto]') ? 'foto' : 'excel';
      operar(async () => {
        try { await cargarArchivo(archivo, origen); }
        finally { event.target.value = ''; }
      });
    }
    if (event.target.matches('[data-libro]')) {
      if (esperando) {
        event.target.value = estado?.libro.id || '';
        return;
      }
      const id = event.target.value;
      estado = previa = destinoExportacion = null;
      contenido.replaceChildren();
      if (id) operar(() => abrirLibro(id));
    }
    if (event.target.matches('[data-mov] [name=tipo], [data-mov] [name=cuenta], [data-mov] [name=monedaPago], [data-mov] [name=fuenteTasa], [data-mov] [name=fecha], [data-mov] [name=cuentaDestino]')) {
      ajustarMovimiento();
      refrescarTasa(event.target.form);
    }
  });

  panel.addEventListener('keydown', event => {
    const botonTab = event.target.closest('[data-informe-tab]');
    if (!botonTab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const posicion = vistasInforme.findIndex(([id]) => id === botonTab.dataset.informeTab);
    const ultimo = vistasInforme.length - 1;
    const siguiente = {
      ArrowLeft: posicion === 0 ? ultimo : posicion - 1,
      ArrowRight: posicion === ultimo ? 0 : posicion + 1,
      Home: 0,
      End: ultimo
    }[event.key];
    mostrarInforme(vistasInforme[siguiente][0], true);
  });

  panel.addEventListener('click', event => {
    const objetivo = event.target.closest('.ct-lateral button') || event.target;
    if (objetivo.matches('[data-informe-tab]')) mostrarInforme(objetivo.dataset.informeTab);
    if (objetivo.matches('[data-vista]')) mostrarVista(objetivo.dataset.vista, true);
    if (objetivo.matches('[data-nuevo-prestamo]')) abrirFormularioPrestamo();
    if (objetivo.matches('[data-prestamo-en-ficha]')) abrirFormularioPrestamo(personaPrestamoActiva);
    const fichaSeleccionada = objetivo.closest('[data-ficha-persona]');
    if (fichaSeleccionada) {
      personaPrestamoActiva = fichaSeleccionada.dataset.fichaPersona;
      filtroPrestamos = 'todos';
      pintarPrestamos();
      contenido.querySelector('[data-ficha-persona][aria-pressed="true"]')?.focus();
    }
    if (objetivo.matches('[data-registrar]') && !esperando) {
      mostrarVista('movimientos');
      const form = contenido.querySelector('[data-mov]');
      form.elements.tipo.value = objetivo.dataset.registrar;
      ajustarMovimiento();
      refrescarTasa(form);
      form.elements.cuenta.focus();
    }
    if (objetivo.matches('[data-importar-atajo]')) {
      mostrarVista('cierres');
      const opciones = contenido.querySelector('[data-importar]').closest('details');
      opciones.open = true;
      opciones.querySelector('summary').focus();
    }
    if (objetivo.matches('[data-recargar-tasa]')) refrescarTasa(objetivo.closest('form'), true);
    if (objetivo.matches('[data-plantilla]')) operar(descargarPlantilla);
    if (objetivo.matches('[data-salir]') && !esperando) mostrarAcceso();
    if (objetivo.matches('[data-confirmar]') && previa) {
      operar(async () => {
        await post('/' + estado.libro.id + '/cierres', { fecha: fechaRevision, importacion: importacionRevision, huella: previa.huella, version: previa.anterior?.version || 0 });
        await abrirLibro(estado.libro.id, estado.filtros);
      }, 'Cierre registrado.');
    }
    if (objetivo.matches('[data-periodo]')) {
      const f = contenido.querySelector('[data-filtros]');
      f.elements.desde.value = objetivo.dataset.periodo === 'mes' ? estado.hoy.slice(0, 7) + '-01' : estado.hoy.slice(0, 4) + '-01-01';
      f.elements.hasta.value = estado.hoy;
      f.requestSubmit();
    }
    if (objetivo.matches('[data-excel]')) operar(exportar);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && !esperando) refrescarTasa(contenido.querySelector('[data-mov]'), true);
  }, 5 * 60 * 1000);
  window.cargarContable = id => operar(() => cargarCatalogo(id || estado?.libro.id));
  if (cuentaPropia && !sessionStorage.getItem(claveLocal)) mostrarAcceso();
  else window.cargarContable();
})();
