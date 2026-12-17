// Hoja para cargar (o editar) un gasto, un ingreso o una transferencia.
import { api, datos } from '../api.js';
import {
  html, $, $$, abrirHoja, conectarForm, aviso, confirmar, leerPlata, plataInput, hoy,
  opcionesCategorias, opcionesCuentas, sumarMeses, mesLargo, periodoActual,
} from '../ui.js';

const ULTIMO = 'gastos.ultimoMedio';

// Mes en que cae la primera cuota según el día de cierre de la tarjeta.
function primerPeriodo(fecha, diaCierre) {
  const saltos = diaCierre && Number(fecha.slice(8, 10)) > diaCierre ? 2 : 1;
  return sumarMeses(fecha.slice(0, 7), saltos);
}

function opcionesMedio(seleccion) {
  const tarjetas = datos.tarjetas.filter((t) => !t.archivada);
  return html`${opcionesCuentas(datos.cuentas, seleccion, { prefijo: 'c:' })}
    ${tarjetas.length ? html`<optgroup label="Tarjetas de crédito">
      ${tarjetas.map((t) => html`<option value="t:${t.id}" ${`t:${t.id}` === seleccion ? 'selected' : ''}>${t.nombre} · ${t.titular_nombre || ''}</option>`)}
    </optgroup>` : ''}`;
}

function medioPorDefecto() {
  const guardado = localStorage.getItem(ULTIMO);
  const existe = guardado && (guardado.startsWith('c:')
    ? datos.cuentas.some((c) => `c:${c.id}` === guardado && !c.archivada)
    : datos.tarjetas.some((t) => `t:${t.id}` === guardado && !t.archivada));
  if (existe) return guardado;
  const mia = datos.cuentas.find((c) => !c.archivada && c.titular_id === datos.yo.usuario.id);
  return mia ? `c:${mia.id}` : '';
}

/**
 * abrirCargar({ item, fecha }) — item es una fila de /actividad para editar.
 * Devuelve true si se guardó o borró algo.
 */
export async function abrirCargar({ item = null, fecha = null } = {}) {
  if (!datos.cuentas.filter((c) => !c.archivada).length && !datos.tarjetas.filter((t) => !t.archivada).length) {
    aviso('Primero creá una cuenta en la pestaña Cuentas', true);
    location.hash = '#/cuentas';
    return false;
  }
  const editando = !!item;
  let tipo = 'gasto';
  if (item?.clase === 'mov' && item.tipo === 'ingreso') tipo = 'ingreso';
  if (item?.clase === 'mov' && item.tipo === 'transferencia') tipo = 'transferencia';

  const medio = item ? (item.clase === 'compra' ? `t:${item.tarjeta_id}` : `c:${item.cuenta_id}`) : medioPorDefecto();
  const f = item?.fecha || fecha || hoy();
  const montoAbs = item ? Math.abs(item.monto) : null;

  const contenido = html`
    <form id="fc" class="form-cargar">
      ${editando ? '' : html`<div class="segmentos" role="tablist">
        ${[['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['transferencia', 'Transferencia']].map(([v, n]) =>
          html`<button type="button" role="tab" data-tipo="${v}" aria-selected="${v === tipo}">${n}</button>`)}
      </div>`}
      <label class="monto-grande">
        <span>Monto</span>
        <input name="monto" inputmode="decimal" autocomplete="off" required placeholder="0" value="${plataInput(montoAbs)}" autofocus>
      </label>
      <label data-solo="gasto ingreso">Descripción
        <input name="descripcion" maxlength="120" placeholder="Ej: súper, nafta, sueldo" value="${item?.descripcion || ''}">
      </label>
      <label data-solo="gasto">Categoría
        <select name="categoria_id">${opcionesCategorias(datos.categorias, item?.categoria_id)}</select>
      </label>
      <label data-solo="gasto">Pagado con
        <select name="medio" required>${opcionesMedio(medio)}</select>
      </label>
      <div class="fila-2" data-solo="cuotas">
        <label>Cuotas
          <select name="cuotas">${[1, 2, 3, 4, 5, 6, 9, 10, 12, 18, 24].map((n) =>
            html`<option value="${n}" ${n === (item?.cuotas || 1) ? 'selected' : ''}>${n === 1 ? '1 pago' : `${n} cuotas`}</option>`)}</select>
        </label>
        <label>Primera cuota en
          <select name="primer_periodo"></select>
        </label>
      </div>
      <label data-solo="ingreso">Entra a la cuenta
        <select name="cuenta_ingreso">${opcionesCuentas(datos.cuentas, item?.cuenta_id ?? medio.replace(/^c:/, ''))}</select>
      </label>
      <label data-solo="transferencia">Desde
        <select name="desde_id">${opcionesCuentas(datos.cuentas, medio.replace(/^c:/, ''))}</select>
      </label>
      <label data-solo="transferencia">Hacia
        <select name="hacia_id">${opcionesCuentas(datos.cuentas, null)}</select>
      </label>
      <label>Fecha <input name="fecha" type="date" required value="${f}"></label>
      <p class="nota chica" data-solo="cuotas" id="notaCuotas"></p>
      <p class="error" role="alert"></p>
      <div class="acciones">
        ${editando ? html`<button type="button" class="btn btn-peligro" id="borrar">Borrar</button>` : ''}
        <button type="submit" class="btn btn-primario">${editando ? 'Guardar' : 'Cargar'}</button>
      </div>
    </form>`;

  return abrirHoja(editando ? 'Editar' : 'Cargar', contenido, (d, cerrar) => {
    const form = $('#fc', d);
    const medioSel = form.elements.medio;

    function tarjetaElegida() {
      const v = medioSel.value;
      return v.startsWith('t:') ? datos.tarjetas.find((t) => `t:${t.id}` === v) : null;
    }

    function actualizar() {
      const t = tarjetaElegida();
      const visibles = new Set([tipo]);
      if (tipo === 'gasto' && t) visibles.add('cuotas');
      $$('[data-solo]', form).forEach((el) => {
        const ok = el.dataset.solo.split(' ').some((s) => visibles.has(s));
        el.hidden = !ok;
        $$('input, select', el).forEach((i) => { i.disabled = !ok; });
      });
      if (t) {
        const sugerido = item?.primer_periodo && medioSel.value === medio ? item.primer_periodo : primerPeriodo(form.elements.fecha.value || hoy(), t.dia_cierre);
        const sel = form.elements.primer_periodo;
        const opciones = [-1, 0, 1, 2, 3].map((n) => sumarMeses(form.elements.fecha.value.slice(0, 7) || periodoActual(), n));
        if (!opciones.includes(sugerido)) opciones.push(sugerido);
        sel.innerHTML = html`${opciones.map((p) => html`<option value="${p}" ${p === sugerido ? 'selected' : ''}>${mesLargo(p)}</option>`)}`.s;
        const n = Number(form.elements.cuotas.value);
        const monto = leerPlata(form.elements.monto.value);
        $('#notaCuotas', form).textContent = monto && n > 1
          ? `${n} cuotas de ${(monto / n / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })} en el resumen de ${t.nombre}. No sale de ninguna cuenta ahora.`
          : `Va al resumen de ${t.nombre}. No sale de ninguna cuenta ahora.`;
      }
    }

    $$('[data-tipo]', form).forEach((b) => b.addEventListener('click', () => {
      tipo = b.dataset.tipo;
      $$('[data-tipo]', form).forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      actualizar();
    }));
    ['change', 'input'].forEach((ev) => form.addEventListener(ev, (e) => {
      if (['medio', 'fecha', 'cuotas', 'monto'].includes(e.target.name)) actualizar();
    }));
    actualizar();

    $('#borrar', form)?.addEventListener('click', async () => {
      if (!(await confirmar('¿Borrar este movimiento?', { si: 'Borrar', peligro: true, detalle: item.transferencia_id ? 'Se borran los dos lados de la transferencia.' : '' }))) return;
      try {
        await api.del(item.clase === 'compra' ? `/compras/${item.id}` : `/movimientos/${item.id}`);
        aviso('Borrado');
        cerrar(true);
      } catch (e) { aviso(e.message, true); }
    });

    conectarForm(form, async (v) => {
      const monto = leerPlata(v.monto);
      if (!monto) throw new Error('Poné un monto válido (ej: 25000 o 25.000,50)');
      if (tipo === 'transferencia') {
        await api.post('/transferencias', { desde_id: v.desde_id, hacia_id: v.hacia_id, monto, fecha: v.fecha });
      } else if (tipo === 'ingreso') {
        const body = { tipo: 'ingreso', cuenta_id: v.cuenta_ingreso, monto, fecha: v.fecha, descripcion: v.descripcion || 'Ingreso' };
        if (editando) await api.put(`/movimientos/${item.id}`, body); else await api.post('/movimientos', body);
      } else {
        if (!v.medio) throw new Error('Elegí con qué se pagó');
        const descripcion = v.descripcion || datos.categorias.find((c) => String(c.id) === v.categoria_id)?.nombre || 'Gasto';
        const [clase, id] = v.medio.split(':');
        if (clase === 't') {
          const body = { tarjeta_id: id, monto, fecha: v.fecha, descripcion, categoria_id: v.categoria_id || null, cuotas: v.cuotas, primer_periodo: v.primer_periodo };
          if (editando && item.clase === 'compra') await api.put(`/compras/${item.id}`, body);
          else {
            if (editando) await api.del(`/movimientos/${item.id}`);
            await api.post('/compras', body);
          }
        } else {
          const body = { tipo: 'gasto', cuenta_id: id, monto, fecha: v.fecha, descripcion, categoria_id: v.categoria_id || null };
          if (editando && item.clase === 'mov') await api.put(`/movimientos/${item.id}`, body);
          else {
            if (editando) await api.del(`/compras/${item.id}`);
            await api.post('/movimientos', body);
          }
        }
        localStorage.setItem(ULTIMO, v.medio);
      }
      aviso(editando ? 'Guardado' : 'Cargado');
      cerrar(true);
    });
  });
}
