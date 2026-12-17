// Movimientos del mes: gastos, ingresos, pagos, transferencias y compras con tarjeta, por día.
import { api, datos } from '../api.js';
import { html, $, $$, plata, mesLargo, periodoActual, sumarMeses, fechaDia, fechaCorta, mesLargo as ml, abrirHoja, aviso, confirmar, marca, icono } from '../ui.js';
import { abrirCargar } from './cargar.js';

const TIPOS = { ingreso: 'Ingreso', gasto: 'Gasto', pago: 'Pago del mes', transferencia: 'Transferencia', ajuste: 'Ajuste de saldo', tarjeta: 'Tarjeta' };

export async function vistaActividad(vista, periodoRuta, params) {
  const periodo = /^\d{4}-\d{2}$/.test(periodoRuta || '') ? periodoRuta : periodoActual();
  const filtro = { persona_id: params.get('persona') || '', cuenta_id: params.get('cuenta') || '', tarjeta_id: params.get('tarjeta') || '' };
  const qs = new URLSearchParams({ periodo, ...Object.fromEntries(Object.entries(filtro).filter(([, v]) => v)) });
  const items = await api.get(`/actividad?${qs}`);

  const porDia = new Map();
  for (const it of items) {
    if (!porDia.has(it.fecha)) porDia.set(it.fecha, []);
    porDia.get(it.fecha).push(it);
  }
  const conFiltro = (cambios) => {
    const p = new URLSearchParams(Object.entries({ ...filtroUrl(filtro), ...cambios }).filter(([, v]) => v));
    return `#/movimientos/${periodo}${p.toString() ? '?' + p : ''}`;
  };
  const cuenta = filtro.cuenta_id && datos.cuentas.find((c) => String(c.id) === filtro.cuenta_id);
  const tarjeta = filtro.tarjeta_id && datos.tarjetas.find((t) => String(t.id) === filtro.tarjeta_id);
  const salidas = items.filter((i) => i.monto < 0 && i.tipo !== 'transferencia').reduce((s, i) => s - i.monto, 0);

  vista.innerHTML = html`
    <div class="selector-mes">
      <a href="${conFiltroMes(periodo, -1, filtro)}" class="btn-icono" aria-label="Mes anterior">${icono('izq')}</a>
      <h1>${mesLargo(periodo)}</h1>
      <a href="${conFiltroMes(periodo, 1, filtro)}" class="btn-icono" aria-label="Mes siguiente">${icono('der')}</a>
    </div>
    <nav class="chips" aria-label="Filtrar por persona">
      <a href="${conFiltro({ persona: '', cuenta: '', tarjeta: '' })}" class="chip" aria-current="${!filtro.persona_id && !cuenta && !tarjeta}">Todos</a>
      ${datos.yo.miembros.map((m) => html`<a href="${conFiltro({ persona: m.id, cuenta: '', tarjeta: '' })}" class="chip" aria-current="${filtro.persona_id === String(m.id)}">${m.nombre}</a>`)}
      ${cuenta ? html`<span class="chip" aria-current="true">${cuenta.nombre}</span>` : ''}
      ${tarjeta ? html`<span class="chip" aria-current="true">${tarjeta.nombre}</span>` : ''}
    </nav>
    ${items.length ? html`<p class="nota chica">${items.length} movimientos · salió ${plata(salidas)} (sin contar transferencias)</p>` : ''}
    ${items.length ? [...porDia].map(([fecha, lista]) => html`
      <section class="dia">
        <h2 class="subtitulo">${fechaDia(fecha)}</h2>
        <ul class="lista">${lista.map(fila)}</ul>
      </section>`) : html`<p class="vacio">Nada cargado en ${mesLargo(periodo)}.</p>`}
  `.s;

  $$('[data-item]', vista).forEach((el) => el.addEventListener('click', async () => {
    const it = items.find((x) => `${x.clase}:${x.id}` === el.dataset.item);
    let cambio;
    if (it.clase === 'compra' || ['gasto', 'ingreso'].includes(it.tipo)) cambio = await abrirCargar({ item: it });
    else cambio = await hojaDetalle(it);
    if (cambio) { await datos.cargarHogar(); vistaActividad(vista, periodo, params); }
  }));
}

const filtroUrl = (f) => ({ persona: f.persona_id, cuenta: f.cuenta_id, tarjeta: f.tarjeta_id });
function conFiltroMes(periodo, n, f) {
  const p = new URLSearchParams(Object.entries(filtroUrl(f)).filter(([, v]) => v));
  return `#/movimientos/${sumarMeses(periodo, n)}${p.toString() ? '?' + p : ''}`;
}

function fila(it) {
  const donde = it.clase === 'compra'
    ? `${it.tarjeta_nombre}${it.cuotas > 1 ? ` · ${it.cuotas} cuotas desde ${ml(it.primer_periodo)}` : ''}`
    : it.cuenta_nombre;
  const quien = it.persona_nombre ? ` · ${it.persona_nombre}` : '';
  const tipo = it.tipo === 'gasto' || it.clase === 'compra' ? '' : `${TIPOS[it.tipo]} · `;
  return html`<li>
    <button type="button" class="fila" data-item="${it.clase}:${it.id}">
      <span class="fila-texto">
        <span class="fila-titulo">${it.descripcion}</span>
        <span class="fila-sub">${it.categoria_nombre && it.tipo !== 'pago' ? html`${marca(it.categoria_color)}${it.categoria_nombre} · ` : ''}${tipo}${donde}${quien}</span>
      </span>
      <span class="importe ${it.monto > 0 ? 'pos' : ''}">${plata(it.monto, { signo: true, moneda: it.moneda || 'ARS' })}</span>
    </button>
  </li>`;
}

// Pagos, transferencias y ajustes: se ven, y se borran si corresponde.
function hojaDetalle(it) {
  const esPago = it.tipo === 'pago';
  return abrirHoja(TIPOS[it.tipo], html`
    <dl class="detalle">
      <div><dt>Qué</dt><dd>${it.descripcion}</dd></div>
      <div><dt>Monto</dt><dd>${plata(it.monto, { signo: true })}</dd></div>
      <div><dt>Cuenta</dt><dd>${it.cuenta_nombre} (${it.persona_nombre || '—'})</dd></div>
      <div><dt>Fecha</dt><dd>${fechaCorta(it.fecha)}</dd></div>
      ${it.cargado_por_nombre ? html`<div><dt>Lo cargó</dt><dd>${it.cargado_por_nombre}</dd></div>` : ''}
    </dl>
    ${esPago ? html`<p class="nota chica">Es un pago del mes. Para deshacerlo, tocá el pago en la pantalla Mes y elegí “Desmarcar”.</p>` : ''}
    <div class="acciones">
      ${esPago ? '' : html`<button type="button" class="btn btn-peligro" id="borrar">Borrar</button>`}
      <button type="button" class="btn btn-primario" data-cerrar>Listo</button>
    </div>`, (d, cerrar) => {
    $('[data-cerrar]', d).addEventListener('click', () => cerrar(false));
    $('#borrar', d)?.addEventListener('click', async () => {
      const detalle = it.tipo === 'transferencia' ? 'Se borran los dos lados de la transferencia.' : '';
      if (!(await confirmar('¿Borrar este movimiento?', { si: 'Borrar', peligro: true, detalle }))) return;
      try { await api.del(`/movimientos/${it.id}`); aviso('Borrado'); cerrar(true); } catch (e) { aviso(e.message, true); }
    });
  });
}
