const express = require('express');
const path = require('node:path');
const { rutasPortada } = require('./services/portadaRemota');

const app = express();
app.use((req, res, next) => {
  if (!rutasPortada.has(req.path)) return res.sendStatus(404);
  next();
});
app.use(express.static(path.resolve(__dirname, '../public'), {
  cacheControl: false,
  setHeaders: res => res.setHeader('Cache-Control', 'no-cache')
}));
app.listen(process.env.PORT || 3000, '::');
