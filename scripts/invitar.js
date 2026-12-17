// Genera un link de invitación para crear un hogar nuevo.
// La primera persona que se registre con un link queda como administradora del sitio.
//   node scripts/invitar.js https://gastos.ejemplo.com
// En el server: docker compose exec app node scripts/invitar.js https://...
const path = require('node:path');
const db = require('../src/db');
const { crearInvitacion } = require('../src/auth');

const base = (process.argv[2] || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const archivo = process.env.DB_PATH || path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'gastos.db');
db.abrir(archivo);
const token = crearInvitacion({});
console.log(`Link para crear un hogar (vence en 7 días):\n${base}/#/invitacion/${token}`);
