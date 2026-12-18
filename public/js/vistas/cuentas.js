// Cuentas y tarjetas del hogar, agrupadas por titular.
import { api, datos } from '../api.js';
import { abrirCargar } from './cargar.js';
import { mesLargo, html, $, $$, plata, leerPlata, plataInput, abrirHoja, conectarForm, aviso, confirmar, opcionesMiembros, periodoActual } from '../ui.js';

const TIPOS = { banco: 'Banco', billetera: 'Billetera virtual', efectivo: 'Efectivo', otro: 'Otro' };

export async function vistaCuentas(vista) {
  const cuentas = datos.cuentas.filter((c) => !c.archivada);
  const tarjetas = datos.tarjetas.filter((t) => !t.archivada);
  const archivadas = datos.cuentas.filter((c) => c.archivada).length + datos.tarjetas.filter((t) => t.archivada).length;
  const totalARS = cuentas.filter((c) => c.moneda === 'ARS').reduce((s, c) => s + c.saldo, 0);
  const totalUSD = cuentas.filter((c) => c.moneda === 'USD').reduce((s, c) => s + c.saldo, 0);

  const grupos = datos.yo.miembros.map((m) => ({
    ...m,
    cuentas: cuentas.filter((c) => c.titular_id === m.id),
    tarjetas: tarjetas.filter((t) => t.titular_id === m.id),
  }));
  const huerfanas = { nombre: 'Sin titular', cuentas: cuentas.filter((c) => !grupos.some((g) => g.id === c.titular_id)), tarjetas: tarjetas.filter((t) => !grupos.some((g) => g.id === t.titular_id)) };
  if (huerfanas.cuentas.length || huerfanas.tarjetas.length) grupos.push(huerfanas);

  vista.innerHTML = html`
    <section class="cabecera-mes">
      <p class="rotulo">Plata en cuentas</p>
      <p class="cifra ${totalARS < 0 ? 'neg' : ''}">${plata(totalARS)}</p>
      ${totalUSD ? html`<p class="nota">y ${plata(totalUSD, { moneda: 'USD' })}</p>` : ''}
      <div class="acciones izq">
        <button type="button" class="btn" id="nuevaCuenta">Nueva cuenta</button>
        <button type="button" class="btn" id="nuevaTarjeta">Nueva tarjeta</button>
      </div>
    </section>
    ${!cuentas.length ? html`<p class="vacio">Empezá creando las cuentas de donde sale la plata: la caja de ahorro de cada uno, Mercado Pago, el efectivo.</p>` : ''}
    ${grupos.filter((g) => g.cuentas.length || g.tarjetas.length).map((g) => html`
      <section>
        <div class="titulo-seccion"><h2>${g.nombre}</h2>
          <span class="importe">${plata(g.cuentas.filter((c) => c.moneda === 'ARS').reduce((s, c) => s + c.saldo, 0))}</span></div>
        <ul class="lista">
          ${g.cuentas.map((c) => html`<li><button type="button" class="fila" data-cuenta="${c.id}">
            <span class="fila-texto"><span class="fila-titulo">${c.nombre}</span><span class="fila-sub">${TIPOS[c.tipo]}${c.moneda === 'USD' ? ' · dólares' : ''}</span></span>
            <span class="importe ${c.saldo < 0 ? 'neg' : ''}">${plata(c.saldo, { moneda: c.moneda })}</span>
          </button></li>`)}
          ${g.tarjetas.map((t) => html`<li><button type="button" class="fila" data-tarjeta="${t.id}">
            <span class="fila-texto"><span class="fila-titulo">${t.nombre} <span class="etiqueta">${t.duenio ? `de ${t.duenio}` : 'crédito'}</span></span>
              <span class="fila-sub">Próximo ${plata(t.proximo_resumen)}${t.cuotas_futuras ? html` · después quedan ${plata(t.cuotas_futuras - t.proximo_resumen)}` : ''}</span></span>
            <span class="importe-doble"><span class="importe">${plata(t.resumen_actual)}</span><span class="fila-sub">este mes</span></span>
          </button></li>`)}
        </ul>
      </section>`)}
    ${archivadas ? html`<p class="nota chica">${archivadas} archivadas (no aparecen al cargar).</p>` : ''}
  `.s;

  const recargar = async () => { await datos.cargarHogar(); vistaCuentas(vista); };
  $('#nuevaCuenta', vista).addEventListener('click', async () => { if (await hojaCuenta()) recargar(); });
  $('#nuevaTarjeta', vista).addEventListener('click', async () => { if (await hojaTarjeta()) recargar(); });
  $$('[data-cuenta]', vista).forEach((el) => el.addEventListener('click', async () => {
    if (await hojaCuenta(datos.cuentas.find((c) => c.id === Number(el.dataset.cuenta)))) recargar();
  }));
  $$('[data-tarjeta]', vista).forEach((el) => el.addEventListener('click', async () => {
    if (await hojaTarjeta(datos.tarjetas.find((t) => t.id === Number(el.dataset.tarjeta)))) recargar();
  }));
}

function hojaCuenta(c = null) {
  return abrirHoja(c ? c.nombre : 'Nueva cuenta', html`
    <form id="fc">
      <label>Nombre <input name="nombre" required maxlength="60" value="${c?.nombre || ''}" placeholder="Ej: Macro, Mercado Pago, Efectivo" ${c ? '' : 'autofocus'}></label>
      <div class="fila-2">
        <label>Tipo <select name="tipo">${Object.entries(TIPOS).map(([v, n]) => html`<option value="${v}" ${v === (c?.tipo || 'banco') ? 'selected' : ''}>${n}</option>`)}</select></label>
        <label>Moneda <select name="moneda">${['ARS', 'USD'].map((m) => html`<option ${m === (c?.moneda || 'ARS') ? 'selected' : ''}>${m}</option>`)}</select></label>
      </div>
      <label>De quién es <select name="titular_id" required>${opcionesMiembros(datos.yo.miembros, c?.titular_id ?? datos.yo.usuario.id, { vacio: '—' })}</select></label>
      ${c ? html`
        <label class="monto-grande"><span>Saldo real hoy</span><input name="saldo" inputmode="decimal" value="${plataInput(c.saldo)}"></label>
        <p class="nota chica">Si el saldo no coincide con el banco, poné el real y se registra un ajuste por la diferencia.</p>
        <p><a href="#/movimientos/${periodoActual()}?cuenta=${c.id}" data-ver>Ver movimientos de esta cuenta</a></p>`
      : html`<label class="monto-grande"><span>Saldo actual</span><input name="saldo" inputmode="decimal" placeholder="0"></label>`}
      <p class="error" role="alert"></p>
      <div class="acciones">
        ${c ? html`<button type="button" class="btn btn-peligro" id="borrar">Borrar</button>` : ''}
        <button type="submit" class="btn btn-primario">Guardar</button>
      </div>
    </form>`, (d, cerrar) => {
    $('[data-ver]', d)?.addEventListener('click', () => cerrar(false));
    conectarForm($('#fc', d), async (v) => {
      let saldo = 0;
      if (v.saldo.trim()) {
        const negativo = /^[-−]/.test(v.saldo.trim());
        const abs = leerPlata(v.saldo.trim().replace(/^[-−]/, ''));
        if (abs == null) throw new Error('El saldo no es válido');
        saldo = negativo ? -abs : abs;
      }
      const body = { nombre: v.nombre, tipo: v.tipo, moneda: v.moneda, titular_id: v.titular_id };
      if (c) {
        await api.put(`/cuentas/${c.id}`, body);
        if (v.saldo !== '' && saldo !== c.saldo) await api.post(`/cuentas/${c.id}/ajustar`, { saldo });
      } else {
        await api.post('/cuentas', { ...body, saldo_inicial: saldo || 0 });
      }
      aviso('Guardado');
      cerrar(true);
    });
    $('#borrar', d)?.addEventListener('click', async () => {
      if (!(await confirmar(`¿Borrar ${c.nombre}?`, { si: 'Borrar', peligro: true, detalle: 'Si tiene movimientos, se archiva: deja de aparecer pero la historia queda.' }))) return;
      const r = await api.del(`/cuentas/${c.id}`);
      aviso(r.archivada ? 'Archivada' : 'Borrada');
      cerrar(true);
    });
  });
}

async function hojaTarjeta(t = null) {
  const compras = t ? await api.get(`/tarjetas/${t.id}/compras`) : [];
  const enCurso = compras.filter((c) => c.estado !== 'terminada');
  const terminadas = compras.length - enCurso.length;
  const filaCompra = (c) => html`<li><button type="button" class="fila" data-compra="${c.id}">
    <span class="fila-texto"><span class="fila-titulo">${c.descripcion}${c.cuotas > 1 ? html` <span class="cuota">${c.estado === 'por_empezar' ? `0/${c.cuotas}` : `${c.cuota_actual}/${c.cuotas}`}</span>` : ''}</span>
      <span class="fila-sub">${c.estado === 'por_empezar' ? `empieza en ${mesLargo(c.primer_periodo)}` : (c.cuotas > 1 ? `termina en ${mesLargo(c.ultimo_periodo)}` : `en el resumen de ${mesLargo(c.primer_periodo)}`)}</span></span>
    <span class="importe">${plata(c.cuota_monto)}</span>
  </button></li>`;
  return abrirHoja(t ? t.nombre : 'Nueva tarjeta de crédito', html`
    ${t ? html`<section class="en-hoja">
      <div class="titulo-seccion"><h2>Cuotas en curso</h2><span class="importe">${plata(t.resumen_actual)} este mes</span></div>
      ${enCurso.length ? html`<ul class="lista">${enCurso.map(filaCompra)}</ul>` : html`<p class="vacio">No hay compras en cuotas.</p>`}
      ${terminadas ? html`<p class="nota chica">${terminadas} compras ya terminadas.</p>` : ''}
      <button type="button" class="btn btn-chico" id="nuevaCompra">Agregar compra</button>
    </section>
    <div class="titulo-seccion"><h2>Datos de la tarjeta</h2></div>` : ''}
    <form id="ft">
      <label>Nombre <input name="nombre" required maxlength="60" value="${t?.nombre || ''}" placeholder="Ej: Visa Macro" ${t ? '' : 'autofocus'}></label>
      <label>De quién es la tarjeta
        <select name="de_quien">
          ${datos.yo.miembros.map((m) => html`<option value="m:${m.id}" ${!t?.duenio && (t?.titular_id ?? datos.yo.usuario.id) === m.id ? 'selected' : ''}>${m.nombre}</option>`)}
          <option value="otra" ${t?.duenio ? 'selected' : ''}>Otra persona (no es del hogar)</option>
        </select>
      </label>
      <label data-otra>Nombre de la persona <input name="duenio" maxlength="60" value="${t?.duenio || ''}" placeholder="Ej: Lucas, mi hermano"></label>
      <label data-otra>Quién le paga las cuotas
        <select name="titular_id">${opcionesMiembros(datos.yo.miembros, t?.titular_id ?? datos.yo.usuario.id, { vacio: '—' })}</select>
      </label>
      <p class="nota chica" data-otra>Cada mes vas a ver un solo pago con el total de las cuotas, y lo pagás desde una cuenta de quien elijas acá.</p>
      <label>Día de cierre (opcional)
        <input name="dia_cierre" type="number" min="1" max="31" inputmode="numeric" value="${t?.dia_cierre || ''}" placeholder="Ej: 25">
      </label>
      <p class="nota chica">Con el día de cierre la app sabe en qué resumen cae cada compra. Sin él, toda compra va al resumen del mes siguiente.
      ${t ? '' : html`Cada mes aparece el pago del resumen en la lista del mes, con la suma de las cuotas.<br><br>
      También sirve para una tarjeta prestada: si alguien te compró cosas en cuotas con su tarjeta y le devolvés la plata, creá “Tarjeta de …” y cargá ahí cada compra. Cada mes vas a ver un solo pago con qué cuota va de cada cosa.`}</p>
      <p class="error" role="alert"></p>
      <div class="acciones">
        ${t ? html`<button type="button" class="btn btn-peligro" id="borrar">Borrar</button>` : ''}
        <button type="submit" class="btn btn-primario">Guardar</button>
      </div>
    </form>`, (d, cerrar) => {
    $('#nuevaCompra', d)?.addEventListener('click', async () => {
      localStorage.setItem('gastos.ultimoMedio', `t:${t.id}`);
      cerrar(await abrirCargar());
    });
    $$('[data-compra]', d).forEach((b) => b.addEventListener('click', async () => {
      const c = compras.find((x) => x.id === Number(b.dataset.compra));
      cerrar(await abrirCargar({ item: { ...c, clase: 'compra', monto: -c.monto } }));
    }));
    const form = $('#ft', d);
    const otra = () => {
      const esOtra = form.elements.de_quien.value === 'otra';
      $$('[data-otra]', form).forEach((el) => { el.hidden = !esOtra; });
      form.elements.duenio.required = esOtra;
    };
    form.elements.de_quien.addEventListener('change', otra);
    otra();
    conectarForm(form, async (v) => {
      const esOtra = v.de_quien === 'otra';
      const body = {
        nombre: v.nombre,
        dia_cierre: v.dia_cierre || null,
        duenio: esOtra ? v.duenio : null,
        titular_id: esOtra ? v.titular_id : v.de_quien.slice(2),
      };
      if (t) await api.put(`/tarjetas/${t.id}`, body); else await api.post('/tarjetas', body);
      aviso('Guardado');
      cerrar(true);
    });
    $('#borrar', d)?.addEventListener('click', async () => {
      if (!(await confirmar(`¿Borrar ${t.nombre}?`, { si: 'Borrar', peligro: true, detalle: 'Si tiene compras, se archiva y deja de generar el pago del resumen.' }))) return;
      const r = await api.del(`/tarjetas/${t.id}`);
      aviso(r.archivada ? 'Archivada' : 'Borrada');
      cerrar(true);
    });
  });
}
