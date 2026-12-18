// Datos del tablero de escritorio: evolución de los últimos meses, categorías mes a mes,
// compromisos de los meses que vienen y los gastos más grandes del mes.
const { all, get } = require('./db');
const { idxPeriodo, sumarMeses, rangoPeriodo, cuota } = require('./util');
const { resumenMes, totalTarjeta } = require('./mes');

function primerPeriodoConDatos(hogarId) {
  const r = get(`
    SELECT MIN(p) AS p FROM (
      SELECT MIN(substr(fecha, 1, 7)) AS p FROM movimientos WHERE hogar_id = ? AND tipo IN ('ingreso', 'gasto', 'pago')
      UNION ALL SELECT MIN(substr(fecha, 1, 7)) FROM compras WHERE hogar_id = ?
      UNION ALL SELECT MIN(periodo) FROM pagos WHERE hogar_id = ? AND estado = 'pagado'
    )`, hogarId, hogarId, hogarId);
  return r?.p || null;
}

function analisis(hogarId, hasta, cantidad = 12) {
  const periodos = [];
  for (let i = cantidad - 1; i >= 0; i--) periodos.push(sumarMeses(hasta, -i));
  const desdeDatos = primerPeriodoConDatos(hogarId);

  // Serie mensual y categorías (nivel padre, con subcategorías).
  const serie = [];
  const cats = new Map();
  periodos.forEach((p, i) => {
    // Los meses anteriores a que se empezara a usar la app no generan pagos ni cuentan.
    const conDatos = desdeDatos && p >= desdeDatos;
    const r = conDatos ? resumenMes(hogarId, p) : null;
    const t = r?.totales;
    serie.push({
      periodo: p,
      con_datos: !!conDatos,
      ingresos: t?.ingresos ?? 0,
      pagos: t?.a_pagar ?? 0,
      gastos_dia: t?.gastos_dia ?? 0,
      egresos: t ? t.a_pagar + t.gastos_dia : 0,
      queda: t?.disponible ?? 0,
      consumo: r ? r.por_categoria.reduce((s, c) => s + c.total, 0) : 0,
    });
    for (const c of r?.por_categoria || []) {
      const clave = c.id ?? 0;
      if (!cats.has(clave)) cats.set(clave, { id: c.id, nombre: c.nombre, color: c.color, valores: Array(cantidad).fill(0), sub: new Map() });
      const g = cats.get(clave);
      g.valores[i] = c.total;
      for (const s of c.sub) {
        if (!g.sub.has(s.id)) g.sub.set(s.id, { id: s.id, nombre: s.nombre, valores: Array(cantidad).fill(0) });
        g.sub.get(s.id).valores[i] = s.total;
      }
    }
  });
  const categorias = [...cats.values()].map((c) => ({ ...c, sub: [...c.sub.values()] }));

  // Compromisos de los próximos 6 meses, sin generar nada: fijos, créditos en cuotas y tarjetas.
  const obligaciones = all('SELECT * FROM obligaciones WHERE hogar_id = ? AND activa = 1', hogarId);
  const tarjetas = all('SELECT id, nombre FROM tarjetas WHERE hogar_id = ? AND archivada = 0', hogarId);
  const compromisos = [];
  for (let i = 1; i <= 6; i++) {
    const p = sumarMeses(hasta, i);
    let fijos = 0;
    let creditos = 0;
    for (const o of obligaciones) {
      if (o.desde > p) continue;
      if (o.tipo === 'fijo' && (!o.hasta || o.hasta >= p)) fijos += o.monto;
      if (o.tipo === 'cuotas') {
        const n = idxPeriodo(p) - idxPeriodo(o.desde) + 1;
        if (n >= 1 && n <= o.cuotas) creditos += o.monto;
      }
    }
    const porTarjeta = tarjetas.map((t) => ({ nombre: t.nombre, monto: totalTarjeta(hogarId, p, t.id) })).filter((t) => t.monto);
    compromisos.push({ periodo: p, fijos, creditos, tarjetas: porTarjeta.reduce((s, t) => s + t.monto, 0), por_tarjeta: porTarjeta });
  }

  // Deuda en cuotas que queda después de este mes, por tarjeta.
  const deuda = tarjetas.map((t) => {
    const compras = all('SELECT monto, cuotas, primer_periodo FROM compras WHERE tarjeta_id = ?', t.id);
    let resta = 0;
    for (const c of compras) {
      const desdeN = Math.max(1, idxPeriodo(hasta) + 1 - idxPeriodo(c.primer_periodo) + 1);
      for (let n = desdeN; n <= c.cuotas; n++) resta += cuota(c.monto, c.cuotas, n);
    }
    return { id: t.id, nombre: t.nombre, resta };
  });

  // Los gastos más grandes del mes: pagos, gastos del día y compras con tarjeta.
  const [d, h] = rangoPeriodo(hasta);
  const mayores = all(`
    SELECT * FROM (
      SELECT p.nombre AS descripcion, p.monto, 'pago' AS tipo, c.nombre AS categoria, c.color, NULL AS cuotas
        FROM pagos p LEFT JOIN categorias c ON c.id = p.categoria_id
        LEFT JOIN obligaciones o ON o.id = p.obligacion_id
        WHERE p.hogar_id = ? AND p.periodo = ? AND p.omitido = 0 AND (o.tipo IS NULL OR o.tipo <> 'tarjeta')
      UNION ALL
      SELECT m.descripcion, -m.monto, 'gasto', c.nombre, c.color, NULL
        FROM movimientos m LEFT JOIN categorias c ON c.id = m.categoria_id
        WHERE m.hogar_id = ? AND m.tipo = 'gasto' AND m.fecha >= ? AND m.fecha < ?
      UNION ALL
      SELECT k.descripcion, k.monto, 'tarjeta', c.nombre, c.color, k.cuotas
        FROM compras k LEFT JOIN categorias c ON c.id = k.categoria_id
        WHERE k.hogar_id = ? AND k.fecha >= ? AND k.fecha < ?
    ) ORDER BY monto DESC LIMIT 8`, hogarId, hasta, hogarId, d, h, hogarId, d, h);

  return { hasta, periodos, desde_datos: desdeDatos, serie, categorias, compromisos, deuda, mayores };
}

module.exports = { analisis };
