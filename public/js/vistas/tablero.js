// Tablero de escritorio: el mes completo con evolución, promedios por categoría y lo que viene.
import { api, datos } from '../api.js';
import { html, $, $$, plata, mesLargo, nombreMes, periodoActual, sumarMeses, marca, icono } from '../ui.js';
import { columnasAgrupadas, columnasApiladas, minigrafico, barraVsPromedio, conectarTooltips } from '../graficos.js';
import { filaPago, hojaPagar, hojaPagado, hojaNuevoPago } from './mes.js';

const CLAVE_PROM = 'gastos.promedio';
const S = { s1: 'var(--s1)', s2: 'var(--s2)', s3: 'var(--s3)' };

const pct = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`;
const capital = (s) => s[0].toUpperCase() + s.slice(1);

// Promedio de los N meses anteriores al actual que tienen datos.
function promedio(valores, validos, n) {
  const previos = valores.slice(0, -1).map((v, i) => ({ v, ok: validos[i] })).filter((x) => x.ok).slice(-n);
  if (!previos.length) return null;
  return previos.reduce((s, x) => s + x.v, 0) / previos.length;
}

// Cambio contra el promedio. "subirEsBueno" decide el color del texto (verde si mejora, rojo si empeora).
function delta(actual, prom, subirEsBueno) {
  if (prom == null || prom === 0) return html`<span class="delta">sin promedio todavía</span>`;
  const d = (actual - prom) / prom;
  if (Math.abs(d) < 0.005) return html`<span class="delta">igual al promedio</span>`;
  const mejora = subirEsBueno ? d > 0 : d < 0;
  return html`<span class="delta ${mejora ? 'mejor' : 'peor'}">${d > 0 ? '▲' : '▼'} ${pct(d)} vs. promedio</span>`;
}

export async function vistaTablero(vista, periodo) {
  vista.classList.add('ancho');
  const nProm = Number(localStorage.getItem(CLAVE_PROM)) || 6;
  if (vista.firstElementChild) vista.classList.add('recargando');

  const [m, a] = await Promise.all([api.get(`/mes/${periodo}`), api.get(`/analisis/${periodo}?meses=13`)]);
  vista.classList.remove('recargando');

  const t = m.totales;
  const serie = a.serie;
  const validos = serie.map((s) => s.con_datos);
  const actual = serie.at(-1);
  const prom = (campo) => promedio(serie.map((s) => s[campo]), validos, nProm);
  const doce = (arr) => arr.slice(-12);

  const cuentas = datos.cuentas.filter((c) => !c.archivada);
  const plataCuentas = cuentas.filter((c) => c.moneda === 'ARS').reduce((s, c) => s + c.saldo, 0);
  const deudaTarjetas = a.deuda.reduce((s, d) => s + d.resta, 0);
  const egresos = t.a_pagar + t.gastos_dia;
  const ahorro = t.ingresos ? t.disponible / t.ingresos : null;
  const avance = t.a_pagar ? t.pagado / t.a_pagar : 0;
  const pendientes = m.pagos.filter((p) => p.estado === 'pendiente');
  const pagados = m.pagos.filter((p) => p.estado === 'pagado');

  // Categorías: este mes, promedio, diferencia y tendencia.
  const filasCat = a.categorias.map((c) => ({
    ...c,
    actual: c.valores.at(-1),
    prom: promedio(c.valores, validos, nProm),
    sub: c.sub.map((s) => ({ ...s, actual: s.valores.at(-1), prom: promedio(s.valores, validos, nProm) })),
  })).filter((c) => c.actual || c.prom).sort((x, y) => (y.actual - x.actual) || ((y.prom || 0) - (x.prom || 0)));
  const maxCat = Math.max(1, ...filasCat.flatMap((c) => [c.actual, c.prom || 0]));
  const totalCatActual = filasCat.reduce((s, c) => s + c.actual, 0);
  const totalCatProm = filasCat.reduce((s, c) => s + (c.prom || 0), 0);
  const conPromedio = validos.slice(0, -1).filter(Boolean).length;

  const ancho = Math.max(320, vista.clientWidth);
  const anchoGrande = Math.round(ancho * 0.64) - 40;
  const anchoMedio = Math.round(ancho * 0.5) - 48;

  // Desde el primer mes con datos (mínimo 6 meses a la vista, máximo 12).
  const primero = doce(serie).findIndex((s) => s.con_datos);
  const serie12 = doce(serie).slice(primero < 0 ? 6 : Math.min(primero, 6));
  const graficoEvolucion = columnasAgrupadas({
    ancho: anchoGrande,
    series: [{ clave: 'ingresos', nombre: 'Ingresos', color: S.s1 }, { clave: 'egresos', nombre: 'Gastos', color: S.s2 }],
    datos: serie12.map((s) => ({
      periodo: s.periodo,
      vacio: !s.con_datos,
      valores: { ingresos: s.ingresos, egresos: s.egresos },
      extra: s.con_datos ? [[s.queda >= 0 ? 'Sobró' : 'Faltó', plata(s.queda)], ['Ahorro', s.ingresos ? pct(s.queda / s.ingresos).replace('+', '') : '—']] : [['Sin datos', '—']],
    })),
    actual: periodo,
  });

  const graficoCompromisos = columnasApiladas({
    ancho: anchoMedio,
    series: [{ clave: 'fijos', nombre: 'Fijos', color: S.s1 }, { clave: 'creditos', nombre: 'Créditos y cuotas', color: S.s3 }, { clave: 'tarjetas', nombre: 'Tarjetas', color: S.s2 }],
    datos: a.compromisos.map((c) => ({
      periodo: c.periodo,
      valores: { fijos: c.fijos, creditos: c.creditos, tarjetas: c.tarjetas },
      detalle: { tarjetas: c.por_tarjeta.map((x) => [x.nombre, plata(x.monto)]) },
    })),
  });

  vista.innerHTML = html`
    <div class="tablero">
      <header class="tb-filtros">
        <div class="selector-mes compacto">
          <a href="#/mes/${sumarMeses(periodo, -1)}" class="btn-icono" aria-label="Mes anterior">${icono('izq')}</a>
          <h1>${capital(mesLargo(periodo))}</h1>
          <a href="#/mes/${sumarMeses(periodo, 1)}" class="btn-icono" aria-label="Mes siguiente">${icono('der')}</a>
          ${periodo !== periodoActual() ? html`<a class="btn btn-chico" href="#/mes">Ir a este mes</a>` : ''}
        </div>
        <div class="chips" role="group" aria-label="Promedio de los últimos meses">
          <span class="chips-rotulo">Promedio de</span>
          ${[3, 6, 12].map((n) => html`<button type="button" class="chip" data-prom="${n}" aria-pressed="${n === nProm}">${n} meses</button>`)}
        </div>
      </header>

      <section class="tb-kpis">
        <div class="kpi heroe">
          <p class="rotulo">${periodo < periodoActual() ? 'Sobró en el mes' : 'Queda este mes'}</p>
          <p class="cifra ${t.disponible < 0 ? 'neg' : ''}">${plata(t.disponible)}</p>
          <p class="kpi-pie">${ahorro != null ? html`Ahorro ${Math.round(ahorro * 100)}% de lo que entró` : 'Todavía no hay ingresos cargados'}</p>
        </div>
        <div class="kpi"><p class="rotulo">Entró</p><p class="kpi-valor">${plata(t.ingresos)}</p>${delta(t.ingresos, prom('ingresos'), true)}</div>
        <div class="kpi"><p class="rotulo">Salió (pagos + gastos)</p><p class="kpi-valor">${plata(egresos)}</p>${delta(egresos, prom('egresos'), false)}</div>
        <div class="kpi"><p class="rotulo">Pagos del mes</p><p class="kpi-valor">${plata(t.pagado)}</p><span class="delta">pagado de ${plata(t.a_pagar)}</span>
          <div class="medidor" role="meter" aria-valuenow="${Math.round(avance * 100)}" aria-valuemin="0" aria-valuemax="100" aria-label="Pagado"><span style="width:${avance * 100}%"></span></div>
          <span class="delta">${pendientes.length} pendientes · falta ${plata(t.pendiente)}</span></div>
        <div class="kpi"><p class="rotulo">Plata en cuentas</p><p class="kpi-valor">${plata(plataCuentas)}</p><span class="delta">${cuentas.length} cuentas activas</span></div>
        <div class="kpi"><p class="rotulo">Cuotas de tarjeta por pagar</p><p class="kpi-valor">${plata(deudaTarjetas)}</p><span class="delta">después de este mes</span></div>
      </section>

      <section class="tb-panel tb-evolucion">
        <div class="tb-cab"><h2>Ingresos y gastos, últimos ${serie12.length} meses</h2>
          <div class="leyenda"><span><i style="background:${S.s1}"></i>Ingresos</span><span><i style="background:${S.s2}"></i>Gastos (pagos del mes + gastos del día)</span></div></div>
        ${graficoEvolucion}
        <details class="tabla-datos"><summary>Ver tabla</summary>
          <table class="tabla"><thead><tr><th>Mes</th><th>Ingresos</th><th>Pagos</th><th>Gastos del día</th><th>Quedó</th></tr></thead>
          <tbody>${serie12.filter((s) => s.con_datos).map((s) => html`<tr><th scope="row">${capital(mesLargo(s.periodo))}</th>
            <td>${plata(s.ingresos)}</td><td>${plata(s.pagos)}</td><td>${plata(s.gastos_dia)}</td><td>${plata(s.queda)}</td></tr>`)}</tbody></table>
        </details>
      </section>

      <section class="tb-panel tb-pagos">
        <div class="tb-cab"><h2>Pagos del mes</h2><button type="button" class="btn btn-chico" id="nuevoPago">Agregar</button></div>
        ${m.pagos.length ? '' : html`<p class="vacio">No hay pagos. Cargá los fijos en <a href="#/ajustes/fijos">Ajustes → Pagos de todos los meses</a>.</p>`}
        <ul class="lista compacta">${pendientes.map(filaPago)}</ul>
        ${pagados.length ? html`<details class="pagados"><summary>${pagados.length} pagados · ${plata(t.pagado)}</summary><ul class="lista compacta">${pagados.map(filaPago)}</ul></details>` : ''}
      </section>

      <section class="tb-panel tb-categorias">
        <div class="tb-cab"><h2>Consumo por categoría</h2>
          <p class="nota chica">${conPromedio ? `Promedio de ${Math.min(nProm, conPromedio)} ${Math.min(nProm, conPromedio) === 1 ? 'mes anterior' : 'meses anteriores'} con datos.` : 'El promedio aparece cuando haya meses anteriores cargados.'} La marca vertical es el promedio.</p></div>
        ${filasCat.length ? html`<table class="tabla tabla-cat">
          <thead><tr><th>Categoría</th><th>Este mes</th><th>Promedio</th><th>Diferencia</th><th class="col-graf">Este mes vs. promedio</th><th class="col-graf">12 meses</th></tr></thead>
          <tbody>
            ${filasCat.map((c) => html`
              <tr class="fila-cat" ${c.sub.length ? html`data-abrir="${c.id ?? 0}" tabindex="0" aria-expanded="false"` : ''}>
                <th scope="row">${marca(c.color)}${c.nombre}${c.sub.length ? html` <span class="flecha">${icono('der')}</span>` : ''}</th>
                <td>${plata(c.actual)}</td>
                <td>${c.prom != null ? plata(Math.round(c.prom)) : '—'}</td>
                <td>${difCelda(c.actual, c.prom)}</td>
                <td class="col-graf">${barraVsPromedio(c.actual, c.prom || 0, maxCat)}</td>
                <td class="col-graf">${minigrafico(doce(c.valores), { validos: doce(validos) })}</td>
              </tr>
              ${c.sub.filter((s) => s.actual || s.prom).sort((x, y) => y.actual - x.actual).map((s) => html`
                <tr class="fila-sub" data-de="${c.id ?? 0}" hidden>
                  <th scope="row">${s.nombre}</th>
                  <td>${plata(s.actual)}</td>
                  <td>${s.prom != null ? plata(Math.round(s.prom)) : '—'}</td>
                  <td>${difCelda(s.actual, s.prom)}</td>
                  <td class="col-graf">${barraVsPromedio(s.actual, s.prom || 0, maxCat)}</td>
                  <td class="col-graf">${minigrafico(doce(s.valores), { validos: doce(validos) })}</td>
                </tr>`)}`)}
          </tbody>
          <tfoot><tr><th scope="row">Total</th><td>${plata(totalCatActual)}</td><td>${conPromedio ? plata(Math.round(totalCatProm)) : '—'}</td><td>${difCelda(totalCatActual, conPromedio ? totalCatProm : null)}</td><td></td><td></td></tr></tfoot>
        </table>` : html`<p class="vacio">Todavía no hay consumos este mes.</p>`}
      </section>

      <aside class="tb-lateral">
        <section class="tb-panel">
          <div class="tb-cab"><h2>Por persona</h2></div>
          <table class="tabla"><thead><tr><th></th><th>Entró</th><th>Pagó</th><th>Tarjetas</th></tr></thead>
            <tbody>${m.por_persona.map((p) => html`<tr><th scope="row">${p.nombre}</th><td>${plata(p.ingresos)}</td><td>${plata(p.pago)}</td><td>${plata(p.tarjetas)}</td></tr>`)}</tbody></table>
        </section>
        <section class="tb-panel">
          <div class="tb-cab"><h2>Cuentas</h2><a class="btn btn-chico" href="#/cuentas">Ver</a></div>
          <ul class="lista compacta">${cuentas.map((c) => html`<li><a class="fila" href="#/movimientos/${periodo}?cuenta=${c.id}">
            <span class="fila-texto"><span class="fila-titulo">${c.nombre}</span><span class="fila-sub">${c.titular_nombre || ''}</span></span>
            <span class="importe ${c.saldo < 0 ? 'neg' : ''}">${plata(c.saldo, { moneda: c.moneda })}</span></a></li>`)}</ul>
        </section>
      </aside>

      <section class="tb-panel tb-compromisos">
        <div class="tb-cab"><h2>Lo que ya está comprometido, próximos 6 meses</h2>
          <div class="leyenda"><span><i style="background:${S.s1}"></i>Fijos</span><span><i style="background:${S.s3}"></i>Créditos y cuotas</span><span><i style="background:${S.s2}"></i>Tarjetas</span></div></div>
        ${graficoCompromisos}
        <details class="tabla-datos"><summary>Ver tabla</summary>
          <table class="tabla"><thead><tr><th>Mes</th><th>Fijos</th><th>Créditos</th><th>Tarjetas</th><th>Total</th></tr></thead>
          <tbody>${a.compromisos.map((c) => html`<tr><th scope="row">${capital(mesLargo(c.periodo))}</th><td>${plata(c.fijos)}</td><td>${plata(c.creditos)}</td><td>${plata(c.tarjetas)}</td><td>${plata(c.fijos + c.creditos + c.tarjetas)}</td></tr>`)}</tbody></table>
        </details>
      </section>

      <section class="tb-panel tb-mayores">
        <div class="tb-cab"><h2>Los gastos más grandes de ${nombreMes(periodo)}</h2></div>
        ${a.mayores.length ? html`<ol class="lista compacta mayores">${a.mayores.map((g) => html`<li><div class="fila estatica">
          <span class="fila-texto"><span class="fila-titulo">${g.descripcion}</span>
          <span class="fila-sub">${g.categoria && g.categoria !== g.descripcion ? html`${marca(g.color)}${g.categoria} · ` : ''}${g.tipo === 'pago' ? 'pago del mes' : g.tipo === 'tarjeta' ? `tarjeta${g.cuotas > 1 ? `, ${g.cuotas} cuotas` : ''}` : 'gasto del día'}</span></span>
          <span class="importe">${plata(g.monto)}</span></div></li>`)}</ol>` : html`<p class="vacio">Nada cargado este mes.</p>`}
        ${a.deuda.some((d) => d.resta) ? html`<h3 class="subtitulo">Cuotas que quedan por tarjeta</h3>
          <ul class="lista compacta">${a.deuda.filter((d) => d.resta).map((d) => html`<li><div class="fila estatica"><span class="fila-texto"><span class="fila-titulo">${d.nombre}</span></span><span class="importe">${plata(d.resta)}</span></div></li>`)}</ul>` : ''}
      </section>
    </div>`.s;

  conectarTooltips(vista);
  const recargar = () => vistaTablero(vista, periodo);
  $$('[data-prom]', vista).forEach((b) => b.addEventListener('click', () => { localStorage.setItem(CLAVE_PROM, b.dataset.prom); recargar(); }));
  $$('[data-abrir]', vista).forEach((fila) => {
    const alternar = () => {
      const abierta = fila.getAttribute('aria-expanded') === 'true';
      fila.setAttribute('aria-expanded', String(!abierta));
      $$(`[data-de="${fila.dataset.abrir}"]`, vista).forEach((s) => { s.hidden = abierta; });
    };
    fila.addEventListener('click', alternar);
    fila.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alternar(); } });
  });
  $$('[data-pago]', vista).forEach((el) => el.addEventListener('click', async () => {
    const p = m.pagos.find((x) => x.id === Number(el.dataset.pago));
    if (await (p.estado === 'pagado' ? hojaPagado(p) : hojaPagar(p))) { await datos.cargarHogar(); recargar(); }
  }));
  $('#nuevoPago', vista).addEventListener('click', async () => { if (await hojaNuevoPago(periodo)) recargar(); });
}

function difCelda(actual, prom) {
  if (prom == null || prom === 0) return html`<span class="delta">—</span>`;
  const d = (actual - prom) / prom;
  if (Math.abs(d) < 0.005) return html`<span class="delta">=</span>`;
  // Gastar menos que el promedio es lo bueno.
  return html`<span class="delta ${d < 0 ? 'mejor' : 'peor'}">${d > 0 ? '▲' : '▼'} ${pct(d)}</span>`;
}

// Re-dibujar si cambia el ancho de la ventana (los gráficos toman el ancho disponible).
// En el celular el alto cambia al hacer scroll; por eso se mira solo el ancho.
let timer;
let anchoPrevio = window.innerWidth;
window.addEventListener('resize', () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (window.innerWidth === anchoPrevio) return;
    anchoPrevio = window.innerWidth;
    const ruta = location.hash.replace(/^#\/?/, '');
    if (ruta === '' || ruta.startsWith('mes')) window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, 250);
});
