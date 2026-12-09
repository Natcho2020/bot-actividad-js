// ================= IMPORTS =================
const { Client, GatewayIntentBits, Partials, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, SlashCommandBuilder, REST, Routes } = require('discord.js');
const Database = require('better-sqlite3');
const cron = require('node-cron');
const http = require('http');
require('dotenv').config();

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildPresences, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.MessageContent],
  partials: [Partials.Message, Partials.Reaction, Partials.User, Partials.Channel, Partials.GuildMember]
});

const db = new Database('actividad.db');
db.pragma('journal_mode = WAL');

// ================= TABLAS =================
db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  user_id TEXT PRIMARY KEY, username TEXT, mensajes INTEGER DEFAULT 0,
  pings_lanzados INTEGER DEFAULT 0, pings_recibidos INTEGER DEFAULT 0,
  reacciones INTEGER DEFAULT 0, interacciones INTEGER DEFAULT 0,
  voz_activo_seg INTEGER DEFAULT 0, voz_mute_seg INTEGER DEFAULT 0, voz_sordo_seg INTEGER DEFAULT 0,
  tiempo_conectado_seg INTEGER DEFAULT 0, tiempo_inactivo_seg INTEGER DEFAULT 0,
  last_activity TEXT, racha_actual INTEGER DEFAULT 0, racha_max INTEGER DEFAULT 0, ultimo_dia_racha TEXT
);
CREATE TABLE IF NOT EXISTS stats_acciones (
  user_id TEXT PRIMARY KEY, mensajes INTEGER DEFAULT 0, reacciones INTEGER DEFAULT 0,
  pings_lanzados INTEGER DEFAULT 0, pings_creados INTEGER DEFAULT 0,
  anotaciones INTEGER DEFAULT 0, anotaciones_tanque INTEGER DEFAULT 0,
  anotaciones_healer INTEGER DEFAULT 0, anotaciones_dps INTEGER DEFAULT 0,
  cancelaciones INTEGER DEFAULT 0, entradas_voz INTEGER DEFAULT 0, entradas_voz_noche INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS logros_usuario (user_id TEXT, logro_id TEXT, fecha TEXT, PRIMARY KEY(user_id, logro_id));
CREATE TABLE IF NOT EXISTS pings_creados (mensaje_id TEXT PRIMARY KEY, creador_id TEXT, creador_nombre TEXT, cancelaciones INTEGER DEFAULT 0, ya_premiado INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS presencia_sesiones (user_id TEXT PRIMARY KEY, inicio TEXT, estado TEXT);
CREATE TABLE IF NOT EXISTS voz_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, tipo TEXT, segundos INTEGER, fecha TEXT);
CREATE TABLE IF NOT EXISTS reglas (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, rol_origen_id TEXT, rol_origen_nombre TEXT, rol_destino_id TEXT, rol_destino_nombre TEXT, condicion TEXT, cantidad INTEGER, dias INTEGER, quitar_si_no_cumple INTEGER DEFAULT 0, activo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS avisos_config (guild_id TEXT PRIMARY KEY, canal_id TEXT, mensaje_rol TEXT, mensaje_apodo TEXT);
CREATE TABLE IF NOT EXISTS config_muertos (guild_id TEXT PRIMARY KEY, canal_id TEXT);
`);

const sesiones = new Map();
const creandoRegla = new Map();

// ================= LOGROS =================
const LOGROS = [
  { id:'primer_paso', nombre:'Primer Paso', emoji:'👣', prioridad:1, desc:'Envía tu primer mensaje' },
  { id:'conversador', nombre:'Conversador', emoji:'💬', prioridad:2, desc:'50 mensajes' },
  { id:'charlatan', nombre:'Charlatán', emoji:'🗣️', prioridad:3, desc:'200 mensajes' },
  { id:'leyenda_chat', nombre:'Leyenda del Chat', emoji:'👑', prioridad:10, desc:'500 mensajes' },
  { id:'reactivo', nombre:'Reactivo', emoji:'❤️', prioridad:2, desc:'20 reacciones' },
  { id:'cazador_reacciones', nombre:'Cazador de Reacciones', emoji:'🏹', prioridad:3, desc:'50 reacciones' },
  { id:'ping_master', nombre:'Ping Master', emoji:'🏓', prioridad:3, desc:'10 pings lanzados' },
  { id:'popular', nombre:'Popular', emoji:'⭐', prioridad:3, desc:'20 pings recibidos' },
  { id:'voz_activa', nombre:'Voz Activa', emoji:'🎙️', prioridad:2, desc:'Entra a voz por primera vez' },
  { id:'fiel_voz', nombre:'Fiel de Voz', emoji:'🎧', prioridad:3, desc:'10 entradas a voz' },
  { id:'madrugador', nombre:'Madrugador', emoji:'🌅', prioridad:2, desc:'Entra a voz entre 6 y 8 AM' },
  { id:'buho', nombre:'Búho', emoji:'🦉', prioridad:2, desc:'Entra a voz de noche' },
  { id:'noctambulo', nombre:'Noctámbulo', emoji:'🌙', prioridad:3, desc:'3 noches en voz' },
  { id:'insomne', nombre:'Insomne', emoji:'😵', prioridad:4, desc:'5 noches en voz' },
  { id:'racha_3', nombre:'Racha 3 Días', emoji:'🔥', prioridad:2, desc:'3 días seguidos activo' },
  { id:'racha_7', nombre:'Racha 7 Días', emoji:'🔥🔥', prioridad:3, desc:'7 días seguidos' },
  { id:'racha_30', nombre:'Racha 30 Días', emoji:'🔥🔥🔥', prioridad:5, desc:'30 días seguidos' },
  { id:'fantasma', nombre:'Fantasma', emoji:'👻', prioridad:2, desc:'Vuelve después de 7 días' },
  { id:'muerto', nombre:'Muerto', emoji:'💀', prioridad:5, desc:'14 días sin actividad' },
  { id:'convocador', nombre:'Convocador', emoji:'📣', prioridad:2, desc:'Crea tu primer ping de Albion' },
  { id:'lider_grupo', nombre:'Líder de Grupo', emoji:'🛡️', prioridad:3, desc:'5 pings creados' },
  { id:'comandante', nombre:'Comandante', emoji:'🔴', prioridad:5, desc:'10 pings creados' },
  { id:'ping_lleno', nombre:'Ping Lleno', emoji:'🎯', prioridad:4, desc:'Ping con 20+ anotados' },
  { id:'ping_perfecto', nombre:'Ping Perfecto', emoji:'✨', prioridad:4, desc:'3 pings sin cancelaciones' },
  { id:'tanque_fiel', nombre:'Tanque Fiel', emoji:'🛡️', prioridad:2, desc:'5 veces tanque' },
  { id:'tanque_acero', nombre:'Tanque de Acero', emoji:'🏰', prioridad:4, desc:'15 veces tanque' },
  { id:'sanador', nombre:'Sanador', emoji:'💚', prioridad:2, desc:'5 veces healer' },
  { id:'angel_guardian', nombre:'Ángel Guardián', emoji:'👼', prioridad:4, desc:'15 veces healer' },
  { id:'dps', nombre:'DPS', emoji:'⚔️', prioridad:2, desc:'10 veces DPS' },
  { id:'asesino', nombre:'Asesino', emoji:'🗡️', prioridad:4, desc:'25 veces DPS' },
  { id:'ayudante', nombre:'Ayudante', emoji:'🤝', prioridad:2, desc:'10 anotaciones' },
  { id:'asistencia_perfecta', nombre:'Asistencia Perfecta', emoji:'✅', prioridad:4, desc:'20 anotaciones sin cancelar' },
  { id:'leyenda_mazmorra', nombre:'Leyenda de Mazmorra', emoji:'🐉', prioridad:5, desc:'Tanque 5 + Healer 5 + DPS 10' },
  { id:'cambia_apodo', nombre:'Cambia Apodo', emoji:'✏️', prioridad:1, desc:'Cámbiate el apodo' },
];

// ================= HELPERS =================
function getUser(userId, username){
  let u = db.prepare('SELECT * FROM usuarios WHERE user_id=?').get(userId);
  if(!u){
    db.prepare('INSERT INTO usuarios (user_id, username, last_activity) VALUES (?,?,?)').run(userId, username, new Date().toISOString());
    u = db.prepare('SELECT * FROM usuarios WHERE user_id=?').get(userId);
  }
  return u;
}
function add(userId, username, campo, cantidad){
  getUser(userId, username);
  const permitidos = ['mensajes','pings_lanzados','pings_recibidos','reacciones','interacciones','voz_activo_seg','voz_mute_seg','voz_sordo_seg','tiempo_conectado_seg','tiempo_inactivo_seg'];
  if(!permitidos.includes(campo)) return;
  db.prepare(`UPDATE usuarios SET ${campo} = ${campo} + ? WHERE user_id=?`).run(cantidad, userId);
}
function sumarAccion(userId, campo, cantidad){
  let s = db.prepare('SELECT * FROM stats_acciones WHERE user_id=?').get(userId);
  if(!s){
    db.prepare('INSERT INTO stats_acciones (user_id) VALUES (?)').run(userId);
    s = db.prepare('SELECT * FROM stats_acciones WHERE user_id=?').get(userId);
  }
  const permitidos = ['mensajes','reacciones','pings_lanzados','pings_creados','anotaciones','anotaciones_tanque','anotaciones_healer','anotaciones_dps','cancelaciones','entradas_voz','entradas_voz_noche'];
  if(!permitidos.includes(campo)) return s;
  db.prepare(`UPDATE stats_acciones SET ${campo} = ${campo} + ? WHERE user_id=?`).run(cantidad, userId);
  if(['mensajes','pings_lanzados','reacciones'].includes(campo)){
    getUser(userId, 'desconocido');
    db.prepare(`UPDATE usuarios SET ${campo} = ${campo} + ? WHERE user_id=?`).run(cantidad, userId);
  }
  return db.prepare('SELECT * FROM stats_acciones WHERE user_id=?').get(userId);
}
function tocarActividad(userId, username){
  getUser(userId, username);
  db.prepare('UPDATE usuarios SET last_activity=?, username=? WHERE user_id=?').run(new Date().toISOString(), username, userId);
}
function getEstadoVoice(state){
  if(state.selfDeaf || state.serverDeaf) return 'sordo';
  if(state.selfMute || state.serverMute) return 'mute';
  return 'activo';
}
function cerrarSesion(userId, username){
  const sesion = sesiones.get(userId);
  if(!sesion) return;
  const segundos = Math.floor((Date.now() - sesion.inicio)/1000);
  if(segundos > 5){
    const campo = sesion.estado === 'activo' ? 'voz_activo_seg' : sesion.estado === 'mute' ? 'voz_mute_seg' : 'voz_sordo_seg';
    add(userId, username, campo, segundos);
    db.prepare('INSERT INTO voz_logs (user_id, tipo, segundos, fecha) VALUES (?,?,?,?)').run(userId, sesion.estado, segundos, new Date().toISOString());
  }
  sesiones.delete(userId);
}
async function darLogro(guild, userId, username, logroId){
  const ya = db.prepare('SELECT * FROM logros_usuario WHERE user_id=? AND logro_id=?').get(userId, logroId);
  if(ya) return;
  const logro = LOGROS.find(l=>l.id===logroId);
  if(!logro) return;
  db.prepare('INSERT INTO logros_usuario (user_id, logro_id, fecha) VALUES (?,?,?)').run(userId, logroId, new Date().toISOString());
  try{
    const member = await guild.members.fetch(userId).catch(()=>null);
    if(member) await member.send(`🏆 **¡Nuevo logro!** ${logro.emoji} **${logro.nombre}** - ${logro.desc}`).catch(()=>{});
  }catch(e){}
  console.log(`🏆 ${username} consiguió ${logro.nombre}`);
}
async function enviarAviso(guild, tipo, datos){
  const cfg = db.prepare('SELECT * FROM avisos_config WHERE guild_id=?').get(guild.id);
  if(!cfg?.canal_id) return;
  const canal = guild.channels.cache.get(cfg.canal_id);
  if(!canal) return;
  let msg = '';
  if(tipo==='rol'){
    msg = (cfg.mensaje_rol || '@everyone 🎉 ¡{usuario} subió de {rol_origen} a {rol_destino}!').replaceAll('{usuario}', `<@${datos.userId}>`).replaceAll('{rol_origen}', datos.rolOrigen).replaceAll('{rol_destino}', datos.rolDestino);
  }
  if(tipo==='apodo'){
    msg = (cfg.mensaje_apodo || '@everyone ✏️ {usuario} se cambió el apodo de {apodo_viejo} a {apodo_nuevo}').replaceAll('{usuario}', `<@${datos.userId}>`).replaceAll('{apodo_viejo}', datos.apodoViejo).replaceAll('{apodo_nuevo}', datos.apodoNuevo);
  }
  if(msg) await canal.send(msg).catch(()=>{});
}
async function revisarRacha(guild, userId, username){
  const u = getUser(userId, username);
  const hoy = new Date().toDateString();
  if(u.ultimo_dia_racha === hoy) return;
  const ayer = new Date(Date.now()-86400000).toDateString();
  let nuevaRacha = 1;
  if(u.ultimo_dia_racha === ayer) nuevaRacha = (u.racha_actual||0)+1;
  db.prepare('UPDATE usuarios SET racha_actual=?, racha_max=MAX(racha_max,?), ultimo_dia_racha=? WHERE user_id=?').run(nuevaRacha, nuevaRacha, hoy, userId);
  if(nuevaRacha===3) await darLogro(guild, userId, username, 'racha_3');
  if(nuevaRacha===7) await darLogro(guild, userId, username, 'racha_7');
  if(nuevaRacha===30) await darLogro(guild, userId, username, 'racha_30');
}
async function revivirSiEsMuerto(guild, userId){
  const tiene = db.prepare('SELECT * FROM logros_usuario WHERE user_id=? AND logro_id=?').get(userId, 'muerto');
  if(!tiene) return;
  const u = getUser(userId, 'desconocido');
  if(!u.last_activity) return;
  const dias = (Date.now() - new Date(u.last_activity).getTime())/86400000;
  if(dias < 14) return;
  db.prepare('DELETE FROM logros_usuario WHERE user_id=? AND logro_id=?').run(userId, 'muerto');
  try{
    const member = await guild.members.fetch(userId).catch(()=>null);
    if(member){
      const rolMuerto = guild.roles.cache.find(r=>r.name==='Muerto');
      if(rolMuerto && member.roles.cache.has(rolMuerto.id)) await member.roles.remove(rolMuerto).catch(()=>{});
    }
  }catch(e){}
}
async function revisarRolesUnicos(guild, member){
  if(!member || member.user.bot) return;
  const u = getUser(member.id, member.user.username);
  const stats = db.prepare('SELECT * FROM stats_acciones WHERE user_id=?').get(member.id) || {};
  const vozHoras = (u.voz_activo_seg||0)/3600;
  const hoyRow = db.prepare(`SELECT SUM(segundos) as total FROM voz_logs WHERE user_id=? AND tipo='activo' AND date(fecha,'localtime')=date('now','localtime')`).get(member.id);
  const hoyHoras = ((hoyRow?.total||0)/3600);
  const rolesMap = { 'Miembro Activo': (u.mensajes||0)>=50, 'Veterano de Voz': hoyHoras>=10 || vozHoras>=50, 'Guardián de la Noche': (stats.entradas_voz_noche||0)>=3, 'Comandante': (stats.pings_creados||0)>=10, 'Leyenda BTD': (stats.anotaciones_tanque||0)>=5 && (stats.anotaciones_healer||0)>=5 && (stats.anotaciones_dps||0)>=10 };
  for(const [nombre, cumple] of Object.entries(rolesMap)){
    let rol = guild.roles.cache.find(r=>r.name===nombre);
    if(!rol){
      try{ rol = await guild.roles.create({ name: nombre, reason: 'Rol único del bot' }); }catch(e){ continue; }
    }
    try{
      if(cumple && !member.roles.cache.has(rol.id)) await member.roles.add(rol).catch(()=>{});
      if(!cumple && member.roles.cache.has(rol.id) && nombre!=='Leyenda BTD') await member.roles.remove(rol).catch(()=>{});
    }catch(e){}
  }
}
async function revisarMuertos(){
  for(const guild of client.guilds.cache.values()){
    const inactivos = db.prepare(`SELECT * FROM usuarios WHERE last_activity <= datetime('now', '-14 days')`).all();
    for(const u of inactivos){
      const ya = db.prepare('SELECT * FROM logros_usuario WHERE user_id=? AND logro_id=?').get(u.user_id, 'muerto');
      if(ya) continue;
      try{
        const member = await guild.members.fetch(u.user_id).catch(()=>null);
        if(!member) continue;
        await darLogro(guild, u.user_id, u.username, 'muerto');
        let rolMuerto = guild.roles.cache.find(r=>r.name==='Muerto');
        if(!rolMuerto) rolMuerto = await guild.roles.create({ name:'Muerto', color:'Grey' }).catch(()=>null);
        if(rolMuerto) await member.roles.add(rolMuerto).catch(()=>{});
      }catch(e){}
    }
  }
}

// ================= ALBION PINGS =================
async function procesarMensajeAlbionPings(msg) {
  const texto = msg.content || '';
  for (const embed of msg.embeds || []) {
    const desc = (embed.description || '') + '\n' + (embed.title || '');
    const matchCreador = desc.match(/Creador:\s*(.+)/i);
    if (matchCreador) {
      const nombreCreador = matchCreador[1].trim().split('\n')[0].trim();
      try {
        const members = await msg.guild.members.fetch({ query: nombreCreador, limit: 5 });
        const creador = members.find(m => m.user.username.toLowerCase() === nombreCreador.toLowerCase() || (m.nickname && m.nickname.toLowerCase().includes(nombreCreador.toLowerCase()))) || members.first();
        if (creador && !creador.user.bot) {
          db.prepare('INSERT OR IGNORE INTO pings_creados (mensaje_id, creador_id, creador_nombre) VALUES (?,?,?)').run(msg.id, creador.id, creador.user.username);
          const stats = sumarAccion(creador.id, 'pings_creados', 1);
          if (stats.pings_creados === 1) await darLogro(msg.guild, creador.id, creador.user.username, 'convocador');
          if (stats.pings_creados === 5) await darLogro(msg.guild, creador.id, creador.user.username, 'lider_grupo');
          if (stats.pings_creados === 10) await darLogro(msg.guild, creador.id, creador.user.username, 'comandante');
        }
      } catch(e) {}
      break;
    }
  }
  for (const embed of msg.embeds || []) {
    const desc = embed.description || '';
    const anotados = (desc.match(/<@\d+>/g) || []).length;
    if (anotados >= 20) {
      const matchCreador = desc.match(/Creador:\s*(.+)/i);
      if (matchCreador) {
        const nombreCreador = matchCreador[1].trim().split('\n')[0].trim();
        try {
          const members = await msg.guild.members.fetch({ query: nombreCreador, limit: 5 });
          const creador = members.first();
          if (creador && !creador.user.bot) await darLogro(msg.guild, creador.id, creador.user.username, 'ping_lleno');
        } catch(e){}
      }
    }
  }
  if (msg.mentions.users.size === 0) return;
  const usuario = msg.mentions.users.first();
  if (usuario.bot) return;
  const textoLower = texto.toLowerCase();
  if (textoLower.includes('canceló') || textoLower.includes('cancelo')) {
    sumarAccion(usuario.id, 'cancelaciones', 1);
    if (msg.channel.isThread && msg.channel.isThread()) {
      db.prepare('UPDATE pings_creados SET cancelaciones = cancelaciones + 1 WHERE mensaje_id = ?').run(msg.channel.id);
    }
    return;
  }
  if (textoLower.includes('se apuntó') || textoLower.includes('se apunto')) {
    const stats = sumarAccion(usuario.id, 'anotaciones', 1);
    let tipoRol = 'otro';
    if (textoLower.includes('tanque')) tipoRol = 'tanque';
    else if (textoLower.includes('healer')) tipoRol = 'healer';
    else if (textoLower.includes('dps')) tipoRol = 'dps';
    if (tipoRol === 'tanque') {
      const s = sumarAccion(usuario.id, 'anotaciones_tanque', 1);
      if (s.anotaciones_tanque === 5) await darLogro(msg.guild, usuario.id, usuario.username, 'tanque_fiel');
      if (s.anotaciones_tanque === 15) await darLogro(msg.guild, usuario.id, usuario.username, 'tanque_acero');
    }
    if (tipoRol === 'healer') {
      const s = sumarAccion(usuario.id, 'anotaciones_healer', 1);
      if (s.anotaciones_healer === 5) await darLogro(msg.guild, usuario.id, usuario.username, 'sanador');
      if (s.anotaciones_healer === 15) await darLogro(msg.guild, usuario.id, usuario.username, 'angel_guardian');
    }
    if (tipoRol === 'dps') {
      const s = sumarAccion(usuario.id, 'anotaciones_dps', 1);
      if (s.anotaciones_dps === 10) await darLogro(msg.guild, usuario.id, usuario.username, 'dps');
      if (s.anotaciones_dps === 25) await darLogro(msg.guild, usuario.id, usuario.username, 'asesino');
    }
    if (stats.anotaciones >= 10) await darLogro(msg.guild, usuario.id, usuario.username, 'ayudante');
    const statsFull = db.prepare('SELECT * FROM stats_acciones WHERE user_id=?').get(usuario.id);
    if (statsFull.anotaciones >= 20 && statsFull.cancelaciones === 0) await darLogro(msg.guild, usuario.id, usuario.username, 'asistencia_perfecta');
    if (statsFull.anotaciones_tanque >= 5 && statsFull.anotaciones_healer >= 5 && statsFull.anotaciones_dps >= 10) await darLogro(msg.guild, usuario.id, usuario.username, 'leyenda_mazmorra');
    const ping = db.prepare('SELECT * FROM pings_creados ORDER BY rowid DESC LIMIT 1').get();
    if (ping) {
      const total = db.prepare('SELECT COUNT(*) as c FROM pings_creados WHERE creador_id=?').get(ping.creador_id).c;
      const conCancel = db.prepare('SELECT COUNT(*) as c FROM pings_creados WHERE creador_id=? AND cancelaciones > 0').get(ping.creador_id).c;
      if ((total - conCancel) >= 3 && ping.ya_premiado === 0) {
        await darLogro(msg.guild, ping.creador_id, ping.creador_nombre, 'ping_perfecto');
        db.prepare('UPDATE pings_creados SET ya_premiado=1 WHERE creador_id=?').run(ping.creador_id);
      }
    }
  }
}

// ================= EVENTOS =================
client.on('messageCreate', async msg => {
  if (msg.author.bot) {
    const esAlbion = msg.author.username.toLowerCase().includes('albion');
    if (esAlbion) await procesarMensajeAlbionPings(msg);
    return;
  }
  const uAntes = db.prepare('SELECT * FROM usuarios WHERE user_id=?').get(msg.author.id);
  if (uAntes?.last_activity) {
    const dias = (Date.now() - new Date(uAntes.last_activity).getTime()) / 86400000;
    if (dias >= 7) await darLogro(msg.guild, msg.author.id, msg.author.username, 'fantasma');
  }
  tocarActividad(msg.author.id, msg.author.username);
  await revivirSiEsMuerto(msg.guild, msg.author.id);
  const stats = sumarAccion(msg.author.id, 'mensajes', 1);
  await revisarRacha(msg.guild, msg.author.id, msg.author.username);
  if (stats.mensajes === 1) await darLogro(msg.guild, msg.author.id, msg.author.username, 'primer_paso');
  if (stats.mensajes === 50) await darLogro(msg.guild, msg.author.id, msg.author.username, 'conversador');
  if (stats.mensajes === 200) await darLogro(msg.guild, msg.author.id, msg.author.username, 'charlatan');
  if (stats.mensajes === 500) await darLogro(msg.guild, msg.author.id, msg.author.username, 'leyenda_chat');
  if (msg.mentions.users.size > 0) {
    const s2 = sumarAccion(msg.author.id, 'pings_lanzados', msg.mentions.users.size);
    if (s2.pings_lanzados >= 10) await darLogro(msg.guild, msg.author.id, msg.author.username, 'ping_master');
    msg.mentions.users.forEach(async u => {
      if(!u.bot) {
        add(u.id, u.username, 'pings_recibidos', 1);
        const ru = getUser(u.id, u.username);
        if ((ru.pings_recibidos || 0) >= 20) await darLogro(msg.guild, u.id, u.username, 'popular');
      }
    });
  }
});

client.on('messageUpdate', async (oldMsg, newMsg) => {
  if (newMsg.author?.bot && newMsg.author.username.toLowerCase().includes('albion')) {
    await procesarMensajeAlbionPings(newMsg);
  }
});

client.on('messageReactionAdd', async (reaction, user) => {
  if(user.bot) return;
  tocarActividad(user.id, user.username);
  await revivirSiEsMuerto(reaction.message.guild, user.id);
  const stats = sumarAccion(user.id, 'reacciones', 1);
  if (stats.reacciones === 20) await darLogro(reaction.message.guild, user.id, user.username, 'reactivo');
  if (stats.reacciones === 50) await darLogro(reaction.message.guild, user.id, user.username, 'cazador_reacciones');
});

client.on('presenceUpdate', (oldPresence, newPresence) => {
  const userId = newPresence.userId;
  const username = newPresence.user?.username || newPresence.member?.user.username || 'desconocido';
  const estado = newPresence.status;
  const sesion = db.prepare('SELECT * FROM presencia_sesiones WHERE user_id=?').get(userId);
  if(estado === 'offline'){
    if(sesion){
      const segundos = Math.floor((Date.now() - new Date(sesion.inicio).getTime())/1000);
      const u = getUser(userId, username);
      const ultimaAct = new Date(u.last_activity).getTime();
      const estuvoInactivo = (Date.now() - ultimaAct) > 3600000;
      if(estuvoInactivo && segundos > 5) add(userId, username, 'tiempo_inactivo_seg', segundos);
      if(segundos > 5) add(userId, username, 'tiempo_conectado_seg', segundos);
      db.prepare('DELETE FROM presencia_sesiones WHERE user_id=?').run(userId);
    }
  } else {
    if(!sesion) db.prepare('INSERT OR REPLACE INTO presencia_sesiones (user_id, inicio, estado) VALUES (?,?,?)').run(userId, new Date().toISOString(), estado);
  }
});

client.on('voiceStateUpdate', async (oldState, newState) => {
  const userId = newState.id;
  const member = newState.member || oldState.member;
  if(!member) return;
  tocarActividad(userId, member.user.username);
  await revivirSiEsMuerto(newState.guild, userId);
  if (!oldState.channelId && newState.channelId) {
    const stats = sumarAccion(userId, 'entradas_voz', 1);
    await darLogro(newState.guild, userId, member.user.username, 'voz_activa');
    if (stats.entradas_voz >= 10) await darLogro(newState.guild, userId, member.user.username, 'fiel_voz');
    const hora = new Date().getHours();
    if (hora >= 6 && hora < 8) await darLogro(newState.guild, userId, member.user.username, 'madrugador');
    if (hora >= 0 && hora < 5) {
      const sNoche = sumarAccion(userId, 'entradas_voz_noche', 1);
      await darLogro(newState.guild, userId, member.user.username, 'buho');
      if (sNoche.entradas_voz_noche >= 3) await darLogro(newState.guild, userId, member.user.username, 'noctambulo');
      if (sNoche.entradas_voz_noche >= 5) await darLogro(newState.guild, userId, member.user.username, 'insomne');
    }
  }
  if(!newState.channelId){
    cerrarSesion(userId, member.user.username);
    setTimeout(async () => {
      try {
        const m = await newState.guild.members.fetch(userId).catch(()=>null);
        if (m) await revisarRolesUnicos(newState.guild, m);
      } catch(e){}
    }, 1000);
    return;
  }
  const nuevoEstado = getEstadoVoice(newState);
  const sesion = sesiones.get(userId);
  if(!sesion){ sesiones.set(userId, { inicio: Date.now(), estado: nuevoEstado }); }
  else if(sesion.estado !== nuevoEstado){ cerrarSesion(userId, member.user.username); sesiones.set(userId, { inicio: Date.now(), estado: nuevoEstado }); }
});

client.on('guildMemberUpdate', async (oldMember, newMember) => {
  if(oldMember.nickname === newMember.nickname) return;
  await darLogro(newMember.guild, newMember.id, newMember.user.username, 'cambia_apodo');
  enviarAviso(newMember.guild, 'apodo', {
    userId: newMember.id,
    username: newMember.user.username,
    apodoViejo: oldMember.nickname || oldMember.user.username,
    apodoNuevo: newMember.nickname || newMember.user.username
  });
});

// ================= INTERACCIONES / PANEL =================
client.on('interactionCreate', async interaction => {
  if(interaction.user && !interaction.user.bot){
    try{ tocarActividad(interaction.user.id, interaction.user.username); }catch(e){}
    try{ add(interaction.user.id, interaction.user.username, 'interacciones', 1); }catch(e){}
  }
  if(interaction.isChatInputCommand() && interaction.commandName === 'panel'){
    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_tabla').setLabel('📊 Tabla').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('btn_perfil').setLabel('👤 Mi Perfil').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('btn_reglas').setLabel('📜 Ver Reglas').setStyle(ButtonStyle.Secondary),
    );
    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_logros').setLabel('🏆 Mis Logros').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('btn_config_regla').setLabel('⚙️ Crear Regla').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('btn_config_avisos').setLabel('🔔 Configurar Avisos').setStyle(ButtonStyle.Success),
    );
    const row3 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_limpieza').setLabel('🧹 Limpieza').setStyle(ButtonStyle.Danger),
    );
    await interaction.reply({ content: '**🎛️ Panel de Actividad**\nElige qué quieres hacer:', components: [row1, row2, row3], ephemeral: true });
    return;
  }
  if(interaction.isButton()){
    if(interaction.customId === 'btn_logros'){
      const mis = db.prepare('SELECT logro_id FROM logros_usuario WHERE user_id=?').all(interaction.user.id).map(r=>r.logro_id);
      let texto = `**🏆 Tus Logros: ${mis.length} / ${LOGROS.length}**\nApodo actual: **${interaction.member.nickname || interaction.user.username}**\n\n`;
      const ordenados = [...LOGROS].sort((a,b) => b.prioridad - a.prioridad);
      for(const l of ordenados) {
        if (mis.includes(l.id)) texto += `✅ ${l.emoji} **${l.nombre}**\n`;
        else texto += `⬜ ${l.emoji} **${l.nombre}** - ???\n`;
      }
      texto += `\n**ROLES ÚNICOS:**\n🟡 Miembro Activo\n🟠 Veterano de Voz\n🟣 Guardián de la Noche\n🔴 Comandante\n👑 Leyenda BTD\n💀 Muerto`;
      await interaction.reply({ content: texto, ephemeral: true });
      return;
    }
    if(interaction.customId === 'btn_tabla'){
      await interaction.deferReply({ ephemeral: true });
      const rows = db.prepare('SELECT * FROM usuarios ORDER BY mensajes DESC LIMIT 10').all();
      const texto = rows.map((r,i)=> {
        let vozSeg = r.voz_activo_seg || 0;
        const sesion = sesiones.get(r.user_id);
        if (sesion && sesion.estado === 'activo') vozSeg += Math.floor((Date.now() - sesion.inicio) / 1000);
        const diasSinAct = r.last_activity ? Math.floor((Date.now() - new Date(r.last_activity).getTime()) / 86400000) : 999;
        return `**${i+1}.** ${r.username} - 💬 ${r.mensajes} | 🏓 ${r.pings_lanzados} | 🎙️ ${(vozSeg/3600).toFixed(2)}h | 😴 ${diasSinAct}d`;
      }).join('\n');
      await interaction.editReply({ embeds: [new EmbedBuilder().setTitle('📊 Tabla de Actividad').setDescription(texto || 'Sin datos aún').setColor(0x5865F2)] });
      return;
    }
    if(interaction.customId === 'btn_perfil'){
      await interaction.deferReply({ ephemeral: true });
      const u = getUser(interaction.user.id, interaction.user.username);
      const mis = db.prepare('SELECT logro_id FROM logros_usuario WHERE user_id=?').all(interaction.user.id).map(r=>r.logro_id);
      const emojis = mis.map(id => LOGROS.find(l=>l.id===id)?.emoji).filter(Boolean).join('');
      const hoyRow = db.prepare(`SELECT SUM(segundos) as total FROM voz_logs WHERE user_id=? AND tipo='activo' AND date(fecha,'localtime')=date('now','localtime')`).get(interaction.user.id);
      const hoyHoras = ((hoyRow?.total || 0)/3600).toFixed(2);
      const rolesUnicos = interaction.member.roles.cache.filter(r => ['Miembro Activo','Veterano de Voz','Guardián de la Noche','Comandante','Leyenda BTD','Muerto'].includes(r.name)).map(r=>r.name).join(', ') || 'Ninguno aún';
      await interaction.editReply(`**${u.username} ${emojis}**\n💬 Mensajes: ${u.mensajes}\n🏓 Pings lanzados: ${u.pings_lanzados}\n🏆 Logros: ${mis.length}/${LOGROS.length}\n🎙️ Voz Total: ${((u.voz_activo_seg||0)/3600).toFixed(2)}h\n🎙️ Voz Hoy: ${hoyHoras}h / 10h para Veterano\n👑 Roles: ${rolesUnicos}`);
      return;
    }
    if(interaction.customId === 'btn_reglas'){
      const reglas = db.prepare('SELECT * FROM reglas WHERE guild_id=? AND activo=1').all(interaction.guild.id);
      if(!reglas.length) return interaction.reply({ content: 'No hay reglas aún.', ephemeral: true });
      const texto = reglas.map(r => `**ID ${r.id}** - ${r.rol_origen_nombre} → ${r.rol_destino_nombre} | ${r.cantidad} ${r.condicion} en ${r.dias} días`).join('\n');
      await interaction.reply({ content: texto, ephemeral: true });
      return;
    }
    if(interaction.customId === 'btn_limpieza'){
      const dias = 14;
      const rows = db.prepare(`SELECT * FROM usuarios WHERE last_activity <= datetime('now', ?) ORDER BY last_activity ASC LIMIT 20`).all(`-${dias} days`);
      if(!rows.length) return interaction.reply({ content: `✅ Nadie lleva más de ${dias} días sin actividad.`, ephemeral: true });
      const texto = rows.map(r => {
        const d = Math.floor((Date.now() - new Date(r.last_activity).getTime())/86400000);
        return `• ${r.username} - ${d} días - 💬 ${r.mensajes} msgs`;
      }).join('\n');
      await interaction.reply({ embeds: [new EmbedBuilder().setTitle(`🧹 Limpieza - Más de ${dias} días`).setDescription(texto).setColor(0xED4245)], ephemeral: true });
      return;
    }
    if(interaction.customId === 'btn_config_regla'){
      if(!interaction.memberPermissions.has('Administrator')) return interaction.reply({ content: '❌ Solo admins.', ephemeral: true });
      const roles = interaction.guild.roles.cache.filter(r => !r.managed && r.name !== '@everyone').map(r => ({ label: r.name.slice(0,100), value: r.id })).slice(0,25);
      const row1 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_origen').setPlaceholder('1. Elige ROL ORIGEN').addOptions(roles));
      const row2 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_destino').setPlaceholder('2. Elige ROL DESTINO').addOptions(roles));
      const row3 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_condicion').setPlaceholder('3. Elige CONDICIÓN').addOptions([
        { label: '🎙️ Horas en Voz Activo', value: 'voz_activo' },
        { label: '💬 Cantidad de Mensajes', value: 'mensajes' },
        { label: '🏓 Pings Lanzados', value: 'pings_lanzados' },
        { label: '😴 Días SIN actividad', value: 'inactividad' },
      ]));
      creandoRegla.set(interaction.user.id, { guildId: interaction.guild.id });
      await interaction.reply({ content: '⚙️ **Crear nueva regla**', components: [row1, row2, row3], ephemeral: true });
      return;
    }
    if(interaction.customId === 'btn_config_avisos'){
      if(!interaction.memberPermissions.has('Administrator')) return interaction.reply({ content: '❌ Solo admins.', ephemeral: true });
      const canales = interaction.guild.channels.cache.filter(c => c.isTextBased()).map(c => ({ label: '#'+c.name.slice(0,95), value: c.id })).slice(0,25);
      const row = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('aviso_canal').setPlaceholder('Elige canal de avisos').addOptions(canales));
      await interaction.reply({ content: '🔔 **¿En qué canal mando los avisos?**', components: [row], ephemeral: true });
      return;
    }
    return;
  }
  if(interaction.isStringSelectMenu()){
    if(interaction.customId === 'aviso_canal'){
      db.prepare('INSERT INTO avisos_config (guild_id, canal_id) VALUES (?,?) ON CONFLICT(guild_id) DO UPDATE SET canal_id=excluded.canal_id').run(interaction.guild.id, interaction.values[0]);
      const cfg = db.prepare('SELECT * FROM avisos_config WHERE guild_id=?').get(interaction.guild.id);
      const modal = new ModalBuilder().setCustomId('aviso_modal').setTitle('Mensajes de Aviso');
      const rolInput = new TextInputBuilder().setCustomId('msg_rol').setLabel('Mensaje cuando cambia de ROL').setStyle(TextInputStyle.Paragraph).setRequired(true).setValue(cfg?.mensaje_rol || '@everyone 🎉 ¡{usuario} subió de {rol_origen} a {rol_destino}!');
      const apodoInput = new TextInputBuilder().setCustomId('msg_apodo').setLabel('Mensaje cuando cambia APODO').setStyle(TextInputStyle.Paragraph).setRequired(true).setValue(cfg?.mensaje_apodo || '@everyone ✏️ {usuario} se cambió el apodo de {apodo_viejo} a {apodo_nuevo}');
      modal.addComponents(new ActionRowBuilder().addComponents(rolInput), new ActionRowBuilder().addComponents(apodoInput));
      await interaction.showModal(modal);
      return;
    }
    const data = creandoRegla.get(interaction.user.id);
    if(!data) return;
    const valor = interaction.values[0];
    if(interaction.customId === 'regla_origen'){
      const rol = interaction.guild.roles.cache.get(valor);
      data.rol_origen = valor; data.rol_origen_nombre = rol.name;
      await interaction.reply({ content: `✅ Origen: **${rol.name}**`, ephemeral: true });
    }
    if(interaction.customId === 'regla_destino'){
      const rol = interaction.guild.roles.cache.get(valor);
      data.rol_destino = valor; data.rol_destino_nombre = rol.name;
      await interaction.reply({ content: `✅ Destino: **${rol.name}**`, ephemeral: true });
    }
    if(interaction.customId === 'regla_condicion'){
      data.condicion = valor;
      const modal = new ModalBuilder().setCustomId('regla_modal').setTitle('Cantidad y Tiempo');
      const cantInput = new TextInputBuilder().setCustomId('cantidad').setLabel('¿Cuánto debe cumplir? Ej: 3').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('3');
      const diasInput = new TextInputBuilder().setCustomId('dias').setLabel('¿En cuántos días? Ej: 7').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('7');
      modal.addComponents(new ActionRowBuilder().addComponents(cantInput), new ActionRowBuilder().addComponents(diasInput));
      await interaction.showModal(modal);
    }
    if(interaction.customId === 'regla_quitar'){
      const data2 = creandoRegla.get(interaction.user.id);
      if(!data2 || !data2.pendiente) return interaction.reply({ content: '❌ No hay regla pendiente.', ephemeral: true });
      const quitar = valor === '1' ? 1 : 0;
      db.prepare('UPDATE reglas SET quitar_si_no_cumple=? WHERE id=?').run(quitar, data2.pendiente);
      creandoRegla.delete(interaction.user.id);
      await interaction.reply({ content: `✅ **Regla creada!** ${data2.rol_origen_nombre} → ${data2.rol_destino_nombre}`, ephemeral: true });
    }
  }
  if(interaction.isModalSubmit() && interaction.customId === 'aviso_modal'){
    const msgRol = interaction.fields.getTextInputValue('msg_rol');
    const msgApodo = interaction.fields.getTextInputValue('msg_apodo');
    db.prepare('UPDATE avisos_config SET mensaje_rol=?, mensaje_apodo=? WHERE guild_id=?').run(msgRol, msgApodo, interaction.guild.id);
    await interaction.reply({ content: `✅ **Avisos guardados!**`, ephemeral: true });
    return;
  }
  if(interaction.isModalSubmit() && interaction.customId === 'regla_modal'){
    const data = creandoRegla.get(interaction.user.id);
    const cantidad = parseInt(interaction.fields.getTextInputValue('cantidad'));
    const dias = parseInt(interaction.fields.getTextInputValue('dias'));
    if(!data?.rol_origen || !data?.rol_destino || !data?.condicion) return interaction.reply({ content: '❌ Te faltó elegir rol o condición.', ephemeral: true });
    const info = db.prepare('INSERT INTO reglas (guild_id, rol_origen_id, rol_origen_nombre, rol_destino_id, rol_destino_nombre, condicion, cantidad, dias) VALUES (?,?,?,?,?,?,?,?)').run(data.guildId, data.rol_origen, data.rol_origen_nombre, data.rol_destino, data.rol_destino_nombre, data.condicion, cantidad, dias);
    data.pendiente = info.lastInsertRowid; data.cantidad = cantidad; data.dias = dias;
    creandoRegla.set(interaction.user.id, data);
    const rowQuitar = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_quitar').setPlaceholder('¿Quitar rol si deja de cumplir?').addOptions([
      { label: '✅ Sí, quitar y devolver', value: '1' },
      { label: '❌ No, que se quede', value: '0' },
    ]));
    await interaction.reply({ content: 'Último paso: ¿Quitar rol si deja de cumplir?', components: [rowQuitar], ephemeral: true });
  }
  if(interaction.isChatInputCommand()){
    if(interaction.commandName === 'perfil'){
      await interaction.deferReply();
      const u = getUser(interaction.user.id, interaction.user.username);
      const mis = db.prepare('SELECT logro_id FROM logros_usuario WHERE user_id=?').all(interaction.user.id).map(r=>r.logro_id);
      await interaction.editReply(`**${u.username}**\n💬 ${u.mensajes}\n🏆 Logros: ${mis.length}/${LOGROS.length}\n🎙️ Voz: ${((u.voz_activo_seg||0)/3600).toFixed(2)}h`);
    }
    if(interaction.commandName === 'ver-reglas'){
      const reglas = db.prepare('SELECT * FROM reglas WHERE guild_id=? AND activo=1').all(interaction.guild.id);
      if(!reglas.length) return interaction.reply({ content: 'No hay reglas aún.', ephemeral: true });
      const texto = reglas.map(r => `**ID ${r.id}** - ${r.rol_origen_nombre} → ${r.rol_destino_nombre}`).join('\n');
      await interaction.reply({ content: texto, ephemeral: true });
    }
    if(interaction.commandName === 'borrar-regla'){
      const id = interaction.options.getInteger('id');
      db.prepare('DELETE FROM reglas WHERE id=? AND guild_id=?').run(id, interaction.guild.id);
      await interaction.reply({ content: `🗑️ Regla ${id} borrada.`, ephemeral: true });
    }
    if(interaction.commandName === 'limpieza'){
      const dias = interaction.options.getInteger('dias') || 14;
      const rows = db.prepare(`SELECT * FROM usuarios WHERE last_activity <= datetime('now', ?) ORDER BY last_activity ASC LIMIT 20`).all(`-${dias} days`);
      if(!rows.length) return interaction.reply({ content: `✅ Nadie lleva más de ${dias} días.`, ephemeral: true });
      const texto = rows.map(r => `• ${r.username} - 💬 ${r.mensajes}`).join('\n');
      await interaction.reply({ embeds: [new EmbedBuilder().setTitle(`🧹 Limpieza`).setDescription(texto).setColor(0xED4245)], ephemeral: true });
    }
  }
});

// ================= MOTOR REGLAS =================
async function revisarRoles(){
  const reglas = db.prepare('SELECT * FROM reglas WHERE activo=1').all();
  for(const regla of reglas){
    const guild = client.guilds.cache.get(regla.guild_id);
    if(!guild) continue;
    const rolOrigen = guild.roles.cache.get(regla.rol_origen_id);
    const rolDestino = guild.roles.cache.get(regla.rol_destino_id);
    if(!rolOrigen || !rolDestino) continue;
    if(regla.condicion === 'inactividad'){
      const inactivos = db.prepare(`SELECT user_id FROM usuarios WHERE last_activity <= datetime('now', ?)`).all(`-${regla.cantidad} days`);
      for(const u of inactivos){
        try{
          const member = await guild.members.fetch(u.user_id);
          if(member.roles.cache.has(rolOrigen.id) && !member.roles.cache.has(rolDestino.id)){
            await member.roles.remove(rolOrigen); await member.roles.add(rolDestino);
            enviarAviso(guild, 'rol', { userId: member.id, username: member.user.username, rolOrigen: rolOrigen.name, rolDestino: rolDestino.name });
          }
        }catch(e){}
      }
      continue;
    }
    let cumplen = [];
    if(regla.condicion.startsWith('voz_')){
      const tipo = regla.condicion === 'voz_activo' ? 'activo' : regla.condicion === 'voz_mute' ? 'mute' : 'sordo';
      cumplen = db.prepare(`SELECT user_id FROM voz_logs WHERE tipo=? AND fecha >= datetime('now', ?) GROUP BY user_id HAVING SUM(segundos) >= ?`).all(tipo, `-${regla.dias} days`, regla.cantidad * 3600).map(r=>r.user_id);
    } else {
      const campoPermitido = ['mensajes','pings_lanzados'].includes(regla.condicion) ? regla.condicion : 'mensajes';
      cumplen = db.prepare(`SELECT user_id FROM usuarios WHERE ${campoPermitido} >= ?`).all(regla.cantidad).map(r=>r.user_id);
    }
    for(const userId of cumplen){
      try{
        const member = await guild.members.fetch(userId);
        if(member.roles.cache.has(rolOrigen.id) && !member.roles.cache.has(rolDestino.id)){
          await member.roles.remove(rolOrigen); await member.roles.add(rolDestino);
          enviarAviso(guild, 'rol', { userId: member.id, username: member.user.username, rolOrigen: rolOrigen.name, rolDestino: rolDestino.name });
        }
      }catch(e){}
    }
  }
}
cron.schedule('0 * * * *', revisarRoles);
cron.schedule('0 * * * *', revisarMuertos);
setTimeout(revisarMuertos, 10000);
cron.schedule('0 * * * *', async () => {
  for (const guild of client.guilds.cache.values()) {
    for (const [, member] of guild.members.cache) {
      if (member.user.bot) continue;
      await revisarRolesUnicos(guild, member);
    }
  }
});
cron.schedule('*/5 * * * *', async () => {
  for (const guild of client.guilds.cache.values()) {
    for (const [userId] of sesiones) {
      try {
        const member = await guild.members.fetch(userId).catch(()=>null);
        if (!member) continue;
        await revisarRolesUnicos(guild, member);
      } catch(e){}
    }
  }
});

// ================= READY =================
client.once('ready', async () => {
  console.log(`✅ Conectado como ${client.user.tag}`);
  const rest = new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(Routes.applicationCommands(client.user.id), { body: [] });
    console.log('🧹 Comandos globales borrados - ya no habrá duplicados');
  } catch(e){ console.log('Error limpiando globales:', e.message); }
  for (const guild of client.guilds.cache.values()) {
    try { await guild.members.fetch(); } catch(e){}
    for (const channel of guild.channels.cache.values()) {
      if (channel.isVoiceBased && channel.isVoiceBased()) {
        for (const [, member] of channel.members) {
          if (member.user.bot) continue;
          const estado = getEstadoVoice(member);
          sesiones.set(member.id, { inicio: Date.now(), estado });
        }
      }
    }
  }
  const cmds = [
    new SlashCommandBuilder().setName('panel').setDescription('Abrir menú clickeable del bot'),
    new SlashCommandBuilder().setName('perfil').setDescription('Ver tu perfil'),
    new SlashCommandBuilder().setName('config-regla').setDescription('Crear regla de rol con menús (Admin)'),
    new SlashCommandBuilder().setName('config-avisos').setDescription('Configurar mensajes de @everyone (Admin)'),
    new SlashCommandBuilder().setName('ver-reglas').setDescription('Ver reglas activas'),
    new SlashCommandBuilder().setName('borrar-regla').setDescription('Borrar una regla').addIntegerOption(o=>o.setName('id').setDescription('ID de la regla').setRequired(true)),
    new SlashCommandBuilder().setName('limpieza').setDescription('Ver usuarios sin actividad').addIntegerOption(o=>o.setName('dias').setDescription('Días sin actividad').setRequired(false)),
  ].map(c=>c.toJSON());
  for (const guild of client.guilds.cache.values()) {
    try { await rest.put(Routes.applicationGuildCommands(client.user.id, guild.id), {body: cmds}); console.log(`✅ Comandos en ${guild.name} - solo 1 vez`); } catch(e){ console.log('Error comandos en '+guild.name, e.message) }
  }
});

http.createServer((req, res) => { res.writeHead(200); res.end('Bot de actividad online'); }).listen(process.env.PORT || 3000);
client.login(process.env.DISCORD_TOKEN);
