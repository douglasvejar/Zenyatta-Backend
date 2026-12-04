const { Readable } = require('node:stream');

function esRutaWeb(ruta) {
  return ruta === '/' || (!/^\/api(?:\/|$)/i.test(ruta) &&
    /\.(?:html|css|js|mjs|json|svg|png|jpe?g|webp|avif|gif|ico|woff2?|ttf|mp4|webm|pdf|txt|xml|webmanifest)$/i.test(ruta));
}

function portadaRemota(origen) {
  if (!origen) return (_req, _res, next) => next();
  const servidor = new URL(origen);
  return async (req, res, next) => {
    if (!esRutaWeb(req.path) || !['GET', 'HEAD'].includes(req.method)) return next();
    const destino = new URL(servidor);
    destino.pathname = req.path;
    const control = new AbortController();
    const espera = setTimeout(() => control.abort(), 2500);
    try {
      const headers = {};
      for (const campo of ['range', 'if-range', 'if-none-match', 'if-modified-since']) {
        if (req.headers[campo]) headers[campo] = req.headers[campo];
      }
      const respuesta = await fetch(destino, { method: req.method, headers, redirect: 'manual', signal: control.signal });
      if (!respuesta.ok && respuesta.status !== 304) {
        await respuesta.body?.cancel();
        return next();
      }
      for (const campo of ['content-type', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control']) {
        const valor = respuesta.headers.get(campo);
        if (valor) res.setHeader(campo, valor);
      }
      res.setHeader('X-Ludox-Servicio', 'portada');
      res.statusCode = respuesta.status;
      if (!respuesta.body) return res.end();
      const contenido = Readable.fromWeb(respuesta.body);
      contenido.once('error', () => res.destroy());
      res.once('close', () => contenido.destroy());
      contenido.pipe(res);
    } catch {
      if (res.headersSent) return res.destroy();
      return next();
    } finally {
      clearTimeout(espera);
    }
  };
}

module.exports = { portadaRemota };
