// Lógica del mes: generar los pagos desde las obligaciones, calcular cuotas de tarjetas y armar el resumen.
const { all, get, run, tx } = require('./db');
const { idxPeriodo, rangoPeriodo, cuota } = require('./util');

// Cuotas de compras con tarjeta que caen en un periodo, por tarjeta.
function cuotasDelPeriodo(hogarId, periodo, tarjetaId = null) {
  const p = idxPeriodo(periodo);
  const compras = all(`
    SELECT c.*, t.nombre AS tarjeta_nombre FROM compras c JOIN tarjetas t ON t.id = c.tarjeta_id
    WHERE c.hogar_id = ? ${tarjetaId ? 'AND c.tarjeta_id = ?' : ''}`, ...(tarjetaId ? [hogarId, tarjetaId] : [hogarId]));
  const out = [];
  for (const c of compras) {
    const n = p - idxPeriodo(c.primer_periodo) + 1;
    if (n >= 1 && n <= c.cuotas) out.push({ ...c, cuota_n: n, cuota_monto: cuota(c.monto, c.cuotas, n) });
  }
  return out;
}

function totalTarjeta(hogarId, periodo, tarjetaId) {
  return cuotasDelPeriodo(hogarId, periodo, tarjetaId).reduce((s, c) => s + c.cuota_monto, 0);
}

// Crea los pagos pendientes del mes que falten y actualiza el monto sugerido de las tarjetas.
function asegurarMes(hogarId, periodo) {
  tx(() => {
    const obligaciones = all(`SELECT * FROM obligaciones WHERE hogar_id = ? AND activa = 1 AND desde <= ?
                              AND (hasta IS NULL OR hasta >= ?)`, hogarId, periodo, periodo);
    for (const o of obligaciones) {
      let cuotaN = null;
      if (o.tipo === 'cuotas') {
        cuotaN = idxPeriodo(periodo) - idxPeriodo(o.desde) + 1;
        if (cuotaN > o.cuotas) continue;
      }
      run(`INSERT OR IGNORE INTO pagos (hogar_id, periodo, obligacion_id, nombre, categoria_id, monto, responsable_id, cuota_n)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        hogarId, periodo, o.id, o.nombre, o.categoria_id, o.tipo === 'tarjeta' ? 0 : o.monto, o.responsable_id, cuotaN);
    }
    // El resumen de cada tarjeta se recalcula mientras esté pendiente y nadie lo haya editado a mano.
    const pagosTarjeta = all(`
      SELECT p.id, p.monto, o.tarjeta_id FROM pagos p JOIN obligaciones o ON o.id = p.obligacion_id
      WHERE p.hogar_id = ? AND p.periodo = ? AND o.tipo = 'tarjeta' AND p.estado = 'pendiente' AND p.monto_manual = 0 AND p.omitido = 0`, hogarId, periodo);
    for (const p of pagosTarjeta) {
      const total = totalTarjeta(hogarId, periodo, p.tarjeta_id);
      if (total !== p.monto) run('UPDATE pagos SET monto = ? WHERE id = ?', total, p.id);
    }
  });
}

// Cuando se edita o se da de baja una obligación, los pagos pendientes de este mes en adelante se ajustan.
function propagarObligacion(o, desdePeriodo) {
  if (!o.activa) {
    run(`DELETE FROM pagos WHERE obligacion_id = ? AND estado = 'pendiente' AND periodo >= ?`, o.id, desdePeriodo);
    return;
  }
  run(`UPDATE pagos SET nombre = ?, categoria_id = ?, responsable_id = ? WHERE obligacion_id = ? AND estado = 'pendiente' AND periodo >= ?`,
    o.nombre, o.categoria_id, o.responsable_id, o.id, desdePeriodo);
  if (o.tipo !== 'tarjeta') {
    run(`UPDATE pagos SET monto = ? WHERE obligacion_id = ? AND estado = 'pendiente' AND monto_manual = 0 AND periodo >= ?`,
      o.monto, o.id, desdePeriodo);
  }
  // Pagos generados antes de "desde", después de "hasta" o de la última cuota ya no corresponden.
  run(`DELETE FROM pagos WHERE obligacion_id = ? AND estado = 'pendiente' AND periodo < ? AND periodo >= ?`, o.id, o.desde, desdePeriodo);
  if (o.hasta) run(`DELETE FROM pagos WHERE obligacion_id = ? AND estado = 'pendiente' AND periodo > ?`, o.id, o.hasta);
  if (o.tipo === 'cuotas') {
    const pendientes = all(`SELECT id, periodo FROM pagos WHERE obligacion_id = ? AND estado = 'pendiente' AND periodo >= ?`, o.id, desdePeriodo);
    for (const p of pendientes) {
      const n = idxPeriodo(p.periodo) - idxPeriodo(o.desde) + 1;
      if (n > o.cuotas || n < 1) run('DELETE FROM pagos WHERE id = ?', p.id);
      else run('UPDATE pagos SET cuota_n = ? WHERE id = ?', n, p.id);
    }
  }
}

function pagosDelMes(hogarId, periodo) {
  return all(`
    SELECT p.*, o.tipo AS obligacion_tipo, o.cuotas AS cuotas_total, o.tarjeta_id,
           c.nombre AS categoria_nombre, c.color AS categoria_color, cp.nombre AS categoria_padre,
           r.nombre AS responsable_nombre,
           m.fecha AS pagado_fecha, m.cuenta_id AS pagado_cuenta_id, cu.nombre AS pagado_cuenta,
           pu.id AS pagado_por_id, pu.nombre AS pagado_por
    FROM pagos p
    LEFT JOIN obligaciones o ON o.id = p.obligacion_id
    LEFT JOIN categorias c ON c.id = p.categoria_id
    LEFT JOIN categorias cp ON cp.id = c.parent_id
    LEFT JOIN usuarios r ON r.id = p.responsable_id
    LEFT JOIN movimientos m ON m.id = p.movimiento_id
    LEFT JOIN cuentas cu ON cu.id = m.cuenta_id
    LEFT JOIN usuarios pu ON pu.id = cu.titular_id
    WHERE p.hogar_id = ? AND p.periodo = ? AND p.omitido = 0
    ORDER BY p.estado = 'pagado', o.tipo = 'tarjeta', p.nombre COLLATE NOCASE`, hogarId, periodo);
}

function resumenMes(hogarId, periodo) {
  asegurarMes(hogarId, periodo);
  const [desde, hasta] = rangoPeriodo(periodo);
  const pagos = pagosDelMes(hogarId, periodo);
  // Detalle de cada resumen de tarjeta: qué cuota va de cada compra.
  const cuotas = cuotasDelPeriodo(hogarId, periodo);
  for (const p of pagos) {
    if (p.obligacion_tipo !== 'tarjeta') continue;
    p.detalle = cuotas.filter((c) => c.tarjeta_id === p.tarjeta_id)
      .map((c) => ({ id: c.id, descripcion: c.descripcion, cuota_n: c.cuota_n, cuotas: c.cuotas, monto: c.cuota_monto }));
  }

  const movs = all(`
    SELECT m.tipo, m.monto, m.categoria_id, cu.titular_id
    FROM movimientos m JOIN cuentas cu ON cu.id = m.cuenta_id
    WHERE m.hogar_id = ? AND m.fecha >= ? AND m.fecha < ? AND cu.moneda = 'ARS'`, hogarId, desde, hasta);
  const compras = all(`
    SELECT c.monto, c.categoria_id, t.titular_id FROM compras c JOIN tarjetas t ON t.id = c.tarjeta_id
    WHERE c.hogar_id = ? AND c.fecha >= ? AND c.fecha < ?`, hogarId, desde, hasta);

  const ingresos = movs.filter((m) => m.tipo === 'ingreso').reduce((s, m) => s + m.monto, 0);
  const gastosDia = movs.filter((m) => m.tipo === 'gasto').reduce((s, m) => s - m.monto, 0);
  const comprasTarjeta = compras.reduce((s, c) => s + c.monto, 0);
  const aPagar = pagos.reduce((s, p) => s + p.monto, 0);
  const pagado = pagos.filter((p) => p.estado === 'pagado').reduce((s, p) => s + p.monto, 0);

  // Por persona: lo que entró y lo que salió de las cuentas de cada uno (gastos + pagos).
  const miembros = all(`
    SELECT u.id, u.nombre FROM miembros m JOIN usuarios u ON u.id = m.usuario_id
    WHERE m.hogar_id = ? ORDER BY u.nombre`, hogarId);
  const porPersona = miembros.map((u) => {
    const propios = movs.filter((m) => m.titular_id === u.id);
    return {
      id: u.id,
      nombre: u.nombre,
      ingresos: propios.filter((m) => m.tipo === 'ingreso').reduce((s, m) => s + m.monto, 0),
      pago: propios.filter((m) => m.tipo === 'gasto' || m.tipo === 'pago').reduce((s, m) => s - m.monto, 0),
      tarjetas: compras.filter((c) => c.titular_id === u.id).reduce((s, c) => s + c.monto, 0),
    };
  });

  // En qué se fue la plata: gastos del día + compras con tarjeta (por fecha de compra) + pagos del mes que no son resúmenes de tarjeta.
  const porCat = new Map();
  const sumar = (catId, v) => porCat.set(catId ?? null, (porCat.get(catId ?? null) || 0) + v);
  for (const m of movs) if (m.tipo === 'gasto') sumar(m.categoria_id, -m.monto);
  for (const c of compras) sumar(c.categoria_id, c.monto);
  for (const p of pagos) if (p.obligacion_tipo !== 'tarjeta') sumar(p.categoria_id, p.monto);

  const cats = all('SELECT id, parent_id, nombre, color FROM categorias WHERE hogar_id = ?', hogarId);
  const catPorId = new Map(cats.map((c) => [c.id, c]));
  const grupos = new Map();
  for (const [catId, total] of porCat) {
    if (!total) continue;
    const c = catPorId.get(catId);
    const padre = c?.parent_id ? catPorId.get(c.parent_id) : c;
    const clave = padre?.id ?? 0;
    if (!grupos.has(clave)) grupos.set(clave, { id: padre?.id ?? null, nombre: padre?.nombre ?? 'Sin categoría', color: padre?.color ?? '#8a8172', total: 0, sub: [] });
    const g = grupos.get(clave);
    g.total += total;
    if (c?.parent_id) g.sub.push({ id: c.id, nombre: c.nombre, total });
  }
  const porCategoria = [...grupos.values()].sort((a, b) => b.total - a.total);
  for (const g of porCategoria) g.sub.sort((a, b) => b.total - a.total);

  return {
    periodo,
    totales: {
      ingresos,
      a_pagar: aPagar,
      pagado,
      pendiente: aPagar - pagado,
      gastos_dia: gastosDia,
      compras_tarjeta: comprasTarjeta,
      disponible: ingresos - aPagar - gastosDia,
    },
    pagos,
    por_persona: porPersona,
    por_categoria: porCategoria,
  };
}

module.exports = { asegurarMes, propagarObligacion, resumenMes, cuotasDelPeriodo, totalTarjeta };
