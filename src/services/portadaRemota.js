const { Readable } = require('node:stream');

const rutasPortada = new Set([
  '/', '/index.html', '/inicio-asistente.js', '/precios.html', '/quienes-somos.html',
  '/producto-hipico.html', '/producto-hipico-ia.html', '/producto-deportes.html'
]);

function portadaRemota(origen) {
  if (!origen) return (_req, _res, next) => next();
  const servidor = new URL(origen);
  return async (req, res, next) => {
    if (!rutasPortada.has(req.path) || !['GET', 'HEAD'].includes(req.method)) return next();
    try {
      const respuesta = await fetch(new URL(req.path, servidor), {
        method: req.method,
        redirect: 'manual',
        signal: AbortSignal.timeout(2500)
      });
      if (!respuesta.ok) {
        await respuesta.body?.cancel();
        return next();
      }
      const tipo = respuesta.headers.get('content-type');
      if (tipo) res.setHeader('Content-Type', tipo);
      res.setHeader('Cache-Control', 'no-cache');
      if (!respuesta.body) return res.end();
      const contenido = Readable.fromWeb(respuesta.body);
      contenido.once('error', () => res.destroy());
      res.once('close', () => contenido.destroy());
      contenido.pipe(res);
    } catch {
      if (res.headersSent) return res.destroy();
      return next();
    }
  };
}

module.exports = { portadaRemota, rutasPortada };
