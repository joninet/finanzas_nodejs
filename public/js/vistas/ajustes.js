// Ajustes: pagos de todos los meses, categorías, hogar y cuenta personal.
import { api, datos } from '../api.js';
import {
  html, $, $$, plata, leerPlata, plataInput, abrirHoja, conectarForm, aviso, confirmar,
  opcionesCategorias, opcionesMiembros, marca, mesLargo, periodoActual, sumarMeses, icono,
} from '../ui.js';

const SECCIONES = [
  ['fijos', 'Pagos de todos los meses', 'Alquiler, servicios, colegio, créditos en cuotas'],
  ['categorias', 'Categorías', 'Y subcategorías, por ejemplo una por hijo'],
  ['hogar', 'Hogar e invitaciones', 'Quiénes están y cómo sumar a alguien'],
  ['cuenta', 'Mi cuenta', 'Nombre, contraseña y salir'],
];

export async function vistaAjustes(vista, seccion) {
  if (seccion === 'fijos') return vistaFijos(vista);
  if (seccion === 'categorias') return vistaCategorias(vista);
  if (seccion === 'hogar') return vistaHogar(vista);
  if (seccion === 'cuenta') return vistaMiCuenta(vista);
  vista.innerHTML = html`
    <h1 class="titulo-vista">Ajustes</h1>
    <ul class="lista">${SECCIONES.map(([id, nombre, desc]) => html`<li>
      <a class="fila" href="#/ajustes/${id}">
        <span class="fila-texto"><span class="fila-titulo">${nombre}</span><span class="fila-sub">${desc}</span></span>
        ${icono('der')}
      </a></li>`)}
    </ul>`.s;
}

const volver = html`<a class="volver" href="#/ajustes">${icono('izq')} Ajustes</a>`;

// ── Pagos de todos los meses (obligaciones) ──────────────────
async function vistaFijos(vista) {
  const lista = await api.get('/obligaciones');
  const fijos = lista.filter((o) => o.tipo === 'fijo');
  const cuotas = lista.filter((o) => o.tipo === 'cuotas');
  const tarjetas = lista.filter((o) => o.tipo === 'tarjeta');
  const total = fijos.filter((o) => o.activa).reduce((s, o) => s + o.monto, 0);
  const actual = periodoActual();
  const restantes = (o) => o.cuotas - (Number(actual.slice(0, 4)) * 12 + Number(actual.slice(5, 7)) - (Number(o.desde.slice(0, 4)) * 12 + Number(o.desde.slice(5, 7))));

  const fila = (o) => html`<li><button type="button" class="fila ${o.activa ? '' : 'apagada'}" data-ob="${o.id}">
    <span class="fila-texto">
      <span class="fila-titulo">${o.nombre}${o.activa ? '' : html` <span class="etiqueta">pausado</span>`}</span>
      <span class="fila-sub">${o.categoria_nombre ? html`${marca(o.categoria_color)}${o.categoria_nombre}` : 'Sin categoría'}${o.responsable_nombre ? html` · le toca a ${o.responsable_nombre}` : ''}${o.tipo === 'cuotas' ? html` · ${o.cuotas} cuotas desde ${mesLargo(o.desde)}${restantes(o) > 0 ? html` (faltan ${Math.min(o.cuotas, restantes(o))})` : ' (terminado)'}` : ''}${o.tipo === 'fijo' && o.desde > actual ? html` · desde ${mesLargo(o.desde)}` : ''}${o.tipo === 'fijo' && o.hasta ? html` · hasta ${mesLargo(o.hasta)}` : ''}</span>
    </span>
    <span class="importe">${o.tipo === 'tarjeta' ? 'según cuotas' : plata(o.monto)}</span>
  </button></li>`;

  vista.innerHTML = html`
    ${volver}
    <h1 class="titulo-vista">Pagos de todos los meses</h1>
    <p class="nota">Lo que se carga acá aparece solo cada mes en la pantalla Mes, como pendiente. Si un mes viene distinto (la luz), se cambia ese mes y listo.</p>
    <div class="acciones izq">
      <button type="button" class="btn btn-primario" data-nuevo="fijo">Nuevo pago fijo</button>
      <button type="button" class="btn" data-nuevo="cuotas">Nuevo crédito en cuotas</button>
    </div>
    <section>
      <div class="titulo-seccion"><h2>Fijos</h2><span class="importe">${plata(total)} por mes</span></div>
      ${fijos.length ? html`<ul class="lista">${fijos.map(fila)}</ul>` : html`<p class="vacio">Ej: alquiler, luz, internet, colegio de cada hijo, universidad, seguros.</p>`}
    </section>
    <section>
      <div class="titulo-seccion"><h2>Créditos y cuotas</h2></div>
      ${cuotas.length ? html`<ul class="lista">${cuotas.map(fila)}</ul>` : html`<p class="vacio">Ej: crédito hipotecario, préstamos, un viaje en 5 cuotas.</p>`}
    </section>
    ${tarjetas.length ? html`<section>
      <div class="titulo-seccion"><h2>Resúmenes de tarjeta</h2></div>
      <ul class="lista">${tarjetas.map(fila)}</ul>
      <p class="nota chica">Se crean solos con cada tarjeta. El monto de cada mes es la suma de las cuotas que caen.</p>
    </section>` : ''}`.s;

  const recargar = () => vistaFijos(vista);
  $$('[data-nuevo]', vista).forEach((b) => b.addEventListener('click', async () => { if (await hojaObligacion({ tipo: b.dataset.nuevo })) recargar(); }));
  $$('[data-ob]', vista).forEach((b) => b.addEventListener('click', async () => {
    if (await hojaObligacion(lista.find((o) => o.id === Number(b.dataset.ob)))) recargar();
  }));
}

function hojaObligacion(o) {
  const existe = !!o.id;
  const esTarjeta = o.tipo === 'tarjeta';
  const esCuotas = o.tipo === 'cuotas';
  // Meses para elegir: para cuotas hacia atrás (créditos ya empezados), para fijos hacia adelante.
  const rango = esCuotas ? [-36, -24, -18, -12, -9, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3] : [-1, 0, 1, 2, 3, 4, 5, 6, 9, 12];
  const meses = rango.map((n) => sumarMeses(periodoActual(), n));
  if (o.desde && !meses.includes(o.desde)) meses.unshift(o.desde);
  const desdeDefault = o.desde || periodoActual();
  const hastas = Array.from({ length: 24 }, (_, i) => sumarMeses(periodoActual(), i));
  if (o.hasta && !hastas.includes(o.hasta)) hastas.unshift(o.hasta);
  const titulo = existe ? o.nombre : (esCuotas ? 'Nuevo crédito en cuotas' : 'Nuevo pago fijo');

  return abrirHoja(titulo, html`
    <form id="fo">
      <label>Nombre <input name="nombre" required maxlength="80" value="${o.nombre || ''}" ${esTarjeta ? 'readonly' : ''} ${existe ? '' : 'autofocus'}
        placeholder="${esCuotas ? 'Ej: Crédito Hipotecario' : 'Ej: Concordia - Nacho'}"></label>
      ${esTarjeta ? '' : html`<label class="monto-grande"><span>${esCuotas ? 'Monto de cada cuota' : 'Monto de cada mes'}</span>
        <input name="monto" inputmode="decimal" required value="${plataInput(o.monto)}" placeholder="0"></label>`}
      ${esCuotas ? html`<div class="fila-2">
        <label>Cuántas cuotas <input name="cuotas" type="number" min="1" max="600" required value="${o.cuotas || ''}" inputmode="numeric"></label>
        <label>Primera cuota <select name="desde">${meses.map((p) => html`<option value="${p}" ${p === desdeDefault ? 'selected' : ''}>${mesLargo(p)}</option>`)}</select></label>
      </div>
      <p class="nota chica" id="notaRango"></p>` : ''}
      ${o.tipo === 'fijo' ? html`<div class="fila-2">
        <label>Desde <select name="desde">${meses.map((p) => html`<option value="${p}" ${p === desdeDefault ? 'selected' : ''}>${mesLargo(p)}</option>`)}</select></label>
        <label>Hasta <select name="hasta"><option value="">Siempre</option>
          ${hastas.map((p) => html`<option value="${p}" ${p === o.hasta ? 'selected' : ''}>${mesLargo(p)}</option>`)}</select></label>
      </div>
      <p class="nota chica" id="notaRango"></p>` : ''}
      <label>Categoría <select name="categoria_id">${opcionesCategorias(datos.categorias, o.categoria_id)}</select></label>
      <label>Le toca a <select name="responsable_id">${opcionesMiembros(datos.yo.miembros, o.responsable_id, { vacio: 'Cualquiera' })}</select></label>
      ${existe && !esTarjeta ? html`<label class="check"><input type="checkbox" name="activa" ${o.activa ? 'checked' : ''}> Activo (aparece cada mes)</label>` : ''}
      ${existe ? html`<p class="nota chica">Los cambios valen desde este mes. Los meses ya pagados no se tocan.</p>` : ''}
      <p class="error" role="alert"></p>
      <div class="acciones">
        ${existe && !esTarjeta ? html`<button type="button" class="btn btn-peligro" id="borrar">Borrar</button>` : ''}
        <button type="submit" class="btn btn-primario">Guardar</button>
      </div>
    </form>`, (d, cerrar) => {
    const form = $('#fo', d);
    const nota = $('#notaRango', d);
    const explicar = () => {
      if (!nota) return;
      const desde = form.elements.desde.value;
      if (esCuotas) {
        const n = Number(form.elements.cuotas.value);
        if (!n) { nota.textContent = 'Si ya venías pagando, elegí el mes de la primera cuota y la app sigue la cuenta.'; return; }
        const actual = periodoActual();
        const i = (Number(actual.slice(0, 4)) * 12 + Number(actual.slice(5, 7))) - (Number(desde.slice(0, 4)) * 12 + Number(desde.slice(5, 7))) + 1;
        const fin = mesLargo(sumarMeses(desde, n - 1));
        nota.textContent = i < 1 ? `Empieza en ${mesLargo(desde)} y termina en ${fin}.`
          : i > n ? `Ya terminó (${fin}).` : `En ${mesLargo(actual)} va la cuota ${i} de ${n}. Termina en ${fin}.`;
      } else {
        const hasta = form.elements.hasta.value;
        nota.textContent = hasta ? `Aparece de ${mesLargo(desde)} a ${mesLargo(hasta)}.` : `Aparece todos los meses desde ${mesLargo(desde)}.`;
      }
    };
    form.addEventListener('change', explicar);
    form.addEventListener('input', explicar);
    explicar();
    conectarForm(form, async (v) => {
      const body = { nombre: v.nombre, categoria_id: v.categoria_id || null, responsable_id: v.responsable_id || null };
      if (!esTarjeta) {
        const monto = leerPlata(v.monto);
        if (monto == null) throw new Error('Poné un monto válido');
        body.monto = monto;
      }
      if (esCuotas) { body.cuotas = v.cuotas; body.desde = v.desde; }
      if (o.tipo === 'fijo') {
        if (v.hasta && v.hasta < v.desde) throw new Error('“Hasta” no puede ser antes de “Desde”');
        body.desde = v.desde;
        body.hasta = v.hasta || null;
      }
      if (existe) {
        if (!esTarjeta) body.activa = !!v.activa;
        await api.put(`/obligaciones/${o.id}`, body);
      } else {
        await api.post('/obligaciones', { ...body, tipo: o.tipo });
      }
      aviso('Guardado');
      cerrar(true);
    });
    $('#borrar', d)?.addEventListener('click', async () => {
      if (!(await confirmar(`¿Borrar “${o.nombre}”?`, { si: 'Borrar', peligro: true, detalle: 'Deja de aparecer desde este mes. Lo que ya se pagó queda registrado.' }))) return;
      await api.del(`/obligaciones/${o.id}`);
      aviso('Borrado');
      cerrar(true);
    });
  });
}

// ── Categorías ───────────────────────────────────────────────
const COLORES = ['#7a6a53', '#b08a3e', '#4f6d7a', '#9a5b45', '#5b6b4f', '#8a5a7a', '#6b5b8a', '#5a7a74', '#a06a3a', '#8a8172', '#3f5f8a', '#a04a5a'];

async function vistaCategorias(vista) {
  const cats = datos.categorias;
  const padres = cats.filter((c) => !c.parent_id);
  vista.innerHTML = html`
    ${volver}
    <h1 class="titulo-vista">Categorías</h1>
    <p class="nota">Dos niveles: una categoría y sus subcategorías. Por ejemplo Educación → “Concordia - Nacho”, “Concordia - Victoria”, “Universidad Fer”.</p>
    <div class="acciones izq"><button type="button" class="btn btn-primario" id="nueva">Nueva categoría</button></div>
    <ul class="lista arbol">${padres.map((p) => html`<li>
      <div class="fila-doble">
        <button type="button" class="fila" data-cat="${p.id}"><span class="fila-titulo">${marca(p.color)}${p.nombre}</span></button>
        <button type="button" class="btn btn-chico" data-sub="${p.id}">+ sub</button>
      </div>
      <ul class="sub">${cats.filter((c) => c.parent_id === p.id).map((h) => html`<li>
        <button type="button" class="fila" data-cat="${h.id}"><span class="fila-titulo">${h.nombre}</span></button></li>`)}
      </ul></li>`)}
    </ul>`.s;
  const recargar = async () => { await datos.cargarHogar(); vistaCategorias(vista); };
  $('#nueva', vista).addEventListener('click', async () => { if (await hojaCategoria({})) recargar(); });
  $$('[data-sub]', vista).forEach((b) => b.addEventListener('click', async () => { if (await hojaCategoria({ parent_id: Number(b.dataset.sub) })) recargar(); }));
  $$('[data-cat]', vista).forEach((b) => b.addEventListener('click', async () => {
    if (await hojaCategoria(cats.find((c) => c.id === Number(b.dataset.cat)))) recargar();
  }));
}

function hojaCategoria(c) {
  const existe = !!c.id;
  const padre = c.parent_id && datos.categorias.find((x) => x.id === c.parent_id);
  const tieneHijas = existe && datos.categorias.some((x) => x.parent_id === c.id);
  const color = c.color || padre?.color || COLORES[0];
  return abrirHoja(existe ? c.nombre : (padre ? `Nueva subcategoría de ${padre.nombre}` : 'Nueva categoría'), html`
    <form id="fk">
      <label>Nombre <input name="nombre" required maxlength="60" value="${c.nombre || ''}" ${existe ? '' : 'autofocus'}></label>
      ${tieneHijas ? '' : html`<label>Dentro de
        <select name="parent_id"><option value="">— (es una categoría principal)</option>
          ${datos.categorias.filter((x) => !x.parent_id && x.id !== c.id).map((x) => html`<option value="${x.id}" ${x.id === c.parent_id ? 'selected' : ''}>${x.nombre}</option>`)}
        </select></label>`}
      <fieldset class="colores"><legend>Color</legend>
        ${COLORES.map((k) => html`<label class="color" style="--c:${k}"><input type="radio" name="color" value="${k}" ${k === color ? 'checked' : ''}><span></span></label>`)}
      </fieldset>
      <p class="error" role="alert"></p>
      <div class="acciones">
        ${existe ? html`<button type="button" class="btn btn-peligro" id="borrar">Borrar</button>` : ''}
        <button type="submit" class="btn btn-primario">Guardar</button>
      </div>
    </form>`, (d, cerrar) => {
    conectarForm($('#fk', d), async (v) => {
      const body = { nombre: v.nombre, color: v.color, parent_id: tieneHijas ? null : (v.parent_id || null) };
      if (existe) await api.put(`/categorias/${c.id}`, body); else await api.post('/categorias', body);
      aviso('Guardado');
      cerrar(true);
    });
    $('#borrar', d)?.addEventListener('click', async () => {
      const det = tieneHijas ? 'También se borran sus subcategorías. Los gastos quedan sin categoría.' : 'Los gastos de esta categoría quedan sin categoría.';
      if (!(await confirmar(`¿Borrar “${c.nombre}”?`, { si: 'Borrar', peligro: true, detalle: det }))) return;
      await api.del(`/categorias/${c.id}`);
      aviso('Borrada');
      cerrar(true);
    });
  });
}

// ── Hogar ────────────────────────────────────────────────────
async function vistaHogar(vista) {
  const { hogar, miembros, usuario, hogares } = datos.yo;
  const soyAdmin = hogar.rol === 'admin';
  vista.innerHTML = html`
    ${volver}
    <h1 class="titulo-vista">${hogar.nombre}</h1>
    <section>
      <div class="titulo-seccion"><h2>Quiénes están</h2></div>
      <ul class="lista">${miembros.map((m) => html`<li><div class="fila estatica">
        <span class="fila-texto"><span class="fila-titulo">${m.nombre}${m.id === usuario.id ? ' (vos)' : ''}</span>
        <span class="fila-sub">${m.rol === 'admin' ? 'Administra el hogar' : 'Miembro'}</span></span>
        ${soyAdmin && m.id !== usuario.id ? html`<button type="button" class="btn btn-chico" data-sacar="${m.id}">Sacar</button>` : ''}
      </div></li>`)}</ul>
    </section>
    ${soyAdmin ? html`<section>
      <div class="titulo-seccion"><h2>Sumar a alguien</h2></div>
      <p class="nota">Generá un link y mandáselo. Sirve una sola vez y vence en 7 días. Quien entre ve y carga todo lo del hogar.</p>
      <div class="acciones izq"><button type="button" class="btn btn-primario" data-invitar="unirse">Link para sumarse a ${hogar.nombre}</button></div>
      <form id="fh" class="en-linea">
        <label>Nombre del hogar <input name="nombre" maxlength="60" required value="${hogar.nombre}"></label>
        <button type="submit" class="btn">Cambiar</button>
      </form>
    </section>` : ''}
    ${usuario.es_admin ? html`<section>
      <div class="titulo-seccion"><h2>Otro hogar aparte</h2></div>
      <p class="nota">Para alguien que quiere llevar sus propios gastos (por ejemplo tu hermano). No ve nada de este hogar ni ustedes del suyo.</p>
      <div class="acciones izq"><button type="button" class="btn" data-invitar="nuevo_hogar">Link para crear un hogar nuevo</button></div>
    </section>` : ''}
    ${hogares.length > 1 ? html`<section>
      <div class="titulo-seccion"><h2>Cambiar de hogar</h2></div>
      <ul class="lista">${hogares.map((h) => html`<li><button type="button" class="fila" data-hogar="${h.id}" ${h.id === hogar.id ? 'disabled' : ''}>
        <span class="fila-titulo">${h.nombre}${h.id === hogar.id ? ' (actual)' : ''}</span></button></li>`)}</ul>
    </section>` : ''}`.s;

  $$('[data-invitar]', vista).forEach((b) => b.addEventListener('click', async () => {
    try {
      const { token } = await api.post('/hogar/invitaciones', { tipo: b.dataset.invitar });
      mostrarLink(`${location.origin}/#/invitacion/${token}`, b.dataset.invitar === 'unirse' ? `Sumate a ${hogar.nombre}` : 'Creá tu hogar en Gastos');
    } catch (e) { aviso(e.message, true); }
  }));
  $$('[data-sacar]', vista).forEach((b) => b.addEventListener('click', async () => {
    const m = miembros.find((x) => x.id === Number(b.dataset.sacar));
    if (!(await confirmar(`¿Sacar a ${m.nombre} del hogar?`, { si: 'Sacar', peligro: true, detalle: 'Deja de ver el hogar. Lo que cargó queda.' }))) return;
    try { await api.del(`/hogar/miembros/${m.id}`); await datos.cargarYo(); vistaHogar(vista); } catch (e) { aviso(e.message, true); }
  }));
  $$('[data-hogar]', vista).forEach((b) => b.addEventListener('click', async () => {
    await api.post('/hogar/cambiar', { hogar_id: Number(b.dataset.hogar) });
    await datos.cargarYo();
    location.hash = '#/mes';
  }));
  $('#fh', vista) && conectarForm($('#fh', vista), async (v) => {
    await api.put('/hogar', v);
    await datos.cargarYo();
    aviso('Guardado');
    vistaHogar(vista);
  });
}

function mostrarLink(link, texto) {
  abrirHoja('Link de invitación', html`
    <p class="nota">Mandalo por WhatsApp o como quieras. Sirve una sola vez y vence en 7 días.</p>
    <input class="link" readonly value="${link}">
    <div class="acciones">
      ${navigator.share ? html`<button type="button" class="btn" id="compartir">Compartir</button>` : ''}
      <button type="button" class="btn btn-primario" id="copiar">Copiar</button>
    </div>`, (d) => {
    const input = $('.link', d);
    input.addEventListener('focus', () => input.select());
    $('#copiar', d).addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link); aviso('Copiado'); } catch { input.select(); aviso('Copialo a mano', true); }
    });
    $('#compartir', d)?.addEventListener('click', () => navigator.share({ title: 'Gastos', text: texto, url: link }).catch(() => {}));
  });
}

// ── Mi cuenta ────────────────────────────────────────────────
function vistaMiCuenta(vista) {
  const u = datos.yo.usuario;
  vista.innerHTML = html`
    ${volver}
    <h1 class="titulo-vista">Mi cuenta</h1>
    <p class="nota">${u.email}</p>
    <form id="fn" class="en-linea">
      <label>Nombre <input name="nombre" required maxlength="60" value="${u.nombre}"></label>
      <button type="submit" class="btn">Guardar</button>
      <p class="error" role="alert"></p>
    </form>
    <section>
      <div class="titulo-seccion"><h2>Cambiar contraseña</h2></div>
      <form id="fp">
        <label>Contraseña actual <input name="actual" type="password" required autocomplete="current-password"></label>
        <label>Nueva <input name="nueva" type="password" required minlength="8" autocomplete="new-password"></label>
        <p class="error" role="alert"></p>
        <div class="acciones izq"><button type="submit" class="btn">Cambiar contraseña</button></div>
      </form>
      <p class="nota chica">Al cambiarla se cierran las sesiones abiertas en otros dispositivos.</p>
    </section>
    <section><button type="button" class="btn btn-peligro" id="salir">Salir</button></section>`.s;
  conectarForm($('#fn', vista), async (v) => { await api.put('/auth/perfil', v); await datos.cargarYo(); aviso('Guardado'); });
  conectarForm($('#fp', vista), async (v) => { await api.put('/auth/password', v); $('#fp', vista).reset(); aviso('Contraseña cambiada'); });
  $('#salir', vista).addEventListener('click', async () => {
    await api.post('/auth/logout');
    datos.yo = null;
    location.hash = '#/entrar';
  });
}
