// Cliente de la API. Las escrituras llevan el header X-Pedido (lo exige el server contra CSRF).
async function pedir(metodo, ruta, body) {
  const r = await fetch('/api' + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', 'X-Pedido': 'app' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await r.json(); } catch { /* sin cuerpo */ }
  if (r.status === 401 && !ruta.startsWith('/auth/')) {
    location.hash = '#/entrar';
    throw new Error('Tenés que iniciar sesión');
  }
  if (!r.ok) throw new Error(data?.error || `Error ${r.status}`);
  return data;
}

export const api = {
  get: (r) => pedir('GET', r),
  post: (r, b = {}) => pedir('POST', r, b),
  put: (r, b = {}) => pedir('PUT', r, b),
  del: (r) => pedir('DELETE', r),
};

// Datos del hogar que usan casi todas las pantallas; se recargan después de cada cambio.
export const datos = {
  yo: null,
  cuentas: [],
  tarjetas: [],
  categorias: [],
  async cargarYo() {
    this.yo = await api.get('/auth/yo');
    return this.yo;
  },
  async cargarHogar() {
    [this.cuentas, this.tarjetas, this.categorias] = await Promise.all([
      api.get('/cuentas'), api.get('/tarjetas'), api.get('/categorias'),
    ]);
  },
};
