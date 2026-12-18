// Movimientos de cuentas, compras con tarjeta, transferencias, pagos del mes y el resumen.
const express = require('express');
const { get, all, run, tx } = require('../db');
const U = require('../util');
const { resumenMes, asegurarMes } = require('../mes');

const r = express.Router();

function categoriaOpcional(req) {
  const id = U.entero(req.body.categoria_id, 'la categoría', { opcional: true });
  if (id) U.delHogar('categorias', id, req.hogarId, 'la categoría');
  return id;
}

function cuentaActiva(id, hogarId) {
  const c = U.delHogar('cuentas', U.entero(id, 'la cuenta'), hogarId, 'la cuenta');
  if (c.archivada) throw U.malo('La cuenta está archivada');
  return c;
}

// ── Resumen del mes ──────────────────────────────────────────
r.get('/mes/:periodo', (req, res) => {
  res.json(resumenMes(req.hogarId, U.periodo(req.params.periodo)));
});

// Tablero de escritorio: últimos 12 meses hasta el periodo pedido.
r.get('/analisis/:periodo', (req, res) => {
  const meses = U.entero(req.query.meses ?? 12, 'los meses', { min: 3, max: 24 });
  res.json(require('../analisis').analisis(req.hogarId, U.periodo(req.params.periodo), meses));
});

// Todo lo que pasó en el mes: movimientos de cuentas y compras con tarjeta, juntos y por fecha.
r.get('/actividad', (req, res) => {
  const periodo = U.periodo(req.query.periodo || U.periodoDe(U.hoy()));
  const [desde, hasta] = U.rangoPeriodo(periodo);
  const cuentaId = U.entero(req.query.cuenta_id, 'la cuenta', { opcional: true });
  const tarjetaId = U.entero(req.query.tarjeta_id, 'la tarjeta', { opcional: true });
  const personaId = U.entero(req.query.persona_id, 'la persona', { opcional: true });

  const movs = tarjetaId ? [] : all(`
    SELECT 'mov' AS clase, m.id, m.fecha, m.monto, m.tipo, m.descripcion, m.categoria_id, m.transferencia_id,
           c.nombre AS categoria_nombre, c.color AS categoria_color,
           cu.id AS cuenta_id, cu.nombre AS cuenta_nombre, cu.moneda, ti.id AS persona_id, ti.nombre AS persona_nombre,
           ca.nombre AS cargado_por_nombre, p.id AS pago_id
    FROM movimientos m
    JOIN cuentas cu ON cu.id = m.cuenta_id
    LEFT JOIN usuarios ti ON ti.id = cu.titular_id
    LEFT JOIN usuarios ca ON ca.id = m.cargado_por
    LEFT JOIN categorias c ON c.id = m.categoria_id
    LEFT JOIN pagos p ON p.movimiento_id = m.id
    WHERE m.hogar_id = ? AND m.fecha >= ? AND m.fecha < ?
      ${cuentaId ? 'AND m.cuenta_id = ?' : ''} ${personaId ? 'AND cu.titular_id = ?' : ''}`,
    req.hogarId, desde, hasta, ...(cuentaId ? [cuentaId] : []), ...(personaId ? [personaId] : []));

  const compras = cuentaId ? [] : all(`
    SELECT 'compra' AS clase, k.id, k.fecha, -k.monto AS monto, 'tarjeta' AS tipo, k.descripcion, k.categoria_id,
           k.cuotas, k.primer_periodo, c.nombre AS categoria_nombre, c.color AS categoria_color,
           t.id AS tarjeta_id, t.nombre AS tarjeta_nombre, ti.id AS persona_id, ti.nombre AS persona_nombre,
           ca.nombre AS cargado_por_nombre
    FROM compras k
    JOIN tarjetas t ON t.id = k.tarjeta_id
    LEFT JOIN usuarios ti ON ti.id = t.titular_id
    LEFT JOIN usuarios ca ON ca.id = k.cargado_por
    LEFT JOIN categorias c ON c.id = k.categoria_id
    WHERE k.hogar_id = ? AND k.fecha >= ? AND k.fecha < ?
      ${tarjetaId ? 'AND k.tarjeta_id = ?' : ''} ${personaId ? 'AND t.titular_id = ?' : ''}`,
    req.hogarId, desde, hasta, ...(tarjetaId ? [tarjetaId] : []), ...(personaId ? [personaId] : []));

  const items = [...movs, ...compras].sort((a, b) => (b.fecha.localeCompare(a.fecha)) || (b.id - a.id));
  res.json(items);
});

// ── Movimientos (gastos e ingresos desde una cuenta) ─────────
function datosMovimiento(req) {
  const tipo = U.opcion(req.body.tipo, ['gasto', 'ingreso'], 'el tipo');
  const monto = U.monto(req.body.monto);
  if (monto === 0) throw U.malo('El monto tiene que ser mayor a cero');
  return {
    tipo,
    monto: tipo === 'gasto' ? -monto : monto,
    cuenta: cuentaActiva(req.body.cuenta_id, req.hogarId),
    fecha: U.fecha(req.body.fecha || U.hoy()),
    descripcion: U.texto(req.body.descripcion, 'la descripción', { max: 120 }),
    categoriaId: categoriaOpcional(req),
  };
}

r.post('/movimientos', (req, res) => {
  const d = datosMovimiento(req);
  const id = Number(run(`INSERT INTO movimientos (hogar_id, cuenta_id, fecha, monto, tipo, descripcion, categoria_id, cargado_por)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    req.hogarId, d.cuenta.id, d.fecha, d.monto, d.tipo, d.descripcion, d.categoriaId, req.usuario.id).lastInsertRowid);
  res.json({ id });
});

function movimientoEditable(req) {
  const m = U.delHogar('movimientos', U.entero(req.params.id, 'el movimiento'), req.hogarId, 'el movimiento');
  if (m.tipo === 'pago') throw U.malo('Este movimiento es un pago del mes: editalo desde la lista de pagos');
  if (m.tipo === 'transferencia') throw U.malo('Las transferencias se borran y se vuelven a cargar');
  return m;
}

r.put('/movimientos/:id', (req, res) => {
  const m = movimientoEditable(req);
  if (m.tipo === 'ajuste') throw U.malo('Un ajuste de saldo no se edita; hacé otro ajuste');
  const d = datosMovimiento(req);
  run('UPDATE movimientos SET cuenta_id = ?, fecha = ?, monto = ?, tipo = ?, descripcion = ?, categoria_id = ? WHERE id = ?',
    d.cuenta.id, d.fecha, d.monto, d.tipo, d.descripcion, d.categoriaId, m.id);
  res.json({ ok: true });
});

r.delete('/movimientos/:id', (req, res) => {
  const m = U.delHogar('movimientos', U.entero(req.params.id, 'el movimiento'), req.hogarId, 'el movimiento');
  if (m.tipo === 'pago') throw U.malo('Este movimiento es un pago del mes: desmarcalo desde la lista de pagos');
  tx(() => {
    if (m.transferencia_id) run('DELETE FROM movimientos WHERE transferencia_id = ? AND hogar_id = ?', m.transferencia_id, req.hogarId);
    else run('DELETE FROM movimientos WHERE id = ?', m.id);
  });
  res.json({ ok: true });
});

// ── Transferencias entre cuentas del hogar ───────────────────
r.post('/transferencias', (req, res) => {
  const origen = cuentaActiva(req.body.desde_id, req.hogarId);
  const destino = cuentaActiva(req.body.hacia_id, req.hogarId);
  if (origen.id === destino.id) throw U.malo('Elegí dos cuentas distintas');
  if (origen.moneda !== destino.moneda) throw U.malo('Las dos cuentas tienen que ser de la misma moneda');
  const monto = U.monto(req.body.monto);
  if (monto === 0) throw U.malo('El monto tiene que ser mayor a cero');
  const fecha = U.fecha(req.body.fecha || U.hoy());
  const desc = U.texto(req.body.descripcion, 'la descripción', { max: 120, opcional: true }) || `${origen.nombre} → ${destino.nombre}`;
  tx(() => {
    const a = Number(run(`INSERT INTO movimientos (hogar_id, cuenta_id, fecha, monto, tipo, descripcion, cargado_por) VALUES (?, ?, ?, ?, 'transferencia', ?, ?)`,
      req.hogarId, origen.id, fecha, -monto, desc, req.usuario.id).lastInsertRowid);
    run(`INSERT INTO movimientos (hogar_id, cuenta_id, fecha, monto, tipo, descripcion, cargado_por, transferencia_id) VALUES (?, ?, ?, ?, 'transferencia', ?, ?, ?)`,
      req.hogarId, destino.id, fecha, monto, desc, req.usuario.id, a);
    run('UPDATE movimientos SET transferencia_id = ? WHERE id = ?', a, a);
  });
  res.json({ ok: true });
});

// ── Compras con tarjeta ──────────────────────────────────────
function datosCompra(req) {
  const t = U.delHogar('tarjetas', U.entero(req.body.tarjeta_id, 'la tarjeta'), req.hogarId, 'la tarjeta');
  if (t.archivada) throw U.malo('La tarjeta está archivada');
  const monto = U.monto(req.body.monto);
  if (monto === 0) throw U.malo('El monto tiene que ser mayor a cero');
  const fecha = U.fecha(req.body.fecha || U.hoy());
  return {
    tarjeta: t,
    monto,
    fecha,
    descripcion: U.texto(req.body.descripcion, 'la descripción', { max: 120 }),
    categoriaId: categoriaOpcional(req),
    cuotas: U.entero(req.body.cuotas ?? 1, 'las cuotas', { min: 1, max: 72 }),
    primer: req.body.primer_periodo ? U.periodo(req.body.primer_periodo, 'el mes de la primera cuota') : U.primerPeriodoCompra(fecha, t.dia_cierre),
  };
}

r.post('/compras', (req, res) => {
  const d = datosCompra(req);
  const id = Number(run(`INSERT INTO compras (hogar_id, tarjeta_id, fecha, descripcion, categoria_id, cargado_por, monto, cuotas, primer_periodo)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    req.hogarId, d.tarjeta.id, d.fecha, d.descripcion, d.categoriaId, req.usuario.id, d.monto, d.cuotas, d.primer).lastInsertRowid);
  res.json({ id, primer_periodo: d.primer });
});

r.put('/compras/:id', (req, res) => {
  const c = U.delHogar('compras', U.entero(req.params.id, 'la compra'), req.hogarId, 'la compra');
  const d = datosCompra(req);
  run('UPDATE compras SET tarjeta_id = ?, fecha = ?, descripcion = ?, categoria_id = ?, monto = ?, cuotas = ?, primer_periodo = ? WHERE id = ?',
    d.tarjeta.id, d.fecha, d.descripcion, d.categoriaId, d.monto, d.cuotas, d.primer, c.id);
  res.json({ ok: true });
});

r.delete('/compras/:id', (req, res) => {
  const c = U.delHogar('compras', U.entero(req.params.id, 'la compra'), req.hogarId, 'la compra');
  run('DELETE FROM compras WHERE id = ?', c.id);
  res.json({ ok: true });
});

// ── Pagos del mes ────────────────────────────────────────────
// Pago suelto, solo para este mes (ej. una reparación, la matrícula).
r.post('/pagos', (req, res) => {
  const periodo = U.periodo(req.body.periodo);
  const respId = U.entero(req.body.responsable_id, 'el responsable', { opcional: true });
  if (respId) U.miembroDelHogar(respId, req.hogarId, 'el responsable');
  const id = Number(run(`INSERT INTO pagos (hogar_id, periodo, nombre, categoria_id, monto, monto_manual, responsable_id) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    req.hogarId, periodo, U.texto(req.body.nombre, 'el nombre', { max: 80 }), categoriaOpcional(req), U.monto(req.body.monto), respId).lastInsertRowid);
  res.json({ id });
});

r.put('/pagos/:id', (req, res) => {
  const p = U.delHogar('pagos', U.entero(req.params.id, 'el pago'), req.hogarId, 'el pago');
  const sets = [];
  const vals = [];
  let montoMov = null;
  if (req.body.monto !== undefined) {
    const monto = U.monto(req.body.monto);
    sets.push('monto = ?', 'monto_manual = 1');
    vals.push(monto);
    if (p.movimiento_id) montoMov = -monto;
  }
  if (req.body.nombre !== undefined) { sets.push('nombre = ?'); vals.push(U.texto(req.body.nombre, 'el nombre', { max: 80 })); }
  if (req.body.categoria_id !== undefined) { sets.push('categoria_id = ?'); vals.push(categoriaOpcional(req)); }
  if (req.body.responsable_id !== undefined) {
    const respId = U.entero(req.body.responsable_id, 'el responsable', { opcional: true });
    if (respId) U.miembroDelHogar(respId, req.hogarId, 'el responsable');
    sets.push('responsable_id = ?'); vals.push(respId);
  }
  // Volver al monto automático (solo resúmenes de tarjeta y fijos).
  if (req.body.monto_auto) { sets.push('monto_manual = 0'); }
  tx(() => {
    if (sets.length) run(`UPDATE pagos SET ${sets.join(', ')} WHERE id = ?`, ...vals, p.id);
    if (montoMov !== null) run('UPDATE movimientos SET monto = ? WHERE id = ?', montoMov, p.movimiento_id);
  });
  if (req.body.monto_auto) asegurarMes(req.hogarId, p.periodo);
  res.json({ ok: true });
});

// Marcar pagado: sale la plata de la cuenta elegida.
r.post('/pagos/:id/pagar', (req, res) => {
  const p = U.delHogar('pagos', U.entero(req.params.id, 'el pago'), req.hogarId, 'el pago');
  if (p.estado === 'pagado') throw U.malo('Ese pago ya está marcado como pagado');
  const cuenta = cuentaActiva(req.body.cuenta_id, req.hogarId);
  const monto = req.body.monto !== undefined ? U.monto(req.body.monto) : p.monto;
  const fecha = U.fecha(req.body.fecha || U.hoy());
  tx(() => {
    const movId = Number(run(`INSERT INTO movimientos (hogar_id, cuenta_id, fecha, monto, tipo, descripcion, categoria_id, cargado_por)
                              VALUES (?, ?, ?, ?, 'pago', ?, ?, ?)`,
      req.hogarId, cuenta.id, fecha, -monto, p.nombre + (p.cuota_n ? ` (cuota ${p.cuota_n})` : ''), p.categoria_id, req.usuario.id).lastInsertRowid);
    run(`UPDATE pagos SET estado = 'pagado', movimiento_id = ?, monto = ?, monto_manual = CASE WHEN ? <> monto THEN 1 ELSE monto_manual END WHERE id = ?`,
      movId, monto, monto, p.id);
  });
  res.json({ ok: true });
});

// Desmarcar: vuelve a pendiente y la plata vuelve a la cuenta.
r.post('/pagos/:id/desmarcar', (req, res) => {
  const p = U.delHogar('pagos', U.entero(req.params.id, 'el pago'), req.hogarId, 'el pago');
  if (p.estado !== 'pagado') throw U.malo('Ese pago no está marcado como pagado');
  tx(() => {
    run(`UPDATE pagos SET estado = 'pendiente', movimiento_id = NULL WHERE id = ?`, p.id);
    if (p.movimiento_id) run('DELETE FROM movimientos WHERE id = ?', p.movimiento_id);
  });
  if (!p.monto_manual) asegurarMes(req.hogarId, p.periodo);
  res.json({ ok: true });
});

// Quitar un pago de este mes. Si viene de una plantilla queda marcado como omitido para que no se regenere.
r.delete('/pagos/:id', (req, res) => {
  const p = U.delHogar('pagos', U.entero(req.params.id, 'el pago'), req.hogarId, 'el pago');
  if (p.estado === 'pagado') throw U.malo('Primero desmarcalo como pagado');
  if (p.obligacion_id) {
    run('UPDATE pagos SET omitido = 1 WHERE id = ?', p.id);
    return res.json({ ok: true, omitido: true });
  }
  run('DELETE FROM pagos WHERE id = ?', p.id);
  res.json({ ok: true });
});

module.exports = r;
