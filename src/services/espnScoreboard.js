const HOSTS_ESPN = ['https://site.web.api.espn.com', 'https://site.api.espn.com'];

async function consultarMarcadoresESPN(ruta, consulta) {
  for (const host of HOSTS_ESPN) {
    try {
      const res = await fetch(host + '/apis/site/v2/sports/' + ruta + '/scoreboard?' + consulta, {
        signal: AbortSignal.timeout(7000)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const datos = await res.json();
      if (!Array.isArray(datos?.events)) throw new Error('Respuesta sin lista de partidos');
      return datos;
    } catch (error) {
      if (host === HOSTS_ESPN.at(-1)) {
        throw new Error('ESPN no entregó marcadores para ' + ruta, { cause: error });
      }
    }
  }
}

module.exports = { consultarMarcadoresESPN, HOSTS_ESPN };
