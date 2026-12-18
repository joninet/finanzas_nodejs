// Gráficos en SVG sin dependencias: columnas agrupadas, columnas apiladas y minigráficos.
// Marcas finas (≤ 24px), punta redondeada de 4px y base recta, 2px de aire entre marcas,
// grilla de 1px; tooltip por marca (hover y foco) armado con textContent.
import { crudo, esc, plata, nombreMes } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';

// Montos de eje compactos: 0 · 500 mil · 1,5 M
const fmtEje = (c) => {
  const v = c / 100;
  if (v === 0) return '0';
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 0 })} mil`;
  return v.toLocaleString('es-AR');
};

function pasoLindo(max, marcas = 4) {
  if (max <= 0) return 1;
  const bruto = max / marcas;
  const mag = 10 ** Math.floor(Math.log10(bruto));
  const n = bruto / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

// Columna con la punta redondeada (4px) y la base recta.
function columna(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

const mesCorto = (p) => nombreMes(p).slice(0, 3);

/**
 * Columnas agrupadas por mes. series: [{ clave, nombre, color: 'var(--s1)' }]
 * datos: [{ periodo, valores: { clave: centavos }, vacio, extra: [[nombre, texto]] }]
 */
export function columnasAgrupadas({ ancho, alto = 280, series, datos, actual }) {
  const m = { arriba: 12, der: 8, abajo: 28, izq: 56 };
  const w = Math.max(320, ancho) - m.izq - m.der;
  const h = alto - m.arriba - m.abajo;
  const max = Math.max(1, ...datos.flatMap((d) => series.map((s) => d.valores[s.clave] || 0)));
  const paso = pasoLindo(max);
  const tope = Math.ceil(max / paso) * paso;
  const y = (v) => m.arriba + h - (v / tope) * h;
  const banda = w / datos.length;
  const gap = 2;
  const barra = Math.min(24, (banda * 0.7 - gap * (series.length - 1)) / series.length);
  const grupo = barra * series.length + gap * (series.length - 1);

  let out = '';
  for (let v = 0; v <= tope + 1; v += paso) {
    out += `<line class="grilla" x1="${m.izq}" x2="${m.izq + w}" y1="${y(v)}" y2="${y(v)}"/>`;
    out += `<text class="eje" x="${m.izq - 8}" y="${y(v) + 4}" text-anchor="end">${fmtEje(v)}</text>`;
  }
  datos.forEach((d, i) => {
    const x0 = m.izq + i * banda + (banda - grupo) / 2;
    const tip = [[mesLargoCorto(d.periodo), null], ...series.map((s) => [s.nombre, plata(d.valores[s.clave] || 0), s.color]), ...(d.extra || [])];
    out += `<g class="banda${d.periodo === actual ? ' actual' : ''}" tabindex="0" data-tip="${esc(JSON.stringify(tip))}" aria-label="${esc(tip.map((t) => t.slice(0, 2).filter(Boolean).join(' ')).join(', '))}">`;
    out += `<rect class="hit" x="${m.izq + i * banda}" y="${m.arriba}" width="${banda}" height="${h}"/>`;
    if (!d.vacio) {
      series.forEach((s, j) => {
        const v = d.valores[s.clave] || 0;
        out += `<path class="marca" d="${columna(x0 + j * (barra + gap), y(v), barra, y(0) - y(v))}" style="fill:${s.color}"/>`;
      });
    }
    out += `<text class="eje mes" x="${m.izq + i * banda + banda / 2}" y="${alto - 8}" text-anchor="middle">${mesCorto(d.periodo)}</text></g>`;
  });
  out += `<line class="base" x1="${m.izq}" x2="${m.izq + w}" y1="${y(0)}" y2="${y(0)}"/>`;
  return crudo(`<svg class="grafico" viewBox="0 0 ${m.izq + w + m.der} ${alto}" role="img">${out}</svg>`);
}

/** Columnas apiladas: series de abajo hacia arriba; total sobre cada columna. */
export function columnasApiladas({ ancho, alto = 240, series, datos }) {
  const m = { arriba: 22, der: 8, abajo: 28, izq: 56 };
  const w = Math.max(300, ancho) - m.izq - m.der;
  const h = alto - m.arriba - m.abajo;
  const totales = datos.map((d) => series.reduce((s, x) => s + (d.valores[x.clave] || 0), 0));
  const max = Math.max(1, ...totales);
  const paso = pasoLindo(max);
  const tope = Math.ceil(max / paso) * paso;
  const esc_ = (v) => (v / tope) * h;
  const banda = w / datos.length;
  const barra = Math.min(24, banda * 0.5);
  let out = '';
  for (let v = 0; v <= tope + 1; v += paso) {
    const yy = m.arriba + h - esc_(v);
    out += `<line class="grilla" x1="${m.izq}" x2="${m.izq + w}" y1="${yy}" y2="${yy}"/>`;
    out += `<text class="eje" x="${m.izq - 8}" y="${yy + 4}" text-anchor="end">${fmtEje(v)}</text>`;
  }
  datos.forEach((d, i) => {
    const x = m.izq + i * banda + (banda - barra) / 2;
    let base = m.arriba + h;
    const visibles = series.filter((s) => (d.valores[s.clave] || 0) > 0);
    visibles.forEach((s, j) => {
      const v = d.valores[s.clave];
      const alt = esc_(v);
      const ultimo = j === visibles.length - 1;
      // 2px de aire entre segmentos: se le resta al alto del segmento.
      const altDibujo = Math.max(0, alt - (ultimo ? 0 : 2));
      const yTop = base - alt;
      const tip = [[`${mesLargoCorto(d.periodo)} · ${s.nombre}`, null], [s.nombre, plata(v), s.color], ...((d.detalle?.[s.clave]) || [])];
      const d_ = ultimo ? columna(x, yTop, barra, altDibujo) : `M${x},${yTop + altDibujo}V${yTop}H${x + barra}V${yTop + altDibujo}Z`;
      out += `<g class="segmento" tabindex="0" data-tip="${esc(JSON.stringify(tip))}" aria-label="${esc(`${s.nombre} ${plata(v)}`)}">`;
      out += `<rect class="hit" x="${x - 6}" y="${yTop}" width="${barra + 12}" height="${Math.max(alt, 6)}"/>`;
      out += `<path class="marca" d="${d_}" style="fill:${s.color}"/></g>`;
      base -= alt;
    });
    if (totales[i]) out += `<text class="valor" x="${x + barra / 2}" y="${base - 6}" text-anchor="middle">${fmtEje(totales[i])}</text>`;
    out += `<text class="eje mes" x="${x + barra / 2}" y="${alto - 8}" text-anchor="middle">${mesCorto(d.periodo)}</text>`;
  });
  out += `<line class="base" x1="${m.izq}" x2="${m.izq + w}" y1="${m.arriba + h}" y2="${m.arriba + h}"/>`;
  return crudo(`<svg class="grafico" viewBox="0 0 ${m.izq + w + m.der} ${alto}" role="img">${out}</svg>`);
}

/** Minigráfico de 12 meses: línea en tono apagado, el último punto en el color de acento. */
export function minigrafico(valores, { ancho = 120, alto = 28, validos }) {
  const pts = valores.map((v, i) => ({ v, i })).filter((p) => !validos || validos[p.i]);
  if (pts.length < 2) return crudo('');
  const max = Math.max(1, ...pts.map((p) => p.v));
  const x = (i) => 4 + (i / (valores.length - 1)) * (ancho - 8);
  const y = (v) => alto - 4 - (v / max) * (alto - 8);
  const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const u = pts.at(-1);
  return crudo(`<svg class="mini" viewBox="0 0 ${ancho} ${alto}" width="${ancho}" height="${alto}" aria-hidden="true">
    <path d="${d}" class="mini-linea"/><circle cx="${x(u.i)}" cy="${y(u.v)}" r="3.5" class="mini-punto"/></svg>`);
}

/** Barra de este mes con una marca vertical en el promedio. */
export function barraVsPromedio(valor, promedio, max, ancho = 140) {
  const x = (v) => Math.min(ancho, (v / Math.max(1, max)) * ancho);
  return crudo(`<svg class="vs" viewBox="0 0 ${ancho} 14" width="${ancho}" height="14" aria-hidden="true">
    <rect class="vs-pista" x="0" y="4" width="${ancho}" height="6" rx="3"/>
    ${valor > 0 ? `<rect class="vs-valor" x="0" y="4" width="${Math.max(3, x(valor))}" height="6" rx="3"/>` : ''}
    ${promedio > 0 ? `<rect class="vs-prom" x="${Math.max(0, x(promedio) - 1)}" y="0" width="2" height="14"/>` : ''}
  </svg>`);
}

function mesLargoCorto(p) {
  const n = nombreMes(p);
  return `${n[0].toUpperCase()}${n.slice(1)} ${p.slice(0, 4)}`;
}

// ── Tooltip compartido ───────────────────────────────────────
let tip;
function tooltip() {
  if (tip) return tip;
  tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  return tip;
}

function mostrar(el, x, y) {
  const filas = JSON.parse(el.dataset.tip);
  const t = tooltip();
  t.replaceChildren();
  for (const [nombre, valor, color] of filas) {
    const f = document.createElement('div');
    if (valor == null) { f.className = 'tip-titulo'; f.textContent = nombre; t.append(f); continue; }
    f.className = 'tip-fila';
    if (color) { const k = document.createElement('span'); k.className = 'tip-clave'; k.style.background = color; f.append(k); }
    const v = document.createElement('strong'); v.textContent = valor;
    const n = document.createElement('span'); n.textContent = nombre;
    f.append(v, n);
    t.append(f);
  }
  t.classList.add('visible');
  const r = t.getBoundingClientRect();
  const izq = Math.min(window.innerWidth - r.width - 8, x + 14);
  const arr = y - r.height - 12 < 8 ? y + 16 : y - r.height - 12;
  t.style.left = `${Math.max(8, izq)}px`;
  t.style.top = `${arr}px`;
}
const ocultar = () => tip?.classList.remove('visible');

export function conectarTooltips(raiz) {
  raiz.querySelectorAll('[data-tip]').forEach((el) => {
    el.addEventListener('pointermove', (e) => mostrar(el, e.clientX, e.clientY));
    el.addEventListener('pointerleave', ocultar);
    el.addEventListener('focus', () => { const r = el.getBoundingClientRect(); mostrar(el, r.left + r.width / 2, r.top); });
    el.addEventListener('blur', ocultar);
  });
}
