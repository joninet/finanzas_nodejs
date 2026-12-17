const { get } = require('./db');

class HttpError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const malo = (m) => new HttpError(400, m);

// ── Validación de entrada ────────────────────────────────────
function texto(v, campo, { max = 120, opcional = false } = {}) {
  if (v == null || String(v).trim() === '') {
    if (opcional) return '';
    throw malo(`Falta ${campo}`);
  }
  const s = String(v).trim();
  if (s.length > max) throw malo(`${campo} es demasiado largo`);
  return s;
}

function entero(v, campo, { min = -Infinity, max = Infinity, opcional = false } = {}) {
  if (v == null || v === '') {
    if (opcional) return null;
    throw malo(`Falta ${campo}`);
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw malo(`${campo} no es válido`);
  return n;
}

// Montos: enteros en centavos, hasta mil millones de pesos.
const monto = (v, campo = 'el monto', opts = {}) => entero(v, campo, { min: 0, max: 1e11, ...opts });

function fecha(v, campo = 'la fecha') {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v + 'T00:00:00Z'))) {
    throw malo(`${campo} no es válida`);
  }
  return v;
}

function periodo(v, campo = 'el mes') {
  if (typeof v !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw malo(`${campo} no es válido`);
  return v;
}

function opcion(v, opciones, campo) {
  if (!opciones.includes(v)) throw malo(`${campo} no es válido`);
  return v;
}

// ── Fechas en hora de Argentina ──────────────────────────────
const TZ = process.env.TZ_APP || 'America/Argentina/Buenos_Aires';
function hoy() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
const periodoDe = (f) => f.slice(0, 7);
const idxPeriodo = (p) => Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7)) - 1;
const periodoDeIdx = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const sumarMeses = (p, n) => periodoDeIdx(idxPeriodo(p) + n);
const rangoPeriodo = (p) => [`${p}-01`, `${sumarMeses(p, 1)}-01`];

// Primer resumen en que cae una compra: si la tarjeta tiene día de cierre y la compra es posterior, va al mes subsiguiente.
function primerPeriodoCompra(fechaCompra, diaCierre) {
  const dia = Number(fechaCompra.slice(8, 10));
  const saltos = diaCierre && dia > diaCierre ? 2 : 1;
  return sumarMeses(periodoDe(fechaCompra), saltos);
}

// Monto de la cuota n (1..cuotas); la última absorbe el redondeo.
function cuota(montoTotal, cuotas, n) {
  const base = Math.floor(montoTotal / cuotas);
  return n === cuotas ? montoTotal - base * (cuotas - 1) : base;
}

// ── Pertenencia al hogar ─────────────────────────────────────
const TABLAS_HOGAR = new Set(['categorias', 'cuentas', 'tarjetas', 'obligaciones', 'pagos', 'movimientos', 'compras']);
function delHogar(tabla, id, hogarId, campo = 'el registro') {
  if (!TABLAS_HOGAR.has(tabla)) throw new Error('tabla inválida');
  const fila = get(`SELECT * FROM ${tabla} WHERE id = ? AND hogar_id = ?`, id, hogarId);
  if (!fila) throw new HttpError(404, `No se encontró ${campo}`);
  return fila;
}

function miembroDelHogar(usuarioId, hogarId, campo = 'la persona') {
  const m = get('SELECT 1 FROM miembros WHERE usuario_id = ? AND hogar_id = ?', usuarioId, hogarId);
  if (!m) throw malo(`${campo} no es del hogar`);
  return usuarioId;
}

// Envuelve handlers async para que los errores lleguen al manejador central.
const ruta = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) {
    next(e);
  }
};

module.exports = {
  HttpError, malo, texto, entero, monto, fecha, periodo, opcion,
  hoy, periodoDe, idxPeriodo, sumarMeses, rangoPeriodo, primerPeriodoCompra, cuota,
  delHogar, miembroDelHogar, ruta,
};
