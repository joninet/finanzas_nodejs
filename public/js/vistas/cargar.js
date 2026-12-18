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
      ${tarjetas.map((t) => html`<option value="t:${t.id}" ${`t:${t.id}` === seleccion ? 'selected' : ''}>${t.nombre} · ${t.duenio ? `de ${t.duenio}, paga ${t.titular_nombre || '—'}` : (t.titular_nombre || '')}</option>`)}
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
          <input name="cuotas" type="number" min="1" max="72" inputmode="numeric" required value="${item?.cuotas || 1}">
        </label>
        <label>Primera cuota en
          <select name="primer_periodo"></select>
        </label>
      </div>
      <label class="check" data-solo="multi"><input type="checkbox" name="por_cuota"> El monto que puse es el de cada cuota</label>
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

    // Si la persona elige a mano el mes de la primera cuota (algo que ya venía pagando), no se recalcula.
    let primerManual = !!item?.primer_periodo;
    let fechaTocada = editando;

    function actualizar() {
      const t = tarjetaElegida();
      const n = Math.max(1, Number(form.elements.cuotas.value) || 1);
      const visibles = new Set([tipo]);
      if (tipo === 'gasto' && t) visibles.add('cuotas');
      if (tipo === 'gasto' && t && n > 1) visibles.add('multi');
      $$('[data-solo]', form).forEach((el) => {
        const ok = el.dataset.solo.split(' ').some((x) => visibles.has(x));
        el.hidden = !ok;
        $$('input, select', el).forEach((i) => { i.disabled = !ok; });
      });
      if (!t) return;

      const sel = form.elements.primer_periodo;
      const fecha = form.elements.fecha.value || hoy();
      const automatico = primerPeriodo(fecha, t.dia_cierre);
      const elegido = primerManual ? (sel.value || item?.primer_periodo || automatico) : automatico;
      // Opciones: hacia atrás tantas como cuotas (para lo que ya venías pagando) y unos meses adelante.
      const base = periodoActual();
      const opciones = [];
      for (let k = -Math.min(n - 1, 60); k <= 3; k++) opciones.push(sumarMeses(base, k));
      if (!opciones.includes(elegido)) opciones.push(elegido);
      opciones.sort();
      sel.innerHTML = html`${opciones.map((p) => html`<option value="${p}" ${p === elegido ? 'selected' : ''}>${mesLargo(p)}</option>`)}`.s;

      const monto = leerPlata(form.elements.monto.value);
      const porCuota = n > 1 && form.elements.por_cuota.checked;
      const valorCuota = monto ? (porCuota ? monto : monto / n) : null;
      const plataTxt = (c) => '$ ' + (c / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 });
      const idx = (p) => Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7));
      const va = idx(base) - idx(elegido) + 1;
      const fin = mesLargo(sumarMeses(elegido, n - 1));
      const partes = [];
      if (n > 1) {
        partes.push(`${n} cuotas${valorCuota ? ` de ${plataTxt(valorCuota)}` : ''}${porCuota && monto ? ` (total ${plataTxt(monto * n)})` : ''}.`);
        if (va >= 1 && va <= n) partes.push(`En ${mesLargo(base)} va la ${va}/${n}; termina en ${fin}.`);
        else if (va < 1) partes.push(`Empieza en ${mesLargo(elegido)} y termina en ${fin}.`);
        else partes.push(`Ya terminó en ${fin}.`);
      } else {
        partes.push(`Va en el resumen de ${mesLargo(elegido)}.`);
      }
      partes.push(`Se paga con el resumen de ${t.nombre}; no sale de ninguna cuenta ahora.`);
      $('#notaCuotas', form).textContent = partes.join(' ');
    }

    // Si es algo que ya venías pagando, la fecha de compra pasa a ser el mes anterior a la primera cuota.
    function elegirPrimer() {
      primerManual = true;
      const p = form.elements.primer_periodo.value;
      if (!fechaTocada && p < primerPeriodo(form.elements.fecha.value || hoy(), tarjetaElegida()?.dia_cierre)) {
        form.elements.fecha.value = `${sumarMeses(p, -1)}-01`;
      }
    }
    form.elements.fecha.addEventListener('input', () => { fechaTocada = true; });

    $$('[data-tipo]', form).forEach((b) => b.addEventListener('click', () => {
      tipo = b.dataset.tipo;
      $$('[data-tipo]', form).forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      actualizar();
    }));
    ['change', 'input'].forEach((ev) => form.addEventListener(ev, (e) => {
      if (e.target.name === 'primer_periodo') elegirPrimer();
      if (['medio', 'fecha', 'cuotas', 'monto', 'por_cuota', 'primer_periodo'].includes(e.target.name)) actualizar();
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
          const cuotas = Math.max(1, Number(v.cuotas) || 1);
          const total = v.por_cuota && cuotas > 1 ? monto * cuotas : monto;
          const body = { tarjeta_id: id, monto: total, fecha: v.fecha, descripcion, categoria_id: v.categoria_id || null, cuotas, primer_periodo: v.primer_periodo };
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
