const express = require('express');
const { get, run, tx } = require('../db');
const { texto, ruta, HttpError } = require('../util');
const A = require('../auth');

const r = express.Router();

function datosUsuario(req) {
  const hogares = A.hogaresDe(req.usuario.id);
  const actual = hogares.find((h) => h.id === req.hogarId) || null;
  const miembros = actual
    ? require('../db').all(`
        SELECT u.id, u.nombre, m.rol FROM miembros m JOIN usuarios u ON u.id = m.usuario_id
        WHERE m.hogar_id = ? ORDER BY u.nombre`, actual.id)
    : [];
  return { usuario: req.usuario, hogares, hogar: actual, miembros };
}

r.get('/yo', A.requiereLogin, (req, res) => res.json(datosUsuario(req)));

r.post('/login', ruta(async (req, res) => {
  const email = texto(req.body.email, 'el email', { max: 200 }).toLowerCase();
  const pass = String(req.body.password || '');
  const ip = req.ip;
  A.chequearIntentos(`ip:${ip}`);
  A.chequearIntentos(`email:${email}`);
  const u = get('SELECT * FROM usuarios WHERE email = ?', email);
  const ok = u ? await A.verificarPassword(pass, u.pass_hash) : await A.verificarSinUsuario(pass);
  if (!ok) {
    A.registrarFallo(`ip:${ip}`);
    A.registrarFallo(`email:${email}`);
    throw new HttpError(401, 'Email o contraseña incorrectos');
  }
  A.limpiarIntentos(`email:${email}`);
  const primero = A.hogaresDe(u.id)[0];
  A.crearSesion(res, u.id, primero?.id);
  res.json({ ok: true });
}));

r.post('/logout', (req, res) => {
  A.cerrarSesion(req, res);
  res.json({ ok: true });
});

r.put('/password', A.requiereLogin, ruta(async (req, res) => {
  const u = get('SELECT pass_hash FROM usuarios WHERE id = ?', req.usuario.id);
  if (!(await A.verificarPassword(String(req.body.actual || ''), u.pass_hash))) {
    throw new HttpError(400, 'La contraseña actual no es correcta');
  }
  const nueva = A.validarPassword(req.body.nueva);
  run('UPDATE usuarios SET pass_hash = ? WHERE id = ?', await A.hashPassword(nueva), req.usuario.id);
  // Cierra las demás sesiones abiertas.
  run('DELETE FROM sesiones WHERE usuario_id = ? AND token_hash <> ?', req.usuario.id, req.tokenHash);
  res.json({ ok: true });
}));

r.put('/perfil', A.requiereLogin, (req, res) => {
  const nombre = texto(req.body.nombre, 'el nombre', { max: 60 });
  run('UPDATE usuarios SET nombre = ? WHERE id = ?', nombre, req.usuario.id);
  res.json({ ok: true });
});

// ── Invitaciones ─────────────────────────────────────────────
r.get('/invitacion/:token', (req, res) => {
  const inv = A.buscarInvitacion(req.params.token);
  res.json({
    tipo: inv.hogar_id ? 'unirse' : 'nuevo_hogar',
    hogar: inv.hogar_nombre,
    invita: inv.creada_por_nombre,
  });
});

// Registro de un usuario nuevo con una invitación.
r.post('/registro', ruta(async (req, res) => {
  const inv = A.buscarInvitacion(req.body.token);
  const nombre = texto(req.body.nombre, 'tu nombre', { max: 60 });
  const email = texto(req.body.email, 'el email', { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'El email no es válido');
  const pass = A.validarPassword(req.body.password);
  const hogarNombre = inv.hogar_id ? null : texto(req.body.hogar, 'el nombre del hogar', { max: 60 });
  if (get('SELECT 1 FROM usuarios WHERE email = ?', email)) {
    throw new HttpError(409, 'Ya existe una cuenta con ese email. Iniciá sesión y abrí el link de nuevo.');
  }
  const hash = await A.hashPassword(pass);
  const { usuarioId, hogarId } = tx(() => {
    const esPrimero = !get('SELECT 1 FROM usuarios LIMIT 1');
    const usuarioId = Number(run('INSERT INTO usuarios (email, nombre, pass_hash, es_admin) VALUES (?, ?, ?, ?)',
      email, nombre, hash, esPrimero ? 1 : 0).lastInsertRowid);
    A.marcarInvitacionUsada(inv, usuarioId);
    let hogarId = inv.hogar_id;
    if (hogarId) run(`INSERT INTO miembros (hogar_id, usuario_id, rol) VALUES (?, ?, 'miembro')`, hogarId, usuarioId);
    else hogarId = A.crearHogar(hogarNombre, usuarioId);
    return { usuarioId, hogarId };
  });
  A.crearSesion(res, usuarioId, hogarId);
  res.json({ ok: true });
}));

// Un usuario que ya tiene cuenta acepta una invitación (se une a otro hogar o crea uno nuevo).
r.post('/invitacion/:token/aceptar', A.requiereLogin, (req, res) => {
  const inv = A.buscarInvitacion(req.params.token);
  const hogarId = tx(() => {
    A.marcarInvitacionUsada(inv, req.usuario.id);
    if (!inv.hogar_id) return A.crearHogar(texto(req.body.hogar, 'el nombre del hogar', { max: 60 }), req.usuario.id);
    run(`INSERT OR IGNORE INTO miembros (hogar_id, usuario_id, rol) VALUES (?, ?, 'miembro')`, inv.hogar_id, req.usuario.id);
    return inv.hogar_id;
  });
  run('UPDATE sesiones SET hogar_id = ? WHERE token_hash = ?', hogarId, req.tokenHash);
  res.json({ ok: true });
});

module.exports = r;
