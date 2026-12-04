const express = require('express');
const path = require('node:path');

const app = express();
app.use(express.static(path.resolve(__dirname, '../public'), {
  redirect: false,
  setHeaders: (res, archivo) => {
    if (/\.(?:html|m?js|css)$/i.test(archivo)) res.setHeader('Cache-Control', 'no-cache');
  }
}));
app.listen(process.env.PORT || 3000, '::', () => console.log('Ludox Portada lista'));
