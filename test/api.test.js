const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const { crearApp } = require('../src/server');
const { crearInvitacion } = require('../src/auth');
const { hoy, periodoDe, sumarMeses } = require('../src/util');

let server;
let base;

// Cliente con su propia cookie de sesión.
function cliente() {
  let cookie = '';
  const pedir = async (metodo, ruta, body, extra = {}) => {
    const r = await fetch(base + '/api' + ruta, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'X-Pedido': 'app', ...(cookie ? { Cookie: cookie } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const data = await r.json();
    return { status: r.status, data };
  };
  return {
    get: (r) => pedir('GET', r),
    post: (r, b, h) => pedir('POST', r, b || {}, h),
    put: (r, b) => pedir('PUT', r, b),
    del: (r) => pedir('DELETE', r),
  };
}

const PERIODO = periodoDe(hoy());
const joni = cliente();
const fer = cliente();
const hermano = cliente();
let ids = {};

before(async () => {
  db.abrir(':memory:');
  server = crearApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('registro por invitación crea hogar y el primero es admin del sitio', async () => {
  const token = crearInvitacion({});
  const info = await joni.get(`/auth/invitacion/${token}`);
  assert.equal(info.data.tipo, 'nuevo_hogar');
  const r = await joni.post('/auth/registro', { token, nombre: 'Joni', email: 'joni@x.com', password: 'secreta123', hogar: 'Casa' });
  assert.equal(r.status, 200);
  const yo = await joni.get('/auth/yo');
  assert.equal(yo.data.usuario.es_admin, true);
  assert.equal(yo.data.hogar.nombre, 'Casa');
  // La invitación ya no sirve.
  assert.equal((await fer.get(`/auth/invitacion/${token}`)).status, 404);
});

test('sin el header propio no se puede escribir (CSRF)', async () => {
  const r = await joni.post('/cuentas', { nombre: 'X' }, { 'X-Pedido': '' });
  assert.equal(r.status, 403);
});

test('Fer se une al hogar con un link', async () => {
  const { data } = await joni.post('/hogar/invitaciones', { tipo: 'unirse' });
  const r = await fer.post('/auth/registro', { token: data.token, nombre: 'Fer', email: 'fer@x.com', password: 'secreta123' });
  assert.equal(r.status, 200);
  const yo = await fer.get('/auth/yo');
  assert.equal(yo.data.hogar.nombre, 'Casa');
  assert.equal(yo.data.miembros.length, 2);
  ids.joni = yo.data.miembros.find((m) => m.nombre === 'Joni').id;
  ids.fer = yo.data.miembros.find((m) => m.nombre === 'Fer').id;
});

test('un miembro común no puede invitar a crear hogares', async () => {
  assert.equal((await fer.post('/hogar/invitaciones', { tipo: 'nuevo_hogar' })).status, 403);
});

test('login con contraseña incorrecta falla y la correcta entra', async () => {
  const c = cliente();
  assert.equal((await c.post('/auth/login', { email: 'joni@x.com', password: 'nop' })).status, 401);
  assert.equal((await c.post('/auth/login', { email: 'JONI@x.com', password: 'secreta123' })).status, 200);
  assert.equal((await c.get('/auth/yo')).status, 200);
});

test('cuentas con titular; ingresos y gastos mueven el saldo', async () => {
  ids.macro = (await joni.post('/cuentas', { nombre: 'Macro', saldo_inicial: 10000000 })).data.id;
  ids.ferCuenta = (await fer.post('/cuentas', { nombre: 'Galicia Fer' })).data.id;
  await joni.post('/movimientos', { tipo: 'ingreso', cuenta_id: ids.macro, monto: 200000000, descripcion: 'Sueldo Joni' });
  await fer.post('/movimientos', { tipo: 'ingreso', cuenta_id: ids.ferCuenta, monto: 106800000, descripcion: 'Sueldo Fer' });
  await joni.post('/movimientos', { tipo: 'gasto', cuenta_id: ids.macro, monto: 6850000, descripcion: 'Súper' });
  const cuentas = (await fer.get('/cuentas')).data;
  const macro = cuentas.find((c) => c.id === ids.macro);
  assert.equal(macro.saldo, 10000000 + 200000000 - 6850000);
  assert.equal(macro.titular_nombre, 'Joni');
});

test('fijo de la casa: Fer paga la luz desde su cuenta y Joni lo ve', async () => {
  const cats = (await joni.get('/categorias')).data;
  const luz = cats.find((c) => c.nombre === 'Luz');
  await joni.post('/obligaciones', { tipo: 'fijo', nombre: 'Luz', monto: 3000000, categoria_id: luz.id, responsable_id: ids.joni });
  let mes = (await joni.get(`/mes/${PERIODO}`)).data;
  const pago = mes.pagos.find((p) => p.nombre === 'Luz');
  assert.equal(pago.estado, 'pendiente');
  assert.equal((await fer.post(`/pagos/${pago.id}/pagar`, { cuenta_id: ids.ferCuenta, monto: 3250000 })).status, 200);
  mes = (await joni.get(`/mes/${PERIODO}`)).data;
  const pagada = mes.pagos.find((p) => p.nombre === 'Luz');
  assert.equal(pagada.estado, 'pagado');
  assert.equal(pagada.pagado_por, 'Fer');
  assert.equal(pagada.monto, 3250000);
  const ferC = (await joni.get('/cuentas')).data.find((c) => c.id === ids.ferCuenta);
  assert.equal(ferC.saldo, 106800000 - 3250000);
  // Desmarcar devuelve la plata.
  await joni.post(`/pagos/${pago.id}/desmarcar`);
  const ferC2 = (await joni.get('/cuentas')).data.find((c) => c.id === ids.ferCuenta);
  assert.equal(ferC2.saldo, 106800000);
  await fer.post(`/pagos/${pago.id}/pagar`, { cuenta_id: ids.ferCuenta });
});

test('compra en cuotas: no se cuenta dos veces y cae en el resumen de la tarjeta', async () => {
  ids.visa = (await fer.post('/tarjetas', { nombre: 'Cordobesa' })).data.id;
  const r = await fer.post('/compras', { tarjeta_id: ids.visa, monto: 18000000, cuotas: 6, descripcion: 'Zapatillas', fecha: hoy() });
  assert.equal(r.data.primer_periodo, sumarMeses(PERIODO, 1));
  const esteMes = (await joni.get(`/mes/${PERIODO}`)).data;
  // La compra no sale de ninguna cuenta: no suma a gastos del día ni al disponible de este mes.
  assert.equal(esteMes.totales.gastos_dia, 6850000);
  assert.equal(esteMes.totales.compras_tarjeta, 18000000);
  const proximo = (await joni.get(`/mes/${sumarMeses(PERIODO, 1)}`)).data;
  const resumen = proximo.pagos.find((p) => p.nombre === 'Tarjeta Cordobesa');
  assert.equal(resumen.monto, 3000000);
  const ultimo = (await joni.get(`/mes/${sumarMeses(PERIODO, 6)}`)).data;
  assert.equal(ultimo.pagos.find((p) => p.nombre === 'Tarjeta Cordobesa').monto, 3000000);
  const despues = (await joni.get(`/mes/${sumarMeses(PERIODO, 7)}`)).data;
  assert.equal(despues.pagos.find((p) => p.nombre === 'Tarjeta Cordobesa').monto, 0);
});

test('crédito en cuotas aparece cada mes con su número y termina', async () => {
  await joni.post('/obligaciones', { tipo: 'cuotas', nombre: 'Viaje Nacho', monto: 25000000, cuotas: 5 });
  const m3 = (await joni.get(`/mes/${sumarMeses(PERIODO, 2)}`)).data.pagos.find((p) => p.nombre === 'Viaje Nacho');
  assert.equal(m3.cuota_n, 3);
  assert.equal(m3.cuotas_total, 5);
  const m6 = (await joni.get(`/mes/${sumarMeses(PERIODO, 5)}`)).data.pagos.find((p) => p.nombre === 'Viaje Nacho');
  assert.equal(m6, undefined);
});

test('disponible = ingresos - pagos del mes - gastos del día', async () => {
  const t = (await joni.get(`/mes/${PERIODO}`)).data.totales;
  assert.equal(t.ingresos, 200000000 + 106800000);
  assert.equal(t.disponible, t.ingresos - t.a_pagar - t.gastos_dia);
});

test('subcategorías propias: Colegio por hijo', async () => {
  const cats = (await fer.get('/categorias')).data;
  const educ = cats.find((c) => c.nombre === 'Educación');
  const r = await fer.post('/categorias', { nombre: 'Concordia - Nacho', parent_id: educ.id });
  assert.equal(r.status, 200);
  // No se permite un tercer nivel.
  assert.equal((await fer.post('/categorias', { nombre: 'X', parent_id: r.data.id })).status, 400);
});

test('otro hogar no ve ni toca nada de este', async () => {
  const token = crearInvitacion({});
  await hermano.post('/auth/registro', { token, nombre: 'Hermano', email: 'h@x.com', password: 'secreta123', hogar: 'Lo del hermano' });
  assert.deepEqual((await hermano.get('/cuentas')).data, []);
  assert.equal((await hermano.get(`/mes/${PERIODO}`)).data.pagos.length, 0);
  assert.equal((await hermano.post('/movimientos', { tipo: 'gasto', cuenta_id: ids.macro, monto: 100, descripcion: 'x' })).status, 404);
  assert.equal((await hermano.del(`/cuentas/${ids.macro}`)).status, 404);
  assert.equal((await hermano.post('/hogar/cambiar', { hogar_id: 1 })).status, 403);
  // Tampoco puede poner de titular a alguien de otro hogar.
  assert.equal((await hermano.post('/cuentas', { nombre: 'x', titular_id: ids.joni })).status, 400);
});

test('una cuenta con movimientos se archiva en vez de borrarse', async () => {
  const r = await joni.del(`/cuentas/${ids.macro}`);
  assert.equal(r.data.archivada, true);
  assert.equal((await joni.post('/movimientos', { tipo: 'gasto', cuenta_id: ids.macro, monto: 100, descripcion: 'x' })).status, 400);
});

test('backup diario genera una copia legible', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { DatabaseSync } = require('node:sqlite');
  const { backup } = require('../src/mantenimiento');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gastos-bk-'));
  const archivo = backup(dir);
  const copia = new DatabaseSync(archivo, { readOnly: true });
  assert.ok(copia.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n >= 3);
  copia.close();
  assert.equal(backup(dir), null, 'no repite el backup del mismo día');
  fs.rmSync(dir, { recursive: true });
});

test('fijo que arranca el mes que viene y termina en tres meses', async () => {
  const desde = sumarMeses(PERIODO, 1);
  const hasta = sumarMeses(PERIODO, 3);
  const { data } = await joni.post('/obligaciones', { tipo: 'fijo', nombre: 'Colonia', monto: 8000000, desde, hasta });
  const nombres = async (p) => (await joni.get(`/mes/${p}`)).data.pagos.map((x) => x.nombre);
  assert.ok(!(await nombres(PERIODO)).includes('Colonia'), 'no aparece este mes');
  assert.ok((await nombres(desde)).includes('Colonia'), 'aparece desde el mes elegido');
  assert.ok((await nombres(hasta)).includes('Colonia'), 'aparece el último mes');
  assert.ok(!(await nombres(sumarMeses(PERIODO, 4))).includes('Colonia'), 'no aparece después');
  // Acortar el rango borra los pendientes que sobran.
  await joni.put(`/obligaciones/${data.id}`, { nombre: 'Colonia', monto: 8000000, desde, hasta: desde });
  assert.ok(!(await nombres(sumarMeses(PERIODO, 2))).includes('Colonia'));
  assert.equal((await joni.post('/obligaciones', { tipo: 'fijo', nombre: 'X', monto: 1, desde: hasta, hasta: desde })).status, 400);
});

test('tarjeta prestada: dos compras en cuotas ya empezadas, un solo pago con detalle', async () => {
  const t = (await joni.post('/tarjetas', { nombre: 'Tarjeta de mi hermano' })).data.id;
  // Celular: 10 cuotas de 250, este mes va la 1. Bici: 12 de 300, este mes va la 4.
  await joni.post('/compras', { tarjeta_id: t, descripcion: 'Celular', monto: 250000, cuotas: 10, primer_periodo: PERIODO });
  await joni.post('/compras', { tarjeta_id: t, descripcion: 'Bici', monto: 360000, cuotas: 12, primer_periodo: sumarMeses(PERIODO, -3) });
  const mes = (await joni.get(`/mes/${PERIODO}`)).data;
  const pago = mes.pagos.find((p) => p.tarjeta_id === t);
  assert.equal(pago.nombre, 'Tarjeta de mi hermano');
  assert.equal(pago.monto, 55000);
  const det = Object.fromEntries(pago.detalle.map((d) => [d.descripcion, `${d.cuota_n}/${d.cuotas}:${d.monto}`]));
  assert.deepEqual(det, { Celular: '1/10:25000', Bici: '4/12:30000' });
  const compras = (await joni.get(`/tarjetas/${t}/compras`)).data;
  assert.equal(compras.find((c) => c.descripcion === 'Bici').cuota_actual, 4);
  assert.equal(compras.find((c) => c.descripcion === 'Bici').ultimo_periodo, sumarMeses(PERIODO, 8));
});

test('análisis: serie de 12 meses, categorías y compromisos', async () => {
  const { status, data } = await joni.get(`/analisis/${PERIODO}`);
  assert.equal(status, 200);
  assert.equal(data.serie.length, 12);
  const ultimo = data.serie.at(-1);
  const mes = (await joni.get(`/mes/${PERIODO}`)).data.totales;
  assert.equal(ultimo.ingresos, mes.ingresos);
  assert.equal(ultimo.egresos, mes.a_pagar + mes.gastos_dia);
  assert.equal(data.compromisos.length, 6);
  // La tarjeta del hermano: el mes que viene van 250 + 300.
  const prox = data.compromisos[0];
  assert.ok(prox.por_tarjeta.some((t) => t.nombre === 'Tarjeta de mi hermano' && t.monto === 55000));
  // Los meses previos al uso de la app no cuentan.
  assert.equal(data.serie[0].con_datos, false);
  const educ = data.categorias.find((c) => c.nombre === 'Sin categoría' || c.nombre);
  assert.ok(educ.valores.length === 12);
  assert.ok(data.mayores.length > 0);
  // Otro hogar no ve nada.
  const h = (await hermano.get(`/analisis/${PERIODO}`)).data;
  assert.equal(h.categorias.length, 0);
});

test('tarjeta de alguien de afuera del hogar: dueño libre, paga un miembro', async () => {
  const { data } = await joni.post('/tarjetas', { nombre: 'Visa de Lucas', duenio: 'Lucas', titular_id: ids.joni });
  const t = (await joni.get('/tarjetas')).data.find((x) => x.id === data.id);
  assert.equal(t.duenio, 'Lucas');
  assert.equal(t.titular_nombre, 'Joni');
  await joni.put(`/tarjetas/${data.id}`, { nombre: 'Visa de Lucas', duenio: '', titular_id: ids.fer });
  const t2 = (await joni.get('/tarjetas')).data.find((x) => x.id === data.id);
  assert.equal(t2.duenio, null);
  assert.equal(t2.titular_nombre, 'Fer');
});
