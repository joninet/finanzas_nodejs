const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

let db = null;

function abrir(archivo) {
  if (archivo !== ':memory:') fs.mkdirSync(path.dirname(archivo), { recursive: true });
  db = new DatabaseSync(archivo);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  migrar();
  return db;
}

// Columnas agregadas después de la primera versión: en bases viejas se agregan acá.
function asegurarColumna(tabla, columna, definicion) {
  const cols = db.prepare(`PRAGMA table_info(${tabla})`).all();
  if (!cols.some((c) => c.name === columna)) db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
}

function migrar() {
  asegurarColumna('obligaciones', 'hasta', 'TEXT');
  asegurarColumna('tarjetas', 'duenio', 'TEXT');
}

function conexion() {
  if (!db) throw new Error('La base no está abierta');
  return db;
}

const all = (sql, ...p) => conexion().prepare(sql).all(...p);
const get = (sql, ...p) => conexion().prepare(sql).get(...p);
const run = (sql, ...p) => conexion().prepare(sql).run(...p);

// Ejecuta fn dentro de una transacción; si tira error, no queda nada a medias.
function tx(fn) {
  const c = conexion();
  if (c.isTransaction) return fn();
  c.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    c.exec('COMMIT');
    return r;
  } catch (e) {
    c.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { abrir, conexion, all, get, run, tx };
