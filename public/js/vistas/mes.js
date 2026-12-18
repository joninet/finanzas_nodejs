// Pantalla principal: el mes con lo que entró, los pagos (pendientes y pagados) y en qué se fue.
import { api, datos } from '../api.js';
import {
  html, $, $$, plata, leerPlata, plataInput, mesLargo, periodoActual, sumarMeses, fechaCorta, fechaParaMes,
  abrirHoja, conectarForm, aviso, confirmar, opcionesCuentas, opcionesCategorias, opcionesMiembros, marca, icono,
} from '../ui.js';

export const ESCRITORIO = '(min-width: 1100px)';

export async function vistaMes(vista, periodoRuta) {
  const periodo = /^\d{4}-\d{2}$/.test(periodoRuta || '') ? periodoRuta : periodoActual();
  // En pantallas grandes, la pantalla Mes es el tablero completo.
  if (window.matchMedia(ESCRITORIO).matches) {
    const { vistaTablero } = await import('./tablero.js');
    return vistaTablero(vista, periodo);
  }
  vista.classList.remove('ancho');
  const m = await api.get(`/mes/${periodo}`);
  const t = m.totales;
  const pendientes = m.pagos.filter((p) => p.estado === 'pendiente');
  const pagados = m.pagos.filter((p) => p.estado === 'pagado');
  const avance = t.a_pagar ? Math.round((t.pagado / t.a_pagar) * 100) : 0;
  const maxCat = Math.max(1, ...m.por_categoria.map((c) => c.total));

  vista.innerHTML = html`
    <div class="selector-mes">
      <a href="#/mes/${sumarMeses(periodo, -1)}" class="btn-icono" aria-label="Mes anterior">${icono('izq')}</a>
      <h1>${mesLargo(periodo)}</h1>
      <a href="#/mes/${sumarMeses(periodo, 1)}" class="btn-icono" aria-label="Mes siguiente">${icono('der')}</a>
    </div>

    <section class="cabecera-mes">
      <p class="rotulo">${periodo < periodoActual() ? 'Sobró' : 'Queda'}</p>
      <p class="cifra ${t.disponible < 0 ? 'neg' : ''}">${plata(t.disponible)}</p>
      <dl class="cuentas-mes">
        <div><dt>Entró</dt><dd>${plata(t.ingresos)}</dd></div>
        <div><dt>Pagos del mes</dt><dd>${plata(t.a_pagar)}</dd></div>
        <div><dt>Gastos del día</dt><dd>${plata(t.gastos_dia)}</dd></div>
      </dl>
      ${t.ingresos === 0 ? html`<p class="nota chica">Todavía no cargaste ingresos este mes. Tocá <strong>Cargar → Ingreso</strong> cuando cobren.</p>` : ''}
    </section>

    <section>
      <div class="titulo-seccion">
        <h2>Pagos del mes</h2>
        <button type="button" class="btn btn-chico" id="nuevoPago">Agregar</button>
      </div>
      ${m.pagos.length ? html`
        <div class="avance" role="progressbar" aria-valuenow="${avance}" aria-valuemin="0" aria-valuemax="100">
          <span style="width:${avance}%"></span>
        </div>
        <p class="nota chica">Pagado ${plata(t.pagado)} de ${plata(t.a_pagar)} · falta ${plata(t.pendiente)}</p>` : html`
        <p class="vacio">No hay pagos cargados para este mes. Los fijos (alquiler, luz, colegio, créditos) se cargan una vez en
        <a href="#/ajustes/fijos">Ajustes → Pagos de todos los meses</a> y aparecen solos cada mes.</p>`}
      <ul class="lista">
        ${pendientes.map((p) => filaPago(p))}
      </ul>
      ${pagados.length ? html`<h3 class="subtitulo">Pagados</h3><ul class="lista">${pagados.map((p) => filaPago(p))}</ul>` : ''}
    </section>

    ${m.por_persona.length > 1 || t.ingresos ? html`
    <section>
      <div class="titulo-seccion"><h2>Por persona</h2></div>
      <table class="tabla">
        <thead><tr><th></th><th>Entró</th><th>Pagó</th><th>Tarjetas</th></tr></thead>
        <tbody>${m.por_persona.map((p) => html`<tr>
          <th scope="row">${p.nombre}</th><td>${plata(p.ingresos)}</td><td>${plata(p.pago)}</td><td>${plata(p.tarjetas)}</td>
        </tr>`)}</tbody>
      </table>
      <p class="nota chica">“Pagó” es lo que salió de sus cuentas (pagos del mes y gastos). “Tarjetas” son compras hechas este mes con sus tarjetas.</p>
    </section>` : ''}

    ${m.por_categoria.length ? html`
    <section>
      <div class="titulo-seccion"><h2>En qué se fue</h2></div>
      <ul class="lista categorias-mes">
        ${m.por_categoria.map((c) => html`<li>
          <details>
            <summary>
              <span class="cat-nombre">${marca(c.color)}${c.nombre}</span>
              <span class="importe">${plata(c.total)}</span>
              <span class="barra-cat"><span style="width:${(c.total / maxCat) * 100}%;background:${c.color}"></span></span>
            </summary>
            ${c.sub.length ? html`<ul class="sub">${c.sub.map((s) => html`<li><span>${s.nombre}</span><span class="importe">${plata(s.total)}</span></li>`)}</ul>` : ''}
          </details>
        </li>`)}
      </ul>
      <p class="nota chica">Incluye los pagos del mes, los gastos del día y las compras con tarjeta hechas este mes (completas, no por cuota).</p>
    </section>` : ''}
  `.s;

  const recargar = () => vistaMes(vista, periodo);
  $$('[data-pago]', vista).forEach((el) => el.addEventListener('click', async () => {
    const p = m.pagos.find((x) => x.id === Number(el.dataset.pago));
    if (await (p.estado === 'pagado' ? hojaPagado(p) : hojaPagar(p))) { await datos.cargarHogar(); recargar(); }
  }));
  $('#nuevoPago', vista).addEventListener('click', async () => {
    if (await hojaNuevoPago(periodo)) recargar();
  });
}

export function filaPago(p) {
  const cuota = p.cuota_n ? ` ${p.cuota_n}/${p.cuotas_total}` : '';
  let sub;
  if (p.estado === 'pagado') sub = html`${p.pagado_por || '—'} · ${p.pagado_cuenta || ''} · ${p.pagado_fecha ? fechaCorta(p.pagado_fecha) : ''}`;
  else {
    const partes = [];
    if (p.detalle?.length) partes.push(html`${p.detalle.map((c, i) => html`${i ? ' · ' : ''}${c.descripcion} ${c.cuotas > 1 ? `${c.cuota_n}/${c.cuotas}` : ''}`)}`);
    else if (p.categoria_nombre) partes.push(html`${marca(p.categoria_color)}${p.categoria_nombre}`);
    if (p.responsable_nombre) partes.push(html`le toca a ${p.responsable_nombre}`);
    sub = html`${partes.map((x, i) => html`${i ? ' · ' : ''}${x}`)}`;
  }
  return html`<li>
    <button type="button" class="fila ${p.estado}" data-pago="${p.id}">
      <span class="fila-texto">
        <span class="fila-titulo">${p.nombre}${cuota ? html`<span class="cuota">${cuota}</span>` : ''}</span>
        <span class="fila-sub">${sub}</span>
      </span>
      <span class="importe">${plata(p.monto)}</span>
      ${p.estado === 'pagado' ? html`<span class="tilde" aria-label="Pagado">${icono('check')}</span>` : html`<span class="estado-pend">Pagar</span>`}
    </button>
  </li>`;
}

// Marcar un pago como pagado: elegir de qué cuenta salió.
export function hojaPagar(p) {
  // Sugerida: una cuenta de quien le toca (si no, mía), mejor banco que efectivo y con más saldo.
  const deQuien = (uid) => datos.cuentas
    .filter((c) => !c.archivada && c.moneda === 'ARS' && c.titular_id === uid)
    .sort((a, b) => (a.tipo === 'efectivo') - (b.tipo === 'efectivo') || b.saldo - a.saldo)[0];
  const sugerida = (p.responsable_id && deQuien(p.responsable_id)) || deQuien(datos.yo.usuario.id);
  const esTarjeta = p.obligacion_tipo === 'tarjeta';
  return abrirHoja(p.nombre + (p.cuota_n ? ` (cuota ${p.cuota_n} de ${p.cuotas_total})` : ''), html`
    <form id="fp">
      <label class="monto-grande"><span>Monto</span>
        <input name="monto" inputmode="decimal" required value="${plataInput(p.monto)}">
      </label>
      ${esTarjeta ? detalleCuotas(p) : ''}
      ${esTarjeta && !p.monto_manual ? html`<p class="nota chica">Es la suma de las cuotas que caen este mes. Si el resumen vino distinto, cambialo.</p>` : ''}
      <label>Sale de la cuenta
        <select name="cuenta_id" required>${opcionesCuentas(datos.cuentas, sugerida?.id, { soloMoneda: 'ARS' })}</select>
      </label>
      <label>Fecha <input name="fecha" type="date" required value="${fechaParaMes(p.periodo)}"></label>
      <p class="error" role="alert"></p>
      <div class="acciones">
        <button type="button" class="btn" id="editar">Editar</button>
        <button type="submit" class="btn btn-primario">Marcar pagado</button>
      </div>
    </form>`, (d, cerrar) => {
    conectarForm($('#fp', d), async (v) => {
      const monto = leerPlata(v.monto);
      if (monto == null) throw new Error('Poné un monto válido');
      if (!v.cuenta_id) throw new Error('Elegí de qué cuenta salió la plata');
      await api.post(`/pagos/${p.id}/pagar`, { cuenta_id: v.cuenta_id, monto, fecha: v.fecha });
      aviso('Pagado');
      cerrar(true);
    });
    $('#editar', d).addEventListener('click', async () => {
      cerrar(await hojaEditarPago(p));
    });
  });
}

function detalleCuotas(p) {
  if (!p.detalle?.length) return html`<p class="nota chica">No hay cuotas cargadas que caigan este mes en esta tarjeta.</p>`;
  return html`<ul class="lista cuotas-detalle">${p.detalle.map((c) => html`<li>
    <span>${c.descripcion}${c.cuotas > 1 ? html` <span class="cuota">${c.cuota_n}/${c.cuotas}</span>` : ''}</span>
    <span class="importe">${plata(c.monto)}</span></li>`)}</ul>`;
}

export function hojaPagado(p) {
  return abrirHoja(p.nombre, html`
    ${p.obligacion_tipo === 'tarjeta' ? detalleCuotas(p) : ''}
    <dl class="detalle">
      <div><dt>Monto</dt><dd>${plata(p.monto)}</dd></div>
      <div><dt>Pagó</dt><dd>${p.pagado_por || '—'}</dd></div>
      <div><dt>Desde</dt><dd>${p.pagado_cuenta || '—'}</dd></div>
      <div><dt>Fecha</dt><dd>${p.pagado_fecha ? fechaCorta(p.pagado_fecha) : '—'}</dd></div>
    </dl>
    <p class="error" role="alert"></p>
    <div class="acciones">
      <button type="button" class="btn" id="desmarcar">Desmarcar</button>
      <button type="button" class="btn btn-primario" data-cerrar>Listo</button>
    </div>`, (d, cerrar) => {
    $('[data-cerrar]', d).addEventListener('click', () => cerrar(false));
    $('#desmarcar', d).addEventListener('click', async () => {
      try {
        await api.post(`/pagos/${p.id}/desmarcar`);
        aviso('Vuelve a pendiente; la plata volvió a la cuenta');
        cerrar(true);
      } catch (e) { $('.error', d).textContent = e.message; }
    });
  });
}

function hojaEditarPago(p) {
  const esTarjeta = p.obligacion_tipo === 'tarjeta';
  return abrirHoja('Editar pago de este mes', html`
    <form id="fe">
      <label>Nombre <input name="nombre" required maxlength="80" value="${p.nombre}" ${esTarjeta ? 'readonly' : ''}></label>
      <label class="monto-grande"><span>Monto</span><input name="monto" inputmode="decimal" required value="${plataInput(p.monto)}"></label>
      <label>Categoría <select name="categoria_id">${opcionesCategorias(datos.categorias, p.categoria_id)}</select></label>
      <label>Le toca a <select name="responsable_id">${opcionesMiembros(datos.yo.miembros, p.responsable_id)}</select></label>
      ${p.obligacion_id ? html`<p class="nota chica">Solo cambia este mes. Para cambiarlo todos los meses, andá a Ajustes → Pagos de todos los meses.</p>` : ''}
      <p class="error" role="alert"></p>
      <div class="acciones">
        <button type="button" class="btn btn-peligro" id="quitar">Quitar de este mes</button>
        ${esTarjeta && p.monto_manual ? html`<button type="button" class="btn" id="auto">Usar suma de cuotas</button>` : ''}
        <button type="submit" class="btn btn-primario">Guardar</button>
      </div>
    </form>`, (d, cerrar) => {
    conectarForm($('#fe', d), async (v) => {
      const monto = leerPlata(v.monto);
      if (monto == null) throw new Error('Poné un monto válido');
      const body = { monto, categoria_id: v.categoria_id || null, responsable_id: v.responsable_id || null };
      if (!esTarjeta) body.nombre = v.nombre;
      await api.put(`/pagos/${p.id}`, body);
      aviso('Guardado');
      cerrar(true);
    });
    $('#auto', d)?.addEventListener('click', async () => {
      await api.put(`/pagos/${p.id}`, { monto_auto: true });
      cerrar(true);
    });
    $('#quitar', d).addEventListener('click', async () => {
      if (!(await confirmar(`¿Quitar “${p.nombre}” de ${mesLargo(p.periodo)}?`, { si: 'Quitar', peligro: true, detalle: p.obligacion_id ? 'Los demás meses siguen igual.' : '' }))) return;
      try { await api.del(`/pagos/${p.id}`); aviso('Quitado'); cerrar(true); } catch (e) { aviso(e.message, true); }
    });
  });
}

export function hojaNuevoPago(periodo) {
  return abrirHoja(`Pago de ${mesLargo(periodo)}`, html`
    <form id="fn">
      <p class="nota chica">Para algo que se paga solo este mes (una matrícula, un arreglo). Si se repite todos los meses, cargalo en Ajustes → Pagos de todos los meses.</p>
      <label>Nombre <input name="nombre" required maxlength="80" autofocus placeholder="Ej: Matrícula Concordia"></label>
      <label class="monto-grande"><span>Monto</span><input name="monto" inputmode="decimal" required placeholder="0"></label>
      <label>Categoría <select name="categoria_id">${opcionesCategorias(datos.categorias, null)}</select></label>
      <label>Le toca a <select name="responsable_id">${opcionesMiembros(datos.yo.miembros, null)}</select></label>
      <p class="error" role="alert"></p>
      <div class="acciones"><button type="submit" class="btn btn-primario">Agregar</button></div>
    </form>`, (d, cerrar) => {
    conectarForm($('#fn', d), async (v) => {
      const monto = leerPlata(v.monto);
      if (monto == null) throw new Error('Poné un monto válido');
      await api.post('/pagos', { periodo, nombre: v.nombre, monto, categoria_id: v.categoria_id || null, responsable_id: v.responsable_id || null });
      aviso('Agregado');
      cerrar(true);
    });
  });
}
