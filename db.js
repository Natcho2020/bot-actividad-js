// db.js - Bot Actividad
const Database = require('better-sqlite3');
const db = new Database('actividad.db');

db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  user_id TEXT PRIMARY KEY,
  username TEXT,
  mensajes INTEGER DEFAULT 0,
  pings_lanzados INTEGER DEFAULT 0,
  pings_recibidos INTEGER DEFAULT 0,
  interacciones INTEGER DEFAULT 0,
  voz_activo_seg INTEGER DEFAULT 0,
  voz_mute_seg INTEGER DEFAULT 0,
  voz_sordo_seg INTEGER DEFAULT 0,
  tiempo_conectado_seg INTEGER DEFAULT 0,
  tiempo_inactivo_seg INTEGER DEFAULT 0,
  last_activity DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  puntos_dia INTEGER DEFAULT 0,
  puntos_semana INTEGER DEFAULT 0,
  puntos_mes INTEGER DEFAULT 0,
  pings_creados_hoy INTEGER DEFAULT 0,
  fecha_creados_hoy TEXT DEFAULT '',
  logros TEXT DEFAULT '[]',
  nombre_base TEXT DEFAULT '',
  rol_tanque INTEGER DEFAULT 0,
  rol_healer INTEGER DEFAULT 0,
  rol_dps INTEGER DEFAULT 0,
  rol_soporte INTEGER DEFAULT 0,
  voz_madrugada_seg INTEGER DEFAULT 0,
  asistencia_racha INTEGER DEFAULT 0,
  asistencia_total INTEGER DEFAULT 0,
  roles_guardados TEXT DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS voz_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  tipo TEXT,
  segundos INTEGER,
  fecha DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS presencia_sesiones (
  user_id TEXT PRIMARY KEY,
  inicio DATETIME,
  estado TEXT
);
CREATE TABLE IF NOT EXISTS reglas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT,
  rol_origen_id TEXT,
  rol_origen_nombre TEXT,
  rol_destino_id TEXT,
  rol_destino_nombre TEXT,
  condicion TEXT,
  cantidad INTEGER,
  dias INTEGER,
  quitar_si_no_cumple INTEGER DEFAULT 0,
  activo INTEGER DEFAULT 1
);
`);

function getUser(id, username){
  let u = db.prepare('SELECT * FROM usuarios WHERE user_id=?').get(id);
  if(!u){
    db.prepare('INSERT INTO usuarios (user_id, username, last_activity) VALUES (?,?,CURRENT_TIMESTAMP)').run(id, username || 'desconocido');
    u = db.prepare('SELECT * FROM usuarios WHERE user_id=?').get(id);
  }
  try { u.logros = JSON.parse(u.logros || '[]'); } catch { u.logros = []; }
  try { u.roles_guardados = JSON.parse(u.roles_guardados || '[]'); } catch { u.roles_guardados = []; }
  return u;
}
function add(userId, username, campo, cantidad = 1){
  getUser(userId, username);
  const permitidos = ['mensajes','pings_lanzados','pings_recibidos','interacciones','voz_activo_seg','voz_mute_seg','voz_sordo_seg','tiempo_conectado_seg','tiempo_inactivo_seg','puntos_dia','puntos_semana','puntos_mes','pings_creados_hoy','rol_tanque','rol_healer','rol_dps','rol_soporte','voz_madrugada_seg'];
  if(!permitidos.includes(campo)) return;
  db.prepare(`UPDATE usuarios SET ${campo} = ${campo} + ?, username=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?`).run(cantidad, username, userId);
}
function setCampo(userId, campo, valor){
  const permitidos = ['pings_creados_hoy','fecha_creados_hoy','logros','nombre_base','roles_guardados','last_activity','puntos_dia','puntos_semana','puntos_mes'];
  if(!permitidos.includes(campo)) return;
  let v = valor;
  if (campo === 'logros' || campo === 'roles_guardados') v = JSON.stringify(valor);
  db.prepare(`UPDATE usuarios SET ${campo}=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?`).run(v, userId);
}
function tocarActividad(userId, username){
  getUser(userId, username);
  db.prepare('UPDATE usuarios SET last_activity = CURRENT_TIMESTAMP WHERE user_id=?').run(userId);
}
function getAllUsers(){
  const rows = db.prepare('SELECT * FROM usuarios').all();
  return rows.map(r => {
    try { r.logros = JSON.parse(r.logros || '[]'); } catch { r.logros = []; }
    try { r.roles_guardados = JSON.parse(r.roles_guardados || '[]'); } catch { r.roles_guardados = []; }
    return r;
  });
}
function resetCampo(campo){ db.prepare(`UPDATE usuarios SET ${campo}=0`).run(); }
module.exports = { db, getUser, add, tocarActividad, setCampo, getAllUsers, resetCampo };
