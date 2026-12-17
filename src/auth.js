const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { get, all, run, tx } = require('./db');
const { HttpError } = require('./util');

const scrypt = promisify(crypto.scrypt);
const DURACION_SESION_DIAS = 60;
const DURACION_INVITACION_DIAS = 7;
const COOKIE = 'sid';

// ── Contraseñas (scrypt) ─────────────────────────────────────
async function hashPassword(pass) {
  const sal = crypto.randomBytes(16);
  const h = await scrypt(pass, sal, 64);
  return `scrypt$${sal.toString('base64')}$${h.toString('base64')}`;
}

async function verificarPassword(pass, guardado) {
  const [alg, sal, h] = String(guardado).split('$');
  if (alg !== 'scrypt' || !sal || !h) return false;
  const esperado = Buffer.from(h, 'base64');
  const calc = await scrypt(pass, Buffer.from(sal, 'base64'), esperado.length);
  return crypto.timingSafeEqual(calc, esperado);
}

// Hash de referencia para no revelar por tiempo de respuesta si un email existe.
let hashFalso = null;
async function verificarSinUsuario(pass) {
  hashFalso ??= await hashPassword('x');
  await verificarPassword(pass, hashFalso);
  return false;
}

function validarPassword(p) {
  if (typeof p !== 'string' || p.length < 8) throw new HttpError(400, 'La contraseña tiene que tener al menos 8 caracteres');
  if (p.length > 200) throw new HttpError(400, 'La contraseña es demasiado larga');
  return p;
}

// ── Tokens ───────────────────────────────────────────────────
const nuevoToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const enDias = (d) => new Date(Date.now() + d * 86400000).toISOString();

// ── Sesiones ─────────────────────────────────────────────────
function crearSesion(res, usuarioId, hogarId) {
  const token = nuevoToken();
  run('INSERT INTO sesiones (token_hash, usuario_id, hogar_id, expira) VALUES (?, ?, ?, ?)',
    hashToken(token), usuarioId, hogarId ?? null, enDias(DURACION_SESION_DIAS));
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: DURACION_SESION_DIAS * 86400000,
    path: '/',
  });
}

function cerrarSesion(req, res) {
  const t = leerCookie(req);
  if (t) run('DELETE FROM sesiones WHERE token_hash = ?', hashToken(t));
  res.clearCookie(COOKIE, { path: '/' });
}

function leerCookie(req) {
  const h = req.headers.cookie || '';
  for (const parte of h.split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

// Middleware: carga req.usuario y req.hogarId si hay sesión válida.
function sesion(req, _res, next) {
  const t = leerCookie(req);
  if (!t) return next();
  const s = get(`
    SELECT s.token_hash, s.hogar_id, s.expira, u.id, u.email, u.nombre, u.es_admin
    FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.token_hash = ?`, hashToken(t));
  if (!s || s.expira < new Date().toISOString()) return next();
  req.usuario = { id: s.id, email: s.email, nombre: s.nombre, es_admin: !!s.es_admin };
  req.tokenHash = s.token_hash;
  // El hogar de la sesión tiene que seguir siendo del usuario; si no, se toma el primero que tenga.
  let hogar = s.hogar_id && get('SELECT hogar_id FROM miembros WHERE hogar_id = ? AND usuario_id = ?', s.hogar_id, s.id);
  if (!hogar) {
    hogar = get('SELECT hogar_id FROM miembros WHERE usuario_id = ? ORDER BY hogar_id LIMIT 1', s.id);
    run('UPDATE sesiones SET hogar_id = ? WHERE token_hash = ?', hogar?.hogar_id ?? null, s.token_hash);
  }
  req.hogarId = hogar?.hogar_id ?? null;
  next();
}

function requiereLogin(req, _res, next) {
  if (!req.usuario) return next(new HttpError(401, 'Tenés que iniciar sesión'));
  next();
}

function requiereHogar(req, _res, next) {
  if (!req.usuario) return next(new HttpError(401, 'Tenés que iniciar sesión'));
  if (!req.hogarId) return next(new HttpError(403, 'No pertenecés a ningún hogar'));
  next();
}

function rolEnHogar(usuarioId, hogarId) {
  return get('SELECT rol FROM miembros WHERE usuario_id = ? AND hogar_id = ?', usuarioId, hogarId)?.rol ?? null;
}

// ── Límite de intentos de login (en memoria) ─────────────────
const intentos = new Map();
const VENTANA_MS = 15 * 60 * 1000;
const MAX_INTENTOS = 8;

function chequearIntentos(clave) {
  const ahora = Date.now();
  const r = intentos.get(clave);
  if (r && ahora - r.desde < VENTANA_MS && r.n >= MAX_INTENTOS) {
    throw new HttpError(429, 'Demasiados intentos. Probá de nuevo en unos minutos.');
  }
}
function registrarFallo(clave) {
  const ahora = Date.now();
  const r = intentos.get(clave);
  if (!r || ahora - r.desde >= VENTANA_MS) intentos.set(clave, { desde: ahora, n: 1 });
  else r.n++;
  if (intentos.size > 5000) for (const [k, v] of intentos) if (ahora - v.desde >= VENTANA_MS) intentos.delete(k);
}
const limpiarIntentos = (clave) => intentos.delete(clave);

// ── Invitaciones ─────────────────────────────────────────────
function crearInvitacion({ hogarId = null, creadaPor = null }) {
  const token = nuevoToken();
  run('INSERT INTO invitaciones (token_hash, hogar_id, creada_por, expira) VALUES (?, ?, ?, ?)',
    hashToken(token), hogarId, creadaPor, enDias(DURACION_INVITACION_DIAS));
  return token;
}

function buscarInvitacion(token) {
  const inv = get(`
    SELECT i.*, h.nombre AS hogar_nombre, u.nombre AS creada_por_nombre
    FROM invitaciones i
    LEFT JOIN hogares h ON h.id = i.hogar_id
    LEFT JOIN usuarios u ON u.id = i.creada_por
    WHERE i.token_hash = ?`, hashToken(token));
  if (!inv || inv.usada_por || inv.expira < new Date().toISOString()) {
    throw new HttpError(404, 'La invitación no existe, ya se usó o venció');
  }
  return inv;
}

function marcarInvitacionUsada(inv, usuarioId) {
  const r = run(`UPDATE invitaciones SET usada_por = ?, usada_en = datetime('now') WHERE id = ? AND usada_por IS NULL`, usuarioId, inv.id);
  if (r.changes !== 1) throw new HttpError(409, 'La invitación ya se usó');
}

// ── Hogares ──────────────────────────────────────────────────
const CATEGORIAS_INICIALES = [
  ['Vivienda', '#7a6a53', ['Alquiler', 'Expensas', 'Mantenimiento']],
  ['Servicios', '#b08a3e', ['Luz', 'Gas', 'Agua', 'Internet y celulares']],
  ['Educación', '#4f6d7a', ['Colegio', 'Universidad']],
  ['Comida', '#9a5b45', ['Supermercado', 'Verdulería', 'Delivery']],
  ['Transporte', '#5b6b4f', ['Nafta', 'Seguros', 'Mantenimiento auto']],
  ['Salud', '#8a5a7a', ['Prepaga', 'Farmacia']],
  ['Créditos', '#6b5b8a', []],
  ['Ropa', '#5a7a74', []],
  ['Salidas', '#a06a3a', []],
  ['Otros', '#8a8172', []],
];

function crearHogar(nombre, usuarioId) {
  return tx(() => {
    const hogarId = Number(run('INSERT INTO hogares (nombre) VALUES (?)', nombre).lastInsertRowid);
    run(`INSERT INTO miembros (hogar_id, usuario_id, rol) VALUES (?, ?, 'admin')`, hogarId, usuarioId);
    for (const [cat, color, subs] of CATEGORIAS_INICIALES) {
      const pid = Number(run('INSERT INTO categorias (hogar_id, nombre, color) VALUES (?, ?, ?)', hogarId, cat, color).lastInsertRowid);
      for (const s of subs) run('INSERT INTO categorias (hogar_id, parent_id, nombre, color) VALUES (?, ?, ?, ?)', hogarId, pid, s, color);
    }
    return hogarId;
  });
}

function hogaresDe(usuarioId) {
  return all(`
    SELECT h.id, h.nombre, m.rol FROM miembros m JOIN hogares h ON h.id = m.hogar_id
    WHERE m.usuario_id = ? ORDER BY h.nombre`, usuarioId);
}

module.exports = {
  hashPassword, verificarPassword, verificarSinUsuario, validarPassword,
  crearSesion, cerrarSesion, sesion, requiereLogin, requiereHogar, rolEnHogar,
  chequearIntentos, registrarFallo, limpiarIntentos,
  crearInvitacion, buscarInvitacion, marcarInvitacionUsada,
  crearHogar, hogaresDe, hashToken,
};
