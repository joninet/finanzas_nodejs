import { api, datos } from './api.js';
import { html, $, icono, aviso } from './ui.js';
import { vistaMes } from './vistas/mes.js';
import { vistaActividad } from './vistas/actividad.js';
import { vistaCuentas } from './vistas/cuentas.js';
import { vistaAjustes } from './vistas/ajustes.js';
import { vistaEntrar, vistaInvitacion } from './vistas/entrar.js';
import { abrirCargar } from './vistas/cargar.js';

const app = $('#app');

const PESTANAS = [
  { ruta: 'mes', nombre: 'Mes', icono: 'mes' },
  { ruta: 'movimientos', nombre: 'Movimientos', icono: 'lista' },
  { ruta: 'cuentas', nombre: 'Cuentas', icono: 'cuentas' },
  { ruta: 'ajustes', nombre: 'Ajustes', icono: 'ajustes' },
];

function armarShell(actual) {
  const tab = (p) => html`<a href="#/${p.ruta}" class="tab ${actual === p.ruta ? 'activa' : ''}" ${actual === p.ruta ? 'aria-current="page"' : ''}>${icono(p.icono)}<span>${p.nombre}</span></a>`;
  app.innerHTML = html`
    <header class="barra">
      <span class="marca-app">${datos.yo.hogar.nombre}</span>
      <nav class="tabs-arriba">${PESTANAS.map(tab)}</nav>
      <button type="button" class="btn btn-primario btn-cargar-arriba" data-cargar>${icono('mas')} Cargar</button>
    </header>
    <main id="vista"></main>
    <nav class="tabs-abajo">
      ${PESTANAS.slice(0, 2).map(tab)}
      <button type="button" class="tab tab-cargar" data-cargar aria-label="Cargar gasto">${icono('mas')}</button>
      ${PESTANAS.slice(2).map(tab)}
    </nav>`.s;
  app.querySelectorAll('[data-cargar]').forEach((b) => b.addEventListener('click', async () => {
    if (await abrirCargar()) router();
  }));
}

let renderId = 0;
export async function router() {
  const id = ++renderId;
  const [ruta, ...resto] = location.hash.replace(/^#\/?/, '').split('/');
  try {
    if (ruta === 'invitacion') return vistaInvitacion(app, resto[0]);
    if (!datos.yo) {
      try { await datos.cargarYo(); } catch { return vistaEntrar(app); }
    }
    if (ruta === 'entrar') { datos.yo = null; return vistaEntrar(app); }
    if (!datos.yo.hogar) return sinHogar();
    await datos.cargarHogar();
    if (id !== renderId) return;
    const actual = PESTANAS.some((p) => p.ruta === ruta) ? ruta : 'mes';
    armarShell(actual);
    const vista = $('#vista');
    const params = new URLSearchParams(location.hash.split('?')[1] || '');
    if (actual === 'mes') await vistaMes(vista, resto[0]?.split('?')[0]);
    else if (actual === 'movimientos') await vistaActividad(vista, resto[0]?.split('?')[0], params);
    else if (actual === 'cuentas') await vistaCuentas(vista);
    else if (actual === 'ajustes') await vistaAjustes(vista, resto[0]?.split('?')[0]);
    document.title = `Gastos · ${datos.yo.hogar.nombre}`;
  } catch (e) {
    console.error(e);
    aviso(e.message, true);
  }
}

function sinHogar() {
  app.innerHTML = html`<main class="centrado"><div class="caja">
    <h1>No estás en ningún hogar</h1>
    <p class="nota">Pedile a alguien de tu hogar un link de invitación.</p>
    <button class="btn" id="salir">Salir</button>
  </div></main>`.s;
  $('#salir').addEventListener('click', async () => { await api.post('/auth/logout'); datos.yo = null; location.hash = '#/entrar'; router(); });
}

window.addEventListener('hashchange', router);
router();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
