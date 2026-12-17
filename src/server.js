const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const db = require('./db');
const { sesion, requiereHogar } = require('./auth');
const { HttpError } = require('./util');

const PUBLIC = path.join(__dirname, '..', 'public');

function crearApp() {
  const app = express();
  app.disable('x-powered-by');
  // Detrás de Cloudflare Tunnel + Nginx Proxy Manager: confiar en los proxies de la red interna.
  app.set('trust proxy', 'loopback, uniquelocal');

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; style-src-attr 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    next();
  });

  app.use(express.json({ limit: '50kb' }));
  app.use(sesion);

  // Protección CSRF: toda escritura de la API tiene que venir del fetch de la app (header propio + misma site).
  app.use('/api', (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get('X-Pedido') !== 'app') return next(new HttpError(403, 'Pedido no permitido'));
    if (req.get('Sec-Fetch-Site') && !['same-origin', 'none'].includes(req.get('Sec-Fetch-Site'))) {
      return next(new HttpError(403, 'Pedido no permitido'));
    }
    next();
  });
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.get('/api/salud', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/hogar', require('./routes/hogar'));
  app.use('/api', requiereHogar, require('./routes/config'));
  app.use('/api', requiereHogar, require('./routes/plata'));
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'No existe')));

  // index.html con ?v=hash en los assets (Cloudflare guarda js/css varias horas).
  const version = hashAssets();
  const index = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replaceAll('__V__', version);
  const enviarIndex = (_req, res) => res.set('Cache-Control', 'no-cache').type('html').send(index);
  app.get(['/', '/index.html'], enviarIndex);
  app.get('/sw.js', (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(PUBLIC, 'sw.js')));
  // Assets versionados: /a/<hash>/js/app.js. Los imports relativos de los módulos heredan la versión.
  app.use('/a/:v', express.static(PUBLIC, { index: false, maxAge: '365d', immutable: true }));
  app.use(express.static(PUBLIC, { index: false, maxAge: '1d' }));
  app.get('*', enviarIndex);

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') err = new HttpError(400, 'JSON inválido');
    const status = err.status || 500;
    if (status >= 500) console.error(`${req.method} ${req.originalUrl}`, err);
    res.status(status).json({ error: status >= 500 ? 'Error interno' : err.message });
  });
  return app;
}

function hashAssets() {
  const h = crypto.createHash('sha1');
  const recorrer = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) recorrer(p);
      else if (/\.(js|css)$/.test(f.name)) h.update(fs.readFileSync(p));
    }
  };
  recorrer(PUBLIC);
  return h.digest('hex').slice(0, 10);
}

if (require.main === module) {
  const archivo = process.env.DB_PATH || path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'gastos.db');
  db.abrir(archivo);
  require('./mantenimiento').iniciar(path.dirname(archivo));
  const port = Number(process.env.PORT) || 3000;
  crearApp().listen(port, () => console.log(`Gastos escuchando en :${port} (base: ${archivo})`));
}

module.exports = { crearApp };
