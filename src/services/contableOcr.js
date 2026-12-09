const path = require('node:path');
const { exigir } = require('./contable');

let ocupado = false;

async function leerFoto(foto) {
  const coincidencia = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(foto);
  exigir(coincidencia && coincidencia[1].length <= 7_000_000, 'Carga una imagen PNG o JPEG de hasta 5 MB.');
  exigir(!ocupado, 'Hay otra foto procesándose. Intenta en unos segundos.', 429);
  ocupado = true;
  let worker, timer;
  try {
    const buffer = Buffer.from(coincidencia[1], 'base64');
    const { imageSize } = require('image-size');
    const { width, height, type } = imageSize(buffer);
    exigir(buffer.length <= 5 * 1024 * 1024 && ['png', 'jpg'].includes(type) &&
      width > 0 && height > 0 && width * height <= 16_000_000, 'La foto debe pesar hasta 5 MB y tener hasta 16 megapíxeles.');
    const { createWorker, PSM } = require('tesseract.js');
    const langPath = path.join(path.dirname(require.resolve('@tesseract.js-data/spa/package.json')), '4.0.0_best_int');
    worker = await createWorker('spa', 1, { langPath, cacheMethod: 'none', errorHandler: () => {} });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const resultado = await Promise.race([
      worker.recognize(buffer),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Tiempo de lectura agotado.')), 45000); })
    ]);
    exigir(resultado.data.text.trim(), 'No se pudo leer texto en la foto. Prueba con una imagen más nítida.', 422);
    return resultado.data.text;
  } catch (error) {
    if (error.statusContable) throw error;
    exigir(false, 'No se pudo leer la foto. Prueba con otra imagen o pega la lista.', 422);
  } finally {
    clearTimeout(timer);
    try { await worker?.terminate(); } finally { ocupado = false; }
  }
}

module.exports = { leerFoto };
