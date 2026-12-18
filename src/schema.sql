-- Montos: INTEGER en centavos. Periodos: 'YYYY-MM'. Fechas: 'YYYY-MM-DD'.

CREATE TABLE IF NOT EXISTS usuarios (
  id         INTEGER PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre     TEXT NOT NULL,
  pass_hash  TEXT NOT NULL,
  es_admin   INTEGER NOT NULL DEFAULT 0,
  creado     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS hogares (
  id      INTEGER PRIMARY KEY,
  nombre  TEXT NOT NULL,
  creado  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS miembros (
  hogar_id    INTEGER NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  rol         TEXT NOT NULL DEFAULT 'miembro' CHECK (rol IN ('admin', 'miembro')),
  PRIMARY KEY (hogar_id, usuario_id)
);

CREATE TABLE IF NOT EXISTS sesiones (
  token_hash  TEXT PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  hogar_id    INTEGER REFERENCES hogares(id) ON DELETE SET NULL,
  expira      TEXT NOT NULL,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- hogar_id NULL = invitación para crear un hogar nuevo (solo la genera un admin del sitio)
CREATE TABLE IF NOT EXISTS invitaciones (
  id          INTEGER PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  hogar_id    INTEGER REFERENCES hogares(id) ON DELETE CASCADE,
  creada_por  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  expira      TEXT NOT NULL,
  usada_por   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  usada_en    TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categorias (
  id         INTEGER PRIMARY KEY,
  hogar_id   INTEGER NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  parent_id  INTEGER REFERENCES categorias(id) ON DELETE CASCADE,
  nombre     TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT '#8a8172',
  archivada  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_categorias_hogar ON categorias(hogar_id);

CREATE TABLE IF NOT EXISTS cuentas (
  id             INTEGER PRIMARY KEY,
  hogar_id       INTEGER NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  titular_id     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  nombre         TEXT NOT NULL,
  tipo           TEXT NOT NULL DEFAULT 'banco' CHECK (tipo IN ('banco', 'billetera', 'efectivo', 'otro')),
  moneda         TEXT NOT NULL DEFAULT 'ARS' CHECK (moneda IN ('ARS', 'USD')),
  saldo_inicial  INTEGER NOT NULL DEFAULT 0,
  archivada      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_cuentas_hogar ON cuentas(hogar_id);

CREATE TABLE IF NOT EXISTS tarjetas (
  id          INTEGER PRIMARY KEY,
  hogar_id    INTEGER NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  titular_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL, -- quién paga el resumen
  nombre      TEXT NOT NULL,
  -- Dueño de la tarjeta cuando no es del hogar (ej. una tarjeta prestada). NULL = es del titular.
  duenio      TEXT,
  -- Día de cierre del resumen: compras hasta ese día se pagan el mes siguiente, después, a los dos meses.
  dia_cierre  INTEGER CHECK (dia_cierre BETWEEN 1 AND 31),
  archivada   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tarjetas_hogar ON tarjetas(hogar_id);

-- Lo que se paga todos los meses: fijos (alquiler, luz), el resumen de cada tarjeta y créditos en cuotas.
CREATE TABLE IF NOT EXISTS obligaciones (
  id              INTEGER PRIMARY KEY,
  hogar_id        INTEGER NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  nombre          TEXT NOT NULL,
  tipo            TEXT NOT NULL CHECK (tipo IN ('fijo', 'tarjeta', 'cuotas')),
  categoria_id    INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
  monto           INTEGER NOT NULL DEFAULT 0,
  responsable_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  tarjeta_id      INTEGER REFERENCES tarjetas(id) ON DELETE CASCADE,
  desde           TEXT NOT NULL,
  -- Último mes en que aparece (solo fijos). NULL = siempre.
  hasta           TEXT,
  cuotas          INTEGER CHECK (cuotas IS NULL OR cuotas >= 1),
  activa          INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_obligaciones_hogar ON obligaciones(hogar_id);

-- Movimientos de dinero de las cuentas. monto con signo: + entra, - sale.
CREATE TABLE IF NOT EXISTS movimientos (
  id                INTEGER PRIMARY KEY,
  hogar_id          INTEGER NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  cuenta_id         INTEGER NOT NULL REFERENCES cuentas(id) ON DELETE RESTRICT,
  fecha             TEXT NOT NULL,
  monto             INTEGER NOT NULL,
  tipo              TEXT NOT NULL CHECK (tipo IN ('ingreso', 'gasto', 'pago', 'transferencia', 'ajuste')),
  descripcion       TEXT NOT NULL DEFAULT '',
  categoria_id      INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
  cargado_por       INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  transferencia_id  INTEGER,
  creado            TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_movimientos_hogar_fecha ON movimientos(hogar_id, fecha);
CREATE INDEX IF NOT EXISTS idx_movimientos_cuenta ON movimientos(cuenta_id);

-- Pagos de un mes: se generan desde las obligaciones o se cargan sueltos.
CREATE TABLE IF NOT EXISTS pagos (
  id              INTEGER PRIMARY KEY,
  hogar_id        INTEGER NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  periodo         TEXT NOT NULL,
  obligacion_id   INTEGER REFERENCES obligaciones(id) ON DELETE SET NULL,
  nombre          TEXT NOT NULL,
  categoria_id    INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
  monto           INTEGER NOT NULL DEFAULT 0,
  monto_manual    INTEGER NOT NULL DEFAULT 0,
  responsable_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  cuota_n         INTEGER,
  estado          TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'pagado')),
  -- Un pago de plantilla que se sacó de este mes: queda la fila para que no se vuelva a generar.
  omitido         INTEGER NOT NULL DEFAULT 0,
  movimiento_id   INTEGER REFERENCES movimientos(id) ON DELETE SET NULL,
  UNIQUE (obligacion_id, periodo)
);
CREATE INDEX IF NOT EXISTS idx_pagos_hogar_periodo ON pagos(hogar_id, periodo);

-- Compras con tarjeta de crédito: no tocan ninguna cuenta; se pagan con el resumen.
CREATE TABLE IF NOT EXISTS compras (
  id              INTEGER PRIMARY KEY,
  hogar_id        INTEGER NOT NULL REFERENCES hogares(id) ON DELETE CASCADE,
  tarjeta_id      INTEGER NOT NULL REFERENCES tarjetas(id) ON DELETE RESTRICT,
  fecha           TEXT NOT NULL,
  descripcion     TEXT NOT NULL,
  categoria_id    INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
  cargado_por     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  monto           INTEGER NOT NULL CHECK (monto > 0),
  cuotas          INTEGER NOT NULL DEFAULT 1 CHECK (cuotas >= 1),
  primer_periodo  TEXT NOT NULL,
  creado          TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_compras_tarjeta ON compras(tarjeta_id);
CREATE INDEX IF NOT EXISTS idx_compras_hogar_fecha ON compras(hogar_id, fecha);
