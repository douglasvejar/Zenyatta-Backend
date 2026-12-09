(() => {
  const panel = document.getElementById('vistaContable');
  const delegado = panel.hasAttribute('data-delegado');
  const cuentaPropia = delegado && !new URLSearchParams(location.search).has('empleado');
  const claveLocal = 'ludox_contable_sesion';
  const base = cuentaPropia ? '/api/contable-cuenta' : delegado ? '/api/contable' : '/api/superadmin/contable';
  const acceso = panel.querySelector('[data-login]');
  const cerrarSesion = panel.querySelector('[data-salir]');
  async function solicitar(ruta, opciones = {}) {
    if (!delegado) return apiSuperadmin(ruta, opciones);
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
  const formData = form => Object.fromEntries(new FormData(form));
  const post = (ruta, datos) => solicitar(base + ruta, { method: 'POST', body: JSON.stringify(datos) });
  const numero = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let estado, previa, importacionRevision, fechaRevision, revision = 0, esperando = false, destinoExportacion;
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
    estado = previa = destinoExportacion = null;
    contenido.replaceChildren();
    catalogo.replaceChildren();
    acceso.hidden = false;
    cerrarSesion.hidden = true;
    status.textContent = '';
  }

  async function cargarCatalogo(id) {
    const datos = await solicitar(base);
    catalogo.innerHTML = `<div class="ct-tools" ${cuentaPropia ? 'hidden' : ''}><label>Contabilidad
      <select data-libro>${opcion('', 'Selecciona una contabilidad')}${datos.libros.map(l => opcion(l.id, l.nombre + (l.grupo ? ' · ' + l.grupo : ''))).join('')}</select></label></div>
      ${datos.delegado ? '' : `<details class="ct-block" ${datos.libros.length ? '' : 'open'}><summary>Nueva contabilidad</summary>
        <form data-crear class="ct-form">
          <label>Nombre <input name="nombre" maxlength="100" required placeholder="Contable Lusho"></label>
          <label>Usuario <input name="usuario" maxlength="80" minlength="3" autocomplete="off" required></label>
          <label>Clave <input name="clave" type="password" minlength="8" maxlength="72" autocomplete="new-password" required></label>
          <label>Grupo de origen <select name="grupoId">${opcion('', 'Sin grupo · Importación manual')}${datos.grupos.map(g => opcion(g.id, g.nombre)).join('')}</select></label>
          <label>Inicio del registro <input name="inicio" type="date" max="${datos.hoy}" required></label>
          <label>Moneda <select name="moneda"><option>USD</option><option>BS</option></select></label>
          ${boton('Crear contabilidad')}
        </form>
        <p class="ct-muted">Elige el primer día de la semana que quieres importar. La moneda debe coincidir con la del Balance General de origen.</p>
      </details>`}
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
    if (!delegado) datos.accesos = await solicitar(base + '/' + id + '/accesos');
    if (solicitud !== revision || catalogo.querySelector('[data-libro]').value !== id) return;
    estado = datos;
    estado.filtros = filtros || { cliente: '', desde: datos.hoy.slice(0, 4) + '-01-01', hasta: datos.hoy };
    previa = importacionRevision = null;
    renderLibro();
  }

  function renderLibro() {
    origenImportacion = 'lista';
    const { libro, cuentas, movimientos, filtros, hoy } = estado;
    const clientes = [...new Set(cuentas.map(c => c.cliente))].sort((a, b) => a.localeCompare(b, 'es'));
    const pendientes = cuentas.filter(c => c.saldo);
    const listaClientes = clientes.map(c => opcion(c, c)).join('');
    contenido.innerHTML = `
      <div class="ct-block"><h2>${esc(libro.nombre)}</h2><p class="ct-muted">${libro.grupo ? 'Origen · Balance General de ' + esc(libro.grupo) : 'Importación manual'} · ${esc(libro.moneda)}</p>
      ${delegado ? '' : `<details class="ct-block"><summary>Usuario y clave de Contable</summary>
        <form data-credenciales class="ct-form">
          <label>Usuario <input name="usuario" value="${esc(libro.usuario)}" maxlength="80" minlength="3" autocomplete="off" required></label>
          <label>${libro.usuario ? 'Nueva clave (opcional)' : 'Clave'} <input name="clave" type="password" minlength="8" maxlength="72" autocomplete="new-password" ${libro.usuario ? '' : 'required'}></label>
          ${boton('Guardar credenciales')}
        </form><p><a href="/contable.html">Abrir el acceso de Contable</a></p>
      </details><details class="ct-block"><summary>Acceso de empleados</summary>
        ${estado.accesos.length ? `<form data-acceso class="ct-form">
          <label>Empleado <select name="empleadoId" required>${opcion('', 'Selecciona un empleado')}
            ${estado.accesos.filter(e => e.activo || e.autorizado).map(e => opcion(e.id, e.nombre + ' · ' + e.email + (e.autorizado ? ' · Autorizado' : ''))).join('')}</select></label>
          <label>Acción <select name="autorizado"><option value="si">Autorizar</option><option value="no">Revocar</option></select></label>
          ${boton('Guardar acceso')}
        </form><p class="ct-muted">Entrada para empleados autorizados · <a href="/contable.html?empleado=1">Abrir Contable</a></p>`
        : '<p class="ct-muted">El grupo todavía no tiene empleados registrados.</p>'}
      </details>`}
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
      <div data-previa-resultado></div></div>
      <div class="ct-block"><h2>Registrar movimiento</h2>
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
        <label data-metodo>Método <input name="metodo" maxlength="100" placeholder="Transferencia, efectivo…"></label>
        <label>Referencia o nota <input name="referencia" maxlength="240"></label>
        ${boton('Guardar movimiento')}
      </form></div>
      <div class="ct-block"><h2>Estado de cuentas</h2>
        <form data-filtros class="ct-form"><label>Cliente <select name="cliente">${opcion('', 'Todos')}${listaClientes}</select></label>
          <label>Desde <input name="desde" type="date" required value="${filtros.desde}"></label>
          <label>Hasta <input name="hasta" type="date" required value="${filtros.hasta}"></label>
          ${boton('Aplicar filtros')}
          ${boton('Mes actual', 'type="button" data-periodo="mes"')}
          ${boton('Año actual', 'type="button" data-periodo="anio"')}
          ${boton('Descargar Excel', 'type="button" data-excel')}
        </form><div data-informe></div>
      </div>`;
    contenido.querySelector('[data-filtros] select').value = filtros.cliente;
    ajustarMovimiento();
    renderInforme();
  }

  function ajustarMovimiento() {
    const f = contenido.querySelector('[data-mov]');
    const tipo = f.elements.tipo.value;
    const inicial = tipo === 'inicial', reversion = tipo === 'reversion', compensacion = tipo === 'compensacion';
    const campos = { partida: !inicial && !reversion, cliente: inicial, origen: inicial, sentido: inicial,
      monto: !reversion, metodo: tipo === 'cobro' || tipo === 'pago', destino: compensacion, reversion };
    for (const [nombre, visible] of Object.entries(campos)) {
      const label = f.querySelector('[data-' + nombre + ']');
      label.hidden = !visible;
      const input = label.querySelector('input, select');
      input.disabled = !visible;
      input.required = visible && !['metodo', 'sentido'].includes(nombre);
    }
    f.elements.referencia.required = reversion;
    const seleccion = f.elements.cuenta.value ? JSON.parse(f.elements.cuenta.value) : [];
    if (compensacion) {
      f.elements.semanaDestino.innerHTML = opcion('', 'Elige el premio') + estado.cuentas
        .filter(c => c.cliente === seleccion[1] && c.saldo < 0)
        .map(c => opcion(c.semana, c.semana + ' · ' + importe(-c.saldo))).join('');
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
    const registros = movimientosPeriodo.map(m => [m.fecha, m.semana, m.cliente, etiquetas[m.tipo],
      Number(m.centavos), m.metodo, m.referencia, m.actor, m.id]);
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
      ['Movimientos', ['Fecha', 'Semana aplicada', 'Cliente', 'Tipo', 'Impacto en cuenta', 'Método', 'Referencia', 'Registrado por', 'ID'], registros, [4]],
      ['Historial de cierres', ['Desde', 'Hasta', 'Versión', 'Fecha de registro', cliente ? 'Saldo del cliente' : 'Comisión', 'Origen'], versiones, [4]]
    ];
    const indicadores = [['Me deben al corte', porCobrar], ['Debo al corte', porPagar],
      ['Cobrado en el período', cobrado], ['Pagado en el período', pagado],
      ['Flujo de caja del período', cobrado - pagado], [cliente ? 'Comisión atribuida' : 'Comisión generada', comision]];
    contenido.querySelector('[data-informe]').innerHTML = `
      <dl class="ct-kpis">${indicadores.map(([nombre, monto]) => `<div><dt>${nombre}</dt><dd>${monto === null ? '—' : importe(monto)}</dd></div>`).join('')}</dl>
      ${secciones.map(([titulo, columnas, filas, indices], i) =>
        `<details class="ct-block" ${i < 2 ? 'open' : ''}><summary>${titulo}</summary>${tabla(columnas,
          filas.map(f => f.map((v, col) => indices.includes(col) && v !== null ? importe(v) : v ?? '—')), indices)}</details>`).join('')}`;
    destinoExportacion = { indicadores, secciones };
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
    } else if (f.matches('[data-credenciales]')) {
      operar(async () => {
        await solicitar(base + '/' + estado.libro.id + '/credenciales', {
          method: 'PUT', body: JSON.stringify(datos)
        });
        await abrirLibro(estado.libro.id, estado.filtros);
      }, 'Credenciales guardadas.');
    } else if (f.matches('[data-crear]')) {
      operar(async () => cargarCatalogo((await post('', datos)).id), 'Contabilidad creada.');
    } else if (f.matches('[data-acceso]')) {
      operar(async () => {
        await solicitar(base + '/' + estado.libro.id + '/accesos', {
          method: 'PUT', body: JSON.stringify({ empleadoId: datos.empleadoId, autorizado: datos.autorizado === 'si' })
        });
        await abrirLibro(estado.libro.id, estado.filtros);
        contenido.querySelector('details')?.setAttribute('open', '');
      }, 'Acceso actualizado.');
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
        const clave = JSON.stringify([estado.libro.id, datos]);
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
    if (event.target.closest('[data-importar]') && importacionRevision) {
      previa = importacionRevision = null;
      contenido.querySelector('[data-previa-resultado]').replaceChildren();
    }
  });
  panel.addEventListener('change', event => {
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
    if (event.target.matches('[data-mov] [name=tipo], [data-mov] [name=cuenta]')) ajustarMovimiento();
  });

  panel.addEventListener('click', event => {
    if (event.target.matches('[data-plantilla]')) operar(descargarPlantilla);
    if (event.target.matches('[data-salir]') && !esperando) mostrarAcceso();
    if (event.target.matches('[data-confirmar]') && previa) {
      operar(async () => {
        await post('/' + estado.libro.id + '/cierres', { fecha: fechaRevision, importacion: importacionRevision, huella: previa.huella, version: previa.anterior?.version || 0 });
        await abrirLibro(estado.libro.id, estado.filtros);
      }, 'Cierre registrado.');
    }
    if (event.target.matches('[data-periodo]')) {
      const f = contenido.querySelector('[data-filtros]');
      f.elements.desde.value = event.target.dataset.periodo === 'mes' ? estado.hoy.slice(0, 7) + '-01' : estado.hoy.slice(0, 4) + '-01-01';
      f.elements.hasta.value = estado.hoy;
      f.requestSubmit();
    }
    if (event.target.matches('[data-excel]')) operar(exportar);
  });
  window.cargarContable = id => operar(() => cargarCatalogo(id || estado?.libro.id));
  if (cuentaPropia && !sessionStorage.getItem(claveLocal)) mostrarAcceso();
  else if (delegado) window.cargarContable();
})();
