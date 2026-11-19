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
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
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
  return u;
}

function add(userId, username, campo, cantidad = 1){
  getUser(userId, username);
  // Seguridad: solo permitir campos conocidos para evitar inyección
  const permitidos = ['mensajes','pings_lanzados','pings_recibidos','interacciones','voz_activo_seg','voz_mute_seg','voz_sordo_seg','tiempo_conectado_seg','tiempo_inactivo_seg'];
  if(!permitidos.includes(campo)) return;
  db.prepare(`UPDATE usuarios SET ${campo} = ${campo} + ?, username=? WHERE user_id=?`).run(cantidad, username, userId);
}

function tocarActividad(userId, username){
  getUser(userId, username);
  db.prepare('UPDATE usuarios SET last_activity = CURRENT_TIMESTAMP WHERE user_id=?').run(userId);
}

module.exports = { db, getUser, add, tocarActividad };
