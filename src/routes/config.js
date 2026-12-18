// Categorías, cuentas, tarjetas y obligaciones (pagos fijos, créditos en cuotas, resúmenes de tarjeta).
const express = require('express');
const { get, all, run, tx } = require('../db');
const U = require('../util');
const { propagarObligacion, totalTarjeta, cuotasDelPeriodo } = require('../mes');

const r = express.Router();
const COLOR = /^#[0-9a-fA-F]{6}$/;

// ── Categorías ───────────────────────────────────────────────
r.get('/categorias', (req, res) => {
  res.json(all(`SELECT id, parent_id, nombre, color, archivada FROM categorias WHERE hogar_id = ?
                ORDER BY nombre COLLATE NOCASE`, req.hogarId));
});

function datosCategoria(req, actualId = null) {
  const nombre = U.texto(req.body.nombre, 'el nombre', { max: 60 });
  const color = COLOR.test(req.body.color || '') ? req.body.color : '#8a8172';
  let parentId = U.entero(req.body.parent_id, 'la categoría padre', { opcional: true });
  if (parentId) {
    const p = U.delHogar('categorias', parentId, req.hogarId, 'la categoría padre');
    if (p.parent_id) throw U.malo('Las subcategorías no pueden tener otras adentro');
    if (parentId === actualId) throw U.malo('Una categoría no puede estar dentro de sí misma');
    if (actualId && get('SELECT 1 FROM categorias WHERE parent_id = ?', actualId)) {
      throw U.malo('Esta categoría tiene subcategorías; no puede pasar a ser una subcategoría');
    }
  }
  return { nombre, color, parentId };
}

r.post('/categorias', (req, res) => {
  const d = datosCategoria(req);
  const id = Number(run('INSERT INTO categorias (hogar_id, parent_id, nombre, color) VALUES (?, ?, ?, ?)',
    req.hogarId, d.parentId, d.nombre, d.color).lastInsertRowid);
  res.json({ id });
});

r.put('/categorias/:id', (req, res) => {
  const c = U.delHogar('categorias', U.entero(req.params.id, 'la categoría'), req.hogarId, 'la categoría');
  const d = datosCategoria(req, c.id);
  run('UPDATE categorias SET nombre = ?, color = ?, parent_id = ?, archivada = ? WHERE id = ?',
    d.nombre, d.color, d.parentId, req.body.archivada ? 1 : 0, c.id);
  res.json({ ok: true });
});

// Borrar deja los gastos sin categoría (ON DELETE SET NULL); las subcategorías se borran con la padre.
r.delete('/categorias/:id', (req, res) => {
  const c = U.delHogar('categorias', U.entero(req.params.id, 'la categoría'), req.hogarId, 'la categoría');
  run('DELETE FROM categorias WHERE id = ?', c.id);
  res.json({ ok: true });
});

// ── Cuentas ──────────────────────────────────────────────────
r.get('/cuentas', (req, res) => {
  res.json(all(`
    SELECT c.*, u.nombre AS titular_nombre,
           c.saldo_inicial + COALESCE((SELECT SUM(monto) FROM movimientos m WHERE m.cuenta_id = c.id), 0) AS saldo
    FROM cuentas c LEFT JOIN usuarios u ON u.id = c.titular_id
    WHERE c.hogar_id = ? ORDER BY c.archivada, u.nombre, c.nombre COLLATE NOCASE`, req.hogarId));
});

function datosCuenta(req) {
  return {
    nombre: U.texto(req.body.nombre, 'el nombre', { max: 60 }),
    tipo: U.opcion(req.body.tipo || 'banco', ['banco', 'billetera', 'efectivo', 'otro'], 'el tipo'),
    moneda: U.opcion(req.body.moneda || 'ARS', ['ARS', 'USD'], 'la moneda'),
    titularId: U.miembroDelHogar(U.entero(req.body.titular_id ?? req.usuario.id, 'el titular'), req.hogarId, 'el titular'),
  };
}

r.post('/cuentas', (req, res) => {
  const d = datosCuenta(req);
  const saldo = U.entero(req.body.saldo_inicial ?? 0, 'el saldo inicial', { min: -1e11, max: 1e11 });
  const id = Number(run('INSERT INTO cuentas (hogar_id, titular_id, nombre, tipo, moneda, saldo_inicial) VALUES (?, ?, ?, ?, ?, ?)',
    req.hogarId, d.titularId, d.nombre, d.tipo, d.moneda, saldo).lastInsertRowid);
  res.json({ id });
});

r.put('/cuentas/:id', (req, res) => {
  const c = U.delHogar('cuentas', U.entero(req.params.id, 'la cuenta'), req.hogarId, 'la cuenta');
  const d = datosCuenta(req);
  run('UPDATE cuentas SET nombre = ?, tipo = ?, moneda = ?, titular_id = ?, archivada = ? WHERE id = ?',
    d.nombre, d.tipo, d.moneda, d.titularId, req.body.archivada ? 1 : 0, c.id);
  res.json({ ok: true });
});

// Con movimientos no se borra: se archiva, para no perder la historia.
r.delete('/cuentas/:id', (req, res) => {
  const c = U.delHogar('cuentas', U.entero(req.params.id, 'la cuenta'), req.hogarId, 'la cuenta');
  if (get('SELECT 1 FROM movimientos WHERE cuenta_id = ? LIMIT 1', c.id)) {
    run('UPDATE cuentas SET archivada = 1 WHERE id = ?', c.id);
    return res.json({ ok: true, archivada: true });
  }
  run('DELETE FROM cuentas WHERE id = ?', c.id);
  res.json({ ok: true });
});

// Ajuste de saldo: registra la diferencia para que el saldo quede en el valor real.
r.post('/cuentas/:id/ajustar', (req, res) => {
  const c = U.delHogar('cuentas', U.entero(req.params.id, 'la cuenta'), req.hogarId, 'la cuenta');
  const real = U.entero(req.body.saldo, 'el saldo', { min: -1e11, max: 1e11 });
  const actual = get(`SELECT ? + COALESCE(SUM(monto), 0) AS s FROM movimientos WHERE cuenta_id = ?`, c.saldo_inicial, c.id).s;
  const dif = real - actual;
  if (dif !== 0) {
    run(`INSERT INTO movimientos (hogar_id, cuenta_id, fecha, monto, tipo, descripcion, cargado_por) VALUES (?, ?, ?, ?, 'ajuste', 'Ajuste de saldo', ?)`,
      req.hogarId, c.id, U.hoy(), dif, req.usuario.id);
  }
  res.json({ ok: true, diferencia: dif });
});

// ── Tarjetas ─────────────────────────────────────────────────
r.get('/tarjetas', (req, res) => {
  const periodo = U.sumarMeses(U.periodoDe(U.hoy()), 1);
  const tarjetas = all(`
    SELECT t.*, u.nombre AS titular_nombre FROM tarjetas t LEFT JOIN usuarios u ON u.id = t.titular_id
    WHERE t.hogar_id = ? ORDER BY t.archivada, u.nombre, t.nombre COLLATE NOCASE`, req.hogarId);
  const actual = U.periodoDe(U.hoy());
  for (const t of tarjetas) {
    t.resumen_actual = totalTarjeta(req.hogarId, actual, t.id);
    t.proximo_resumen = totalTarjeta(req.hogarId, periodo, t.id);
    // Cuotas que quedan por pagar después del resumen de este mes.
    const compras = all('SELECT monto, cuotas, primer_periodo FROM compras WHERE tarjeta_id = ?', t.id);
    let resta = 0;
    for (const c of compras) {
      const desdeN = Math.max(1, U.idxPeriodo(periodo) - U.idxPeriodo(c.primer_periodo) + 1);
      for (let n = desdeN; n <= c.cuotas; n++) resta += U.cuota(c.monto, c.cuotas, n);
    }
    t.cuotas_futuras = resta;
  }
  res.json(tarjetas);
});

r.get('/tarjetas/:id/cuotas', (req, res) => {
  const t = U.delHogar('tarjetas', U.entero(req.params.id, 'la tarjeta'), req.hogarId, 'la tarjeta');
  const periodo = U.periodo(req.query.periodo || U.periodoDe(U.hoy()));
  res.json(cuotasDelPeriodo(req.hogarId, periodo, t.id));
});

const nombreResumen = (n) => (/^tarjeta\b/i.test(n) ? n : `Tarjeta ${n}`);

// Compras de una tarjeta con la cuota que va este mes; las terminadas quedan al final.
r.get('/tarjetas/:id/compras', (req, res) => {
  const t = U.delHogar('tarjetas', U.entero(req.params.id, 'la tarjeta'), req.hogarId, 'la tarjeta');
  const actual = U.idxPeriodo(U.periodoDe(U.hoy()));
  const compras = all(`SELECT c.*, k.nombre AS categoria_nombre, k.color AS categoria_color FROM compras c
                       LEFT JOIN categorias k ON k.id = c.categoria_id WHERE c.tarjeta_id = ? ORDER BY c.fecha DESC, c.id DESC`, t.id);
  for (const c of compras) {
    const ini = U.idxPeriodo(c.primer_periodo);
    c.cuota_actual = actual - ini + 1;
    c.ultimo_periodo = U.sumarMeses(c.primer_periodo, c.cuotas - 1);
    c.cuota_monto = U.cuota(c.monto, c.cuotas, Math.min(Math.max(c.cuota_actual, 1), c.cuotas));
    c.estado = c.cuota_actual > c.cuotas ? 'terminada' : (c.cuota_actual < 1 ? 'por_empezar' : 'en_curso');
  }
  res.json(compras);
});

function datosTarjeta(req) {
  return {
    nombre: U.texto(req.body.nombre, 'el nombre', { max: 60 }),
    diaCierre: U.entero(req.body.dia_cierre, 'el día de cierre', { min: 1, max: 31, opcional: true }),
    duenio: U.texto(req.body.duenio, 'el dueño de la tarjeta', { max: 60, opcional: true }) || null,
    titularId: U.miembroDelHogar(U.entero(req.body.titular_id ?? req.usuario.id, 'el titular'), req.hogarId, 'el titular'),
  };
}

// Cada tarjeta trae su obligación "resumen" que aparece todos los meses en la lista de pagos.
r.post('/tarjetas', (req, res) => {
  const d = datosTarjeta(req);
  const id = tx(() => {
    const id = Number(run('INSERT INTO tarjetas (hogar_id, titular_id, nombre, dia_cierre, duenio) VALUES (?, ?, ?, ?, ?)',
      req.hogarId, d.titularId, d.nombre, d.diaCierre, d.duenio).lastInsertRowid);
    const cat = get(`SELECT id FROM categorias WHERE hogar_id = ? AND nombre = 'Créditos' AND parent_id IS NULL`, req.hogarId);
    run(`INSERT INTO obligaciones (hogar_id, nombre, tipo, categoria_id, responsable_id, tarjeta_id, desde) VALUES (?, ?, 'tarjeta', ?, ?, ?, ?)`,
      req.hogarId, nombreResumen(d.nombre), cat?.id ?? null, d.titularId, id, U.periodoDe(U.hoy()));
    return id;
  });
  res.json({ id });
});

r.put('/tarjetas/:id', (req, res) => {
  const t = U.delHogar('tarjetas', U.entero(req.params.id, 'la tarjeta'), req.hogarId, 'la tarjeta');
  const d = datosTarjeta(req);
  const archivada = req.body.archivada ? 1 : 0;
  tx(() => {
    run('UPDATE tarjetas SET nombre = ?, dia_cierre = ?, titular_id = ?, duenio = ?, archivada = ? WHERE id = ?', d.nombre, d.diaCierre, d.titularId, d.duenio, archivada, t.id);
    const o = get(`SELECT * FROM obligaciones WHERE tarjeta_id = ? AND tipo = 'tarjeta'`, t.id);
    if (o) {
      run('UPDATE obligaciones SET nombre = ?, responsable_id = ?, activa = ? WHERE id = ?', nombreResumen(d.nombre), d.titularId, archivada ? 0 : 1, o.id);
      propagarObligacion(get('SELECT * FROM obligaciones WHERE id = ?', o.id), U.periodoDe(U.hoy()));
    }
  });
  res.json({ ok: true });
});

r.delete('/tarjetas/:id', (req, res) => {
  const t = U.delHogar('tarjetas', U.entero(req.params.id, 'la tarjeta'), req.hogarId, 'la tarjeta');
  const usada = get('SELECT 1 FROM compras WHERE tarjeta_id = ? LIMIT 1', t.id)
    || get(`SELECT 1 FROM pagos p JOIN obligaciones o ON o.id = p.obligacion_id WHERE o.tarjeta_id = ? AND p.estado = 'pagado' LIMIT 1`, t.id);
  tx(() => {
    if (usada) {
      run('UPDATE tarjetas SET archivada = 1 WHERE id = ?', t.id);
      const o = get(`SELECT * FROM obligaciones WHERE tarjeta_id = ?`, t.id);
      if (o) {
        run('UPDATE obligaciones SET activa = 0 WHERE id = ?', o.id);
        propagarObligacion({ ...o, activa: 0 }, U.periodoDe(U.hoy()));
      }
    } else {
      run(`DELETE FROM pagos WHERE obligacion_id IN (SELECT id FROM obligaciones WHERE tarjeta_id = ?)`, t.id);
      run('DELETE FROM tarjetas WHERE id = ?', t.id);
    }
  });
  res.json({ ok: true, archivada: !!usada });
});

// ── Obligaciones (pagos de todos los meses) ──────────────────
r.get('/obligaciones', (req, res) => {
  res.json(all(`
    SELECT o.*, c.nombre AS categoria_nombre, c.color AS categoria_color, u.nombre AS responsable_nombre
    FROM obligaciones o
    LEFT JOIN categorias c ON c.id = o.categoria_id
    LEFT JOIN usuarios u ON u.id = o.responsable_id
    WHERE o.hogar_id = ? ORDER BY o.activa DESC, o.tipo = 'tarjeta', o.nombre COLLATE NOCASE`, req.hogarId));
});

function datosObligacion(req, tipo) {
  const catId = U.entero(req.body.categoria_id, 'la categoría', { opcional: true });
  if (catId) U.delHogar('categorias', catId, req.hogarId, 'la categoría');
  const respId = U.entero(req.body.responsable_id, 'el responsable', { opcional: true });
  if (respId) U.miembroDelHogar(respId, req.hogarId, 'el responsable');
  return {
    nombre: U.texto(req.body.nombre, 'el nombre', { max: 80 }),
    categoria_id: catId,
    responsable_id: respId,
    monto: tipo === 'tarjeta' ? 0 : U.monto(req.body.monto ?? 0),
    desde: U.periodo(req.body.desde || U.periodoDe(U.hoy()), 'el mes de inicio'),
    hasta: tipo === 'fijo' && req.body.hasta ? U.periodo(req.body.hasta, 'el último mes') : null,
    cuotas: tipo === 'cuotas' ? U.entero(req.body.cuotas, 'la cantidad de cuotas', { min: 1, max: 600 }) : null,
  };
}

function validarRango(d) {
  if (d.hasta && d.hasta < d.desde) throw U.malo('El último mes no puede ser anterior al primero');
}

r.post('/obligaciones', (req, res) => {
  const tipo = U.opcion(req.body.tipo || 'fijo', ['fijo', 'cuotas'], 'el tipo');
  const d = datosObligacion(req, tipo);
  validarRango(d);
  const id = Number(run(`INSERT INTO obligaciones (hogar_id, nombre, tipo, categoria_id, monto, responsable_id, desde, hasta, cuotas)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    req.hogarId, d.nombre, tipo, d.categoria_id, d.monto, d.responsable_id, d.desde, d.hasta, d.cuotas).lastInsertRowid);
  res.json({ id });
});

r.put('/obligaciones/:id', (req, res) => {
  const o = U.delHogar('obligaciones', U.entero(req.params.id, 'el pago fijo'), req.hogarId, 'el pago fijo');
  const d = datosObligacion(req, o.tipo);
  if (o.tipo === 'tarjeta') {
    // El nombre y el titular de un resumen salen de la tarjeta; acá solo se cambian categoría y responsable.
    d.nombre = o.nombre;
    d.desde = o.desde;
  }
  validarRango(d);
  const activa = req.body.activa === undefined ? o.activa : (req.body.activa ? 1 : 0);
  tx(() => {
    run('UPDATE obligaciones SET nombre = ?, categoria_id = ?, monto = ?, responsable_id = ?, desde = ?, hasta = ?, cuotas = ?, activa = ? WHERE id = ?',
      d.nombre, d.categoria_id, d.monto, d.responsable_id, d.desde, d.hasta, d.cuotas, activa, o.id);
    propagarObligacion(get('SELECT * FROM obligaciones WHERE id = ?', o.id), U.periodoDe(U.hoy()));
  });
  res.json({ ok: true });
});

// Se borra la plantilla; los pagos ya hechos quedan en su mes, los pendientes futuros se van.
r.delete('/obligaciones/:id', (req, res) => {
  const o = U.delHogar('obligaciones', U.entero(req.params.id, 'el pago fijo'), req.hogarId, 'el pago fijo');
  if (o.tipo === 'tarjeta') throw U.malo('El resumen de una tarjeta se quita archivando la tarjeta');
  tx(() => {
    propagarObligacion({ ...o, activa: 0 }, U.periodoDe(U.hoy()));
    run('DELETE FROM obligaciones WHERE id = ?', o.id);
  });
  res.json({ ok: true });
});

module.exports = r;
