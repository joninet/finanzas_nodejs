const express = require('express');
const { get, all, run } = require('../db');
const { texto, entero, HttpError } = require('../util');
const A = require('../auth');

const r = express.Router();

r.post('/cambiar', A.requiereLogin, (req, res) => {
  const id = entero(req.body.hogar_id, 'el hogar');
  if (!A.rolEnHogar(req.usuario.id, id)) throw new HttpError(403, 'No pertenecés a ese hogar');
  run('UPDATE sesiones SET hogar_id = ? WHERE token_hash = ?', id, req.tokenHash);
  res.json({ ok: true });
});

r.put('/', A.requiereHogar, (req, res) => {
  if (A.rolEnHogar(req.usuario.id, req.hogarId) !== 'admin') throw new HttpError(403, 'Solo un administrador del hogar puede cambiarle el nombre');
  run('UPDATE hogares SET nombre = ? WHERE id = ?', texto(req.body.nombre, 'el nombre', { max: 60 }), req.hogarId);
  res.json({ ok: true });
});

// Link para sumar a alguien a este hogar, o (solo admin del sitio) para que alguien cree su propio hogar.
r.post('/invitaciones', A.requiereLogin, (req, res) => {
  const tipo = req.body.tipo === 'nuevo_hogar' ? 'nuevo_hogar' : 'unirse';
  if (tipo === 'nuevo_hogar') {
    if (!req.usuario.es_admin) throw new HttpError(403, 'Solo el administrador puede invitar a crear un hogar nuevo');
    return res.json({ token: A.crearInvitacion({ creadaPor: req.usuario.id }) });
  }
  if (!req.hogarId) throw new HttpError(403, 'No pertenecés a ningún hogar');
  if (A.rolEnHogar(req.usuario.id, req.hogarId) !== 'admin') throw new HttpError(403, 'Solo un administrador del hogar puede invitar');
  res.json({ token: A.crearInvitacion({ hogarId: req.hogarId, creadaPor: req.usuario.id }) });
});

r.get('/invitaciones', A.requiereHogar, (req, res) => {
  res.json(all(`
    SELECT i.id, i.creado, i.expira, i.usada_en, u.nombre AS usada_por
    FROM invitaciones i LEFT JOIN usuarios u ON u.id = i.usada_por
    WHERE i.hogar_id = ? ORDER BY i.creado DESC LIMIT 20`, req.hogarId));
});

r.delete('/miembros/:id', A.requiereHogar, (req, res) => {
  const id = entero(req.params.id, 'la persona');
  const esAdmin = A.rolEnHogar(req.usuario.id, req.hogarId) === 'admin';
  if (!esAdmin && id !== req.usuario.id) throw new HttpError(403, 'Solo un administrador puede sacar a alguien del hogar');
  const admins = get(`SELECT COUNT(*) AS n FROM miembros WHERE hogar_id = ? AND rol = 'admin' AND usuario_id <> ?`, req.hogarId, id).n;
  if (admins === 0) throw new HttpError(400, 'El hogar tiene que quedar con al menos un administrador');
  run('DELETE FROM miembros WHERE hogar_id = ? AND usuario_id = ?', req.hogarId, id);
  res.json({ ok: true });
});

module.exports = r;
