const db = require('../db');
const { armarBalance, dinero, fechaCorta } = require('../../public/oficinas-informes');
const { rangoSemanaActualPozo } = require('./pozo');
const { construirCierreFinalHipismo } = require('./hipismoResumenCliente');
const { fechaVenezuelaHoy } = require('./fechaVenezuela');
const { numeroSemanaISO } = require('./fechaSemana');
const { cargarEstiloGrupo, svgAPng, FILAS_POR_FOTO } = require('./saldosSemanaImagen');

const escapar = valor => String(valor).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const monto = (saldo, conSigno = true) => (saldo < 0 ? '-' : saldo > 0 && conSigno ? '+' : '') + '$ ' + dinero(Math.abs(saldo));

function paginasBalance({ nombre, desde, hasta, cierre, logoDataUri, hoy = fechaVenezuelaHoy() }) {
  const { pierden, ganan, totalPierden, totalGanan, comisionOficina } = armarBalance(cierre);
  const { semana, anio } = numeroSemanaISO(desde);
  const fecha = `${fechaCorta(hoy)} · Semana del ${fechaCorta(desde)} al ${fechaCorta(hasta)} · Semana ${semana} de ${anio}`;
  const paginas = Math.max(1, Math.ceil(Math.max(pierden.length, ganan.length) / FILAS_POR_FOTO));
  const texto = (x, y, contenido, opciones = '') => `<text x="${x}" y="${y}" ${opciones}>${escapar(contenido)}</text>`;
  const derecha = 'text-anchor="end"';
  const negrita = 'font-weight="700"';
  const imagen = (x, y, ancho, alto, opacidad) => logoDataUri
    ? `<image x="${x}" y="${y}" width="${ancho}" height="${alto}" opacity="${opacidad}" xlink:href="${escapar(logoDataUri)}"/>`
    : '';

  return Array.from({ length: paginas }, (_, pagina) => {
    const ultima = pagina === paginas - 1;
    const inicio = pagina * FILAS_POR_FOTO;
    const primeraFila = logoDataUri ? 418 : 164;
    const columnas = [
      { id: 'pierden', titulo: 'Pierden', lista: pierden, total: totalPierden, color: '#dc2626', oscuro: '#7f1d1d', borde: '#f87171', x: 41 },
      { id: 'ganan', titulo: 'Ganan', lista: ganan, total: totalGanan, color: '#16a34a', oscuro: '#14532d', borde: '#4ade80', x: 775 }
    ].map(col => ({ ...col, filas: col.lista.slice(inicio, inicio + FILAS_POR_FOTO) }));
    const cantidad = Math.max(1, ...columnas.map(c => c.filas.length));
    const franja = primeraFila + cantidad * 50 + 82;
    const alto = franja + (ultima ? 157 : -34);

    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1518" height="${alto}" viewBox="0 0 1518 ${alto}" font-family="Poppins" font-size="21" fill="#163324">
      <defs>
        <linearGradient id="pierden"><stop stop-color="#fee2e2"/><stop offset="1" stop-color="#fecaca"/></linearGradient>
        <linearGradient id="ganan"><stop stop-color="#dcfce7"/><stop offset="1" stop-color="#bbf7d0"/></linearGradient>
        <linearGradient id="comision"><stop stop-color="#d97706"/><stop offset="1" stop-color="#f59e0b"/></linearGradient>
      </defs>
      <rect x="1" y="1" width="1516" height="${alto - 2}" rx="19" fill="#fff" stroke="#dce4df" stroke-width="2"/>
      ${imagen(650, 97, 205, 147, 1)}
      ${imagen(500, Math.max(170, (primeraFila + franja - 380) / 2), 510, 380, .13)}
      <rect x="45" y="${primeraFila - 144}" width="28" height="32" rx="3" fill="#facc15" stroke="#272019" stroke-width="2"/>
      <path d="M50 ${primeraFila - 142}v28" stroke="#78350f" stroke-width="2"/>
      ${texto(83, primeraFila - 116, 'Balance General — ' + nombre, negrita + ' font-size="30"')}
      ${texto(41, primeraFila - 84, fecha, 'fill="#597267" font-size="23"')}
      ${paginas > 1 ? texto(1477, primeraFila - 84, `${pagina + 1} / ${paginas}`, derecha) : ''}
      ${columnas.map(({ id, titulo, filas, total, color, oscuro, borde, x }) => `
        <path d="${id === 'pierden' ? `M${x + 3} ${primeraFila - 44}h17l-8.5 17z` : `M${x + 3} ${primeraFila - 27}h17l-8.5 -17z`}" fill="${color}"/>
        ${texto(x + 35, primeraFila - 24, titulo, negrita + ' font-size="26"')}
        ${filas.map((c, i) => {
          const y = primeraFila + i * 50;
          const n = c.nombre.trim().toLowerCase();
          const nombreVisible = n.charAt(0).toUpperCase() + (n.length > 39 ? n.slice(1, 38) + '…' : n.slice(1));
          return `<rect x="${x}" y="${y}" width="701" height="44" rx="14" fill="#edf6f0" fill-opacity=".62" stroke="#d8e2dc" stroke-width="2"/>` +
            texto(x + 17, y + 31, nombreVisible, 'font-weight="500"') +
            texto(x + 684, y + 31, monto(c.saldo), `${negrita} ${derecha} fill="${color}"`);
        }).join('')}
        ${ultima ? `
          <rect x="${x}" y="${primeraFila + filas.length * 50 + 6}" width="701" height="46" rx="14" fill="url(#${id})" stroke="${borde}" stroke-width="2"/>
          ${texto(x + 17, primeraFila + filas.length * 50 + 37, 'TOTAL ' + titulo.toUpperCase(), `${negrita} fill="${oscuro}"`)}
          ${texto(x + 684, primeraFila + filas.length * 50 + 37, monto(total), `${negrita} ${derecha} fill="${oscuro}"`)}
        ` : ''}
      `).join('')}
      ${ultima ? `
        <rect x="41" y="${franja}" width="1436" height="120" rx="19" fill="url(#comision)"/>
        <g transform="translate(568 ${franja + 51})" stroke="#372007" stroke-width="2">
          <rect x="0" y="5" width="29" height="24" rx="4" fill="#724721"/>
          <path d="M9 5V1h11v4M0 15h29" fill="none"/>
          <path d="M12 15h5" stroke="#fbbf24"/>
        </g>
        ${texto(609, franja + 75, 'Comisión', negrita + ' fill="#301800" font-size="29"')}
        ${texto(773, franja + 79, monto(comisionOficina, false), negrita + ' fill="#301800" font-size="44"')}
      ` : ''}
    </svg>`;
  });
}

const logosBalance = new Map();

async function logoDelBalance(grupoId) {
  const { rows: [fila] } = await db.query('SELECT md5(logo_base64) AS huella, logo_mime FROM grupos WHERE id = $1', [grupoId]);
  if (!fila?.huella) return null;
  const guardado = logosBalance.get(grupoId);
  if (guardado?.huella === fila.huella && guardado.mime === fila.logo_mime) return guardado.logo;
  const { logoDataUri: logo } = await cargarEstiloGrupo(grupoId);
  if (logosBalance.size >= 16) logosBalance.delete(logosBalance.keys().next().value);
  logosBalance.set(grupoId, { huella: fila.huella, mime: fila.logo_mime, logo });
  return logo;
}

async function generarFotosBalanceAdministrativo(grupoId, nombre) {
  const { desde, hasta } = await rangoSemanaActualPozo(grupoId);
  const [cierre, logoDataUri] = await Promise.all([
    construirCierreFinalHipismo(grupoId, desde, hasta),
    logoDelBalance(grupoId)
  ]);
  return paginasBalance({ nombre, desde, hasta, cierre, logoDataUri }).map(svgAPng).filter(Boolean);
}

module.exports = { paginasBalance, generarFotosBalanceAdministrativo };
