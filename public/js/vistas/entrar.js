import { api, datos } from '../api.js';
import { html, $, conectarForm } from '../ui.js';

const ir = (hash) => {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
};

export function vistaEntrar(app) {
  app.innerHTML = html`
    <main class="centrado">
      <form class="caja" id="f" novalidate>
        <h1>Gastos</h1>
        <p class="nota">Entrá con tu email y contraseña.</p>
        <label>Email <input name="email" type="email" autocomplete="username" required autofocus></label>
        <label>Contraseña <input name="password" type="password" autocomplete="current-password" required></label>
        <p class="error" role="alert"></p>
        <button class="btn btn-primario btn-ancho" type="submit">Entrar</button>
        <p class="nota chica">¿No tenés cuenta? Pedile a alguien de tu hogar un link de invitación.</p>
      </form>
    </main>`.s;
  conectarForm($('#f'), async (d) => {
    await api.post('/auth/login', d);
    await datos.cargarYo();
    ir('#/mes');
  });
}

export async function vistaInvitacion(app, token) {
  let info;
  try {
    info = await api.get(`/auth/invitacion/${encodeURIComponent(token || '')}`);
  } catch (e) {
    app.innerHTML = html`<main class="centrado"><div class="caja">
      <h1>Invitación no válida</h1><p class="nota">${e.message}</p>
      <a class="btn" href="#/entrar">Ir a entrar</a></div></main>`.s;
    return;
  }
  const nuevo = info.tipo === 'nuevo_hogar';
  let yo = null;
  try { yo = await datos.cargarYo(); } catch { /* sin sesión */ }

  const titulo = nuevo ? 'Creá tu hogar' : `Sumate a ${info.hogar}`;
  const bajada = nuevo
    ? 'Un hogar es donde se anotan los gastos, cuentas y tarjetas que comparten.'
    : `${info.invita || 'Alguien'} te invitó a anotar los gastos juntos.`;
  const campoHogar = nuevo ? html`<label>Nombre del hogar <input name="hogar" required maxlength="60" placeholder="Ej: Casa"></label>` : '';

  if (yo) {
    app.innerHTML = html`<main class="centrado"><form class="caja" id="f">
      <h1>${titulo}</h1><p class="nota">${bajada}</p>
      <p>Vas a entrar como <strong>${yo.usuario.nombre}</strong>.</p>
      ${campoHogar}
      <p class="error" role="alert"></p>
      <button class="btn btn-primario btn-ancho" type="submit">${nuevo ? 'Crear hogar' : 'Unirme'}</button>
    </form></main>`.s;
    conectarForm($('#f'), async (d) => {
      await api.post(`/auth/invitacion/${encodeURIComponent(token)}/aceptar`, d);
      await datos.cargarYo();
      ir('#/mes');
    });
    return;
  }

  app.innerHTML = html`<main class="centrado"><form class="caja" id="f">
    <h1>${titulo}</h1><p class="nota">${bajada}</p>
    ${campoHogar}
    <label>Tu nombre <input name="nombre" required maxlength="60" autocomplete="given-name" placeholder="Como te van a ver los demás"></label>
    <label>Email <input name="email" type="email" required autocomplete="email"></label>
    <label>Contraseña <input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="Mínimo 8 caracteres"></label>
    <p class="error" role="alert"></p>
    <button class="btn btn-primario btn-ancho" type="submit">Crear cuenta</button>
    <p class="nota chica">¿Ya tenés cuenta? <a href="#/entrar" id="yaTengo">Entrá</a> y volvé a abrir este link.</p>
  </form></main>`.s;
  conectarForm($('#f'), async (d) => {
    await api.post('/auth/registro', { ...d, token });
    await datos.cargarYo();
    ir('#/mes');
  });
}
