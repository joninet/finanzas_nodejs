// Tareas de fondo livianas: backup diario de la base y limpieza de sesiones/invitaciones vencidas.
const fs = require('node:fs');
const path = require('node:path');
const { conexion, run } = require('./db');

const MANTENER_BACKUPS = 30;

function backup(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const dia = new Date().toISOString().slice(0, 10);
  const destino = path.join(dir, `gastos-${dia}.db`);
  if (fs.existsSync(destino)) return null;
  // VACUUM INTO arma una copia consistente aunque la app esté escribiendo.
  conexion().prepare('VACUUM INTO ?').run(destino);
  const viejos = fs.readdirSync(dir).filter((f) => /^gastos-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -MANTENER_BACKUPS);
  for (const f of viejos) fs.rmSync(path.join(dir, f));
  return destino;
}

function limpiar() {
  const ahora = new Date().toISOString();
  run('DELETE FROM sesiones WHERE expira < ?', ahora);
  run('DELETE FROM invitaciones WHERE usada_por IS NULL AND expira < ?', ahora);
}

function iniciar(dirDatos) {
  const tarea = () => {
    try {
      limpiar();
      const b = backup(path.join(dirDatos, 'backups'));
      if (b) console.log(`Backup: ${b}`);
    } catch (e) {
      console.error('Mantenimiento:', e);
    }
  };
  tarea();
  setInterval(tarea, 6 * 60 * 60 * 1000).unref();
}

module.exports = { iniciar, backup, limpiar };
