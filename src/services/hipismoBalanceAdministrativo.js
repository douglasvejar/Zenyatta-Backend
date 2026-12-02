const { armarBalance, dinero, dineroConSigno, fechaCorta } = require('../../public/oficinas-informes');
const { rangoSemanaActualPozo } = require('./pozo');
const { construirCierreFinalHipismo } = require('./hipismoResumenCliente');
const { svgAPng, FILAS_POR_FOTO } = require('./saldosSemanaImagen');

const escapar = valor => String(valor).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

function paginasBalance({ nombre, desde, hasta, cierre }) {
  const balance = armarBalance(cierre);
  const { pierden, ganan } = balance;
  const paginas = Math.max(1, Math.ceil(Math.max(pierden.length, ganan.length) / FILAS_POR_FOTO));
  return Array.from({ length: paginas }, (_, pagina) => {
    const ultima = pagina === paginas - 1;
    const inicio = pagina * FILAS_POR_FOTO;
    const columnas = [
      { titulo: 'PIERDEN', filas: pierden.slice(inicio, inicio + FILAS_POR_FOTO), color: '#b91c1c', fondo: '#fef2f2', x: 32 },
      { titulo: 'GANAN', filas: ganan.slice(inicio, inicio + FILAS_POR_FOTO), color: '#15803d', fondo: '#ecfdf5', x: 620 }
    ];
    const filas = Math.max(1, ...columnas.map(c => c.filas.length));
    const pie = 178 + filas * 36;
    const alto = pie + (ultima ? 145 : 24);
    const texto = (x, y, contenido, opciones = '') => `<text x="${x}" y="${y}" ${opciones}>${escapar(contenido)}</text>`;
    const negrita = 'font-weight="700"';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${alto}" viewBox="0 0 1200 ${alto}" font-family="Poppins" font-size="20" fill="#142b2c">
      <rect width="1200" height="${alto}" fill="#fff"/>
      ${texto(32, 53, nombre, negrita + ' font-size="30"')}
      ${texto(32, 100, 'BALANCE GENERAL', negrita + ' fill="#245e5d" font-size="29"')}
      ${texto(1168, 53, fechaCorta(desde) + ' – ' + fechaCorta(hasta), 'text-anchor="end" fill="#516563"')}
      ${paginas > 1 ? texto(1168, 100, `${pagina + 1} / ${paginas}`, 'text-anchor="end"') : ''}
      ${columnas.map(({ titulo, filas: lista, color, fondo, x }) => `
        <rect x="${x}" y="128" width="548" height="43" rx="6" fill="${fondo}"/>
        ${texto(x + 14, 157, titulo, negrita + ' fill="' + color + '"')}
        ${lista.map((c, i) => {
          const y = 199 + i * 36;
          const nombreVisible = c.nombre.length > 37 ? c.nombre.slice(0, 36) + '…' : c.nombre;
          return texto(x + 14, y, nombreVisible) +
            texto(x + 534, y, dineroConSigno(c.saldo), negrita + ' text-anchor="end" fill="' + color + '"') +
            `<path d="M${x} ${y + 9}h548" stroke="#e5eceb"/>`;
        }).join('')}
        ${filas === 1 && lista.length === 0 ? texto(x + 14, 199, 'Sin movimientos', 'fill="#516563"') : ''}
      `).join('')}
      ${ultima ? `
        <rect x="32" y="${pie + 11}" width="1136" height="114" rx="8" fill="#ecf5f4"/>
        ${texto(48, pie + 42, 'TOTAL PIERDEN  ' + dineroConSigno(balance.totalPierden), negrita + ' fill="#b91c1c"')}
        ${texto(636, pie + 42, 'TOTAL GANAN  ' + dineroConSigno(balance.totalGanan), negrita + ' fill="#15803d"')}
        ${texto(48, pie + 77, 'TOTAL DE CLIENTES E ÍTEMS', negrita)}
        ${texto(1152, pie + 77, dineroConSigno(balance.totalClientes), negrita + ' text-anchor="end"')}
        ${texto(48, pie + 111, 'COMISIÓN GRUPO', negrita)}
        ${texto(1152, pie + 111, dinero(balance.comisionOficina), negrita + ' text-anchor="end"')}
      ` : ''}
    </svg>`;
  });
}

async function generarFotosBalanceAdministrativo(grupoId, nombre) {
  const { desde, hasta } = await rangoSemanaActualPozo(grupoId);
  const cierre = await construirCierreFinalHipismo(grupoId, desde, hasta);
  return paginasBalance({ nombre, desde, hasta, cierre }).map(svgAPng).filter(Boolean);
}

module.exports = { paginasBalance, generarFotosBalanceAdministrativo };
