// Utilidades de interfaz: plantillas con escape, plata, fechas, hojas (dialogs) y avisos.

class Seguro { constructor(s) { this.s = s; } toString() { return this.s; } }
export const crudo = (s) => new Seguro(s);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

function pintar(v) {
  if (v == null || v === false) return '';
  if (v instanceof Seguro) return v.s;
  if (Array.isArray(v)) return v.map(pintar).join('');
  return esc(v);
}

// html`<p>${texto}</p>` escapa todo lo interpolado salvo lo que ya es html`` o crudo().
export function html(partes, ...valores) {
  let out = '';
  partes.forEach((p, i) => { out += p; if (i < valores.length) out += pintar(valores[i]); });
  return new Seguro(out);
}

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

// ── Plata (centavos ↔ texto) ─────────────────────────────────
const fmt0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const fmt2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function plata(centavos, { signo = false, moneda = 'ARS' } = {}) {
  const n = Number(centavos) || 0;
  const abs = Math.abs(n);
  const cuerpo = abs % 100 === 0 ? fmt0.format(abs / 100) : fmt2.format(abs / 100);
  const pre = moneda === 'USD' ? 'US$ ' : '$ ';
  const s = n < 0 ? '−' : (signo && n > 0 ? '+' : '');
  return `${s}${pre}${cuerpo}`;
}

// "30.000" / "30000" / "30.000,50" / "30000.5" → centavos. null si no es un número.
export function leerPlata(texto) {
  let t = String(texto ?? '').trim().replace(/\s|\$/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

// Para precargar un input con un monto en centavos.
export const plataInput = (c) => (c == null ? '' : (c % 100 === 0 ? fmt0.format(c / 100) : fmt2.format(c / 100)));

// ── Fechas ───────────────────────────────────────────────────
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export function hoy() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const periodoActual = () => hoy().slice(0, 7);
export function sumarMeses(p, n) {
  const i = Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}
export const nombreMes = (p) => MESES[Number(p.slice(5, 7)) - 1];
export const mesLargo = (p) => `${nombreMes(p)} ${p.slice(0, 4)}`;
export const fechaCorta = (f) => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1].slice(0, 3)}`;
export function fechaDia(f) {
  const d = new Date(f + 'T12:00:00');
  if (f === hoy()) return 'Hoy';
  const ayer = new Date(); ayer.setDate(ayer.getDate() - 1);
  if (d.toDateString() === ayer.toDateString()) return 'Ayer';
  return `${DIAS[d.getDay()]} ${d.getDate()}`;
}
// Fecha por defecto al cargar algo en un mes: hoy si es el mes actual, si no el día 1 de ese mes.
export const fechaParaMes = (p) => (p === periodoActual() ? hoy() : `${p}-01`);

// ── Hojas (dialog) ───────────────────────────────────────────
// abrirHoja(titulo, contenido, alAbrir(dialog, cerrar)) → Promise que se resuelve al cerrar.
export function abrirHoja(titulo, contenido, alAbrir) {
  const d = document.createElement('dialog');
  d.className = 'hoja';
  d.innerHTML = html`
    <div class="hoja-cab">
      <h2>${titulo}</h2>
      <button type="button" class="btn-cerrar" aria-label="Cerrar">${icono('x')}</button>
    </div>
    <div class="hoja-cuerpo">${contenido}</div>`.s;
  document.body.append(d);
  return new Promise((resolve) => {
    let valor;
    const cerrar = (v) => { valor = v; d.close(); };
    d.addEventListener('close', () => { d.remove(); resolve(valor); });
    d.addEventListener('click', (e) => { if (e.target === d) cerrar(); });
    $('.btn-cerrar', d).addEventListener('click', () => cerrar());
    d.showModal();
    alAbrir?.(d, cerrar);
    const primero = $('[autofocus]', d);
    if (primero) setTimeout(() => primero.focus(), 50);
  });
}

export function confirmar(pregunta, { si = 'Sí', peligro = false, detalle = '' } = {}) {
  return abrirHoja(pregunta, html`
    ${detalle ? html`<p class="nota">${detalle}</p>` : ''}
    <div class="acciones">
      <button type="button" class="btn" data-no>Cancelar</button>
      <button type="button" class="btn ${peligro ? 'btn-peligro' : 'btn-primario'}" data-si>${si}</button>
    </div>`, (d, cerrar) => {
    $('[data-si]', d).addEventListener('click', () => cerrar(true));
    $('[data-no]', d).addEventListener('click', () => cerrar(false));
  }).then((v) => !!v);
}

// Conecta un form: valida, llama a enviar(datos) y muestra el error dentro del form si falla.
export function conectarForm(form, enviar) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    const err = $('.error', form);
    if (err) err.textContent = '';
    btn && (btn.disabled = true);
    try {
      await enviar(Object.fromEntries(new FormData(form)));
    } catch (ex) {
      if (err) err.textContent = ex.message; else aviso(ex.message, true);
    } finally {
      btn && (btn.disabled = false);
    }
  });
}

let timerAviso;
export function aviso(texto, error = false) {
  let el = $('#aviso');
  if (!el) { el = document.createElement('div'); el.id = 'aviso'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = texto;
  el.className = error ? 'visible error' : 'visible';
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => { el.className = ''; }, 2600);
}

// ── Selects armados ──────────────────────────────────────────
export function opcionesCategorias(categorias, seleccion) {
  const activas = categorias.filter((c) => !c.archivada || c.id === seleccion);
  const padres = activas.filter((c) => !c.parent_id);
  return html`<option value="">Sin categoría</option>${padres.map((p) => {
    const hijas = activas.filter((c) => c.parent_id === p.id);
    return html`<optgroup label="${p.nombre}">
      <option value="${p.id}" ${p.id === seleccion ? 'selected' : ''}>${p.nombre} (general)</option>
      ${hijas.map((h) => html`<option value="${h.id}" ${h.id === seleccion ? 'selected' : ''}>${h.nombre}</option>`)}
    </optgroup>`;
  })}`;
}

// Cuentas agrupadas por titular. valorDe permite prefijar (ej. "c:3").
export function opcionesCuentas(cuentas, seleccion, { prefijo = '', soloMoneda = null } = {}) {
  const activas = cuentas.filter((c) => !c.archivada && (!soloMoneda || c.moneda === soloMoneda));
  const porTitular = new Map();
  for (const c of activas) {
    const k = c.titular_nombre || 'Sin titular';
    if (!porTitular.has(k)) porTitular.set(k, []);
    porTitular.get(k).push(c);
  }
  return html`${[...porTitular].map(([titular, cs]) => html`<optgroup label="${titular}">
    ${cs.map((c) => html`<option value="${prefijo}${c.id}" ${String(prefijo + c.id) === String(seleccion) ? 'selected' : ''}>${c.nombre}${c.moneda === 'USD' ? ' (USD)' : ''} · ${plata(c.saldo, { moneda: c.moneda })}</option>`)}
  </optgroup>`)}`;
}

export function opcionesMiembros(miembros, seleccion, { vacio = 'Cualquiera' } = {}) {
  return html`<option value="">${vacio}</option>${miembros.map((m) => html`<option value="${m.id}" ${m.id === seleccion ? 'selected' : ''}>${m.nombre}</option>`)}`;
}

export const marca = (color) => html`<span class="marca" style="--c:${/^#[0-9a-f]{6}$/i.test(color || '') ? color : '#8a8172'}"></span>`;

// ── Íconos (trazo simple) ────────────────────────────────────
const ICONOS = {
  mes: '<path d="M4 6h16M4 6v13h16V6M8 3v4M16 3v4M8 11h3M8 15h3M13 11h3"/>',
  lista: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  cuentas: '<path d="M3 7h18v12H3zM3 11h18M7 15h4"/>',
  ajustes: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  izq: '<path d="M15 5l-7 7 7 7"/>',
  der: '<path d="M9 5l7 7-7 7"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
};
export const icono = (n) => crudo(`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[n]}</svg>`);
