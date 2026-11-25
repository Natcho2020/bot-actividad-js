require('dotenv').config();
const { Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, SlashCommandBuilder, REST, Routes, ButtonBuilder, ButtonStyle } = require('discord.js');
const { db, getUser, add, tocarActividad } = require('./db');
const cron = require('node-cron');

// ================= TABLAS =================
db.exec(`
CREATE TABLE IF NOT EXISTS avisos_config (
  guild_id TEXT PRIMARY KEY,
  canal_id TEXT,
  mensaje_rol TEXT DEFAULT '@everyone 🎉 ¡{usuario} subió de {rol_origen} a {rol_destino}!',
  mensaje_apodo TEXT DEFAULT '@everyone ✏️ {usuario} se cambió el apodo de {apodo_viejo} a {apodo_nuevo}',
  avisar_rol INTEGER DEFAULT 1,
  avisar_apodo INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS logros (
  id TEXT PRIMARY KEY,
  nombre TEXT,
  emoji TEXT,
  descripcion TEXT,
  prioridad INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS logros_usuario (
  user_id TEXT,
  logro_id TEXT,
  fecha TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id, logro_id)
);
CREATE TABLE IF NOT EXISTS stats_acciones (
  user_id TEXT PRIMARY KEY,
  mensajes INTEGER DEFAULT 0,
  reacciones INTEGER DEFAULT 0,
  pings_lanzados INTEGER DEFAULT 0,
  entradas_voz INTEGER DEFAULT 0,
  entradas_voz_noche INTEGER DEFAULT 0,
  anotaciones INTEGER DEFAULT 0,
  anotaciones_tanque INTEGER DEFAULT 0,
  anotaciones_healer INTEGER DEFAULT 0,
  anotaciones_dps INTEGER DEFAULT 0,
  cancelaciones INTEGER DEFAULT 0,
  pings_creados INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pings_creados (
  mensaje_id TEXT PRIMARY KEY,
  creador_id TEXT,
  creador_nombre TEXT,
  cancelaciones INTEGER DEFAULT 0,
  anotaciones INTEGER DEFAULT 0,
  ya_premiado INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS rachas (
  user_id TEXT PRIMARY KEY,
  ultimo_dia TEXT,
  racha_actual INTEGER DEFAULT 0,
  mejor_racha INTEGER DEFAULT 0
);
`);

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildMessageReactions
  ]
});

// ================= LOGROS - 32 MISIONES - SOLO 3 ICONOS =================
const LOGROS = [
  { id: 'primer_paso', nombre: 'Primer Paso', emoji: '👋', descripcion: 'Manda tu primer mensaje', prioridad: 1 },
  { id: 'conversador', nombre: 'Conversador', emoji: '💬', descripcion: '50 mensajes', prioridad: 2 },
  { id: 'reactivo', nombre: 'Reactivo', emoji: '👍', descripcion: 'Reacciona 20 veces', prioridad: 2 },
  { id: 'voz_activa', nombre: 'Voz Activa', emoji: '🎙️', descripcion: 'Entra a voz 1 vez', prioridad: 3 },
  { id: 'ping_master', nombre: 'Ping Master', emoji: '🏓', descripcion: 'Lanza 10 pings', prioridad: 3 },
  { id: 'charlatan', nombre: 'Charlatán', emoji: '🗣️', descripcion: '200 mensajes', prioridad: 3 },
  { id: 'tanque_fiel', nombre: 'Tanque Fiel', emoji: '🛡️', descripcion: 'Apúntate 5 veces como Tanque', prioridad: 4 },
  { id: 'sanador', nombre: 'Sanador', emoji: '💚', descripcion: 'Apúntate 5 veces como Healer', prioridad: 4 },
  { id: 'dps', nombre: 'DPS', emoji: '⚔️', descripcion: 'Apúntate 10 veces como DPS', prioridad: 4 },
  { id: 'cazador_reacciones', nombre: 'Cazador de Reacciones', emoji: '❤️', descripcion: 'Reacciona 50 veces', prioridad: 4 },
  { id: 'fiel_voz', nombre: 'Fiel de Voz', emoji: '🎤', descripcion: 'Entra a voz 10 veces', prioridad: 5 },
  { id: 'ayudante', nombre: 'Ayudante', emoji: '🤝', descripcion: 'Apúntate 10 veces a cualquier ping', prioridad: 5 },
  { id: 'convocador', nombre: 'Convocador', emoji: '📢', descripcion: 'Crea tu primer ping', prioridad: 5 },
  { id: 'popular', nombre: 'Popular', emoji: '🔥', descripcion: 'Que te pinguen 20 veces', prioridad: 5 },
  { id: 'fantasma', nombre: 'Fantasma', emoji: '👻', descripcion: 'Vuelve después de 7 días sin actividad', prioridad: 5 },
  { id: 'buho', nombre: 'Búho', emoji: '🌙', descripcion: 'Entra a voz después de las 00:00', prioridad: 6 },
  { id: 'lider_grupo', nombre: 'Líder de Grupo', emoji: '📣', descripcion: 'Crea 5 pings', prioridad: 6 },
  { id: 'madrugador', nombre: 'Madrugador', emoji: '🌅', descripcion: 'Entra a voz entre 06:00 y 08:00', prioridad: 6 },
  { id: 'tanque_acero', nombre: 'Tanque de Acero', emoji: '🦾', descripcion: 'Anotarte 15 veces como Tanque', prioridad: 6 },
  { id: 'angel_guardian', nombre: 'Ángel Guardián', emoji: '😇', descripcion: 'Anotarte 15 veces como Healer', prioridad: 6 },
  { id: 'asesino', nombre: 'Asesino', emoji: '🗡️', descripcion: 'Anotarte 25 veces como DPS', prioridad: 6 },
  { id: 'insomne', nombre: 'Insomne', emoji: '🔥', descripcion: 'Entra a voz 5 noches seguidas', prioridad: 7 },
  { id: 'ping_perfecto', nombre: 'Ping Perfecto', emoji: '⭐', descripcion: 'Crea 3 pings sin que nadie cancele', prioridad: 7 },
  { id: 'noctambulo', nombre: 'Noctámbulo', emoji: '🦉', descripcion: 'Entra a voz 3 noches seguidas', prioridad: 7 },
  { id: 'racha_7', nombre: 'Racha 7 Días', emoji: '📅', descripcion: 'Manda mensaje 7 días seguidos', prioridad: 7 },
  { id: 'asistencia_perfecta', nombre: 'Asistencia Perfecta', emoji: '🎯', descripcion: 'Apúntate 20 veces y nunca canceles', prioridad: 8 },
  { id: 'comandante', nombre: 'Comandante BTD', emoji: '🎖️', descripcion: 'Crea 10 pings', prioridad: 8 },
  { id: 'leyenda_chat', nombre: 'Leyenda del Chat', emoji: '💎', descripcion: '500 mensajes', prioridad: 8 },
  { id: 'leyenda_mazmorra', nombre: 'Leyenda de la Masmorra', emoji: '👑', descripcion: 'Consigue Tanque + Healer + DPS', prioridad: 9 },
  { id: 'ping_lleno', nombre: 'Ping Lleno', emoji: '🔥', descripcion: 'Llena un ping con 20 personas', prioridad: 9 },
  { id: 'siempre_presente', nombre: 'Siempre Presente', emoji: '✅', descripcion: 'Manda mensaje 30 días seguidos', prioridad: 9 },
  { id: 'leyenda', nombre: 'Leyenda BTD', emoji: '👑', descripcion: 'Consigue 8 logros', prioridad: 10 },
];
for (const l of LOGROS) {
  db.prepare('INSERT OR IGNORE INTO logros (id, nombre, emoji, descripcion, prioridad) VALUES (?,?,?,?,?)').run(l.id, l.nombre, l.emoji, l.descripcion, l.prioridad);
}

function sumarAccion(userId, campo, cantidad = 1) {
  db.prepare('INSERT INTO stats_acciones (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING').run(userId);
  db.prepare(`UPDATE stats_acciones SET ${campo} = ${campo} + ? WHERE user_id=?`).run(cantidad, userId);
  return db.prepare('SELECT * FROM stats_acciones WHERE user_id=?').get(userId);
}

// ================= VOZ SESIONES =================
const sesiones = new Map();
function getEstadoVoice(state){
  const v = state.voice || state;
  if(v.deaf || v.selfDeaf) return 'sordo';
  if(v.mute || v.selfMute) return 'mute';
  return 'activo';
}
function cerrarSesion(userId, username){
  const s = sesiones.get(userId);
  if(!s) return;
  const segundos = Math.floor((Date.now() - s.inicio)/1000);
  if(segundos > 5){
    const campo = s.estado === 'activo' ? 'voz_activo_seg' : s.estado === 'mute' ? 'voz_mute_seg' : 'voz_sordo_seg';
    add(userId, username, campo, segundos);
    db.prepare('INSERT INTO voz_logs (user_id, tipo, segundos) VALUES (?,?,?)').run(userId, s.estado, segundos);
  }
  sesiones.delete(userId);
}

// ================= CANAL DE AVISOS =================
async function getCanalAvisos(guild) {
  const cfg = db.prepare('SELECT * FROM avisos_config WHERE guild_id=?').get(guild.id);
  if (cfg?.canal_id) {
    const c = guild.channels.cache.get(cfg.canal_id) || await guild.channels.fetch(cfg.canal_id).catch(()=>null);
    if (c) return c;
  }
  if (guild.systemChannel) return guild.systemChannel;
  const general = guild.channels.cache.find(c => c.isTextBased && c.isTextBased() && (c.name === 'general' || c.name === 'chat-general' || c.name === 'chat'));
  return general || null;
}

// ================= ROL MUERTO - 7 DÍAS SIN ACTIVIDAD =================
async function revisarMuertos() {
  for (const guild of client.guilds.cache.values()) {
    try {
      let rolMuerto = guild.roles.cache.find(r => r.name === 'Muerto');
      if (!rolMuerto) {
        rolMuerto = await guild.roles.create({
          name: 'Muerto',
          color: 0x2B2D31,
          reason: 'Rol para inactivos 7 días',
          hoist: true,
          mentionable: false,
        });
        console.log(`Rol Muerto creado en ${guild.name}`);
      }
      const muertos = db.prepare(`SELECT * FROM usuarios WHERE last_activity <= datetime('now', '-7 days')`).all();
      for (const u of muertos) {
        try {
          const member = await guild.members.fetch(u.user_id).catch(()=>null);
          if (!member || member.user.bot) continue;
          if (member.permissions.has('Administrator')) continue;
          if (!member.roles.cache.has(rolMuerto.id)) {
            await member.roles.add(rolMuerto);
            const dias = Math.floor((Date.now() - new Date(u.last_activity).getTime()) / 86400000);
            console.log(`💀 ${member.user.username} ahora es Muerto - ${dias} días sin actividad`);
            const canal = await getCanalAvisos(guild);
            if (canal) {
              await canal.send({
                content: `@everyone 💀 **${member.user.username}** se convirtió en **Muerto**... lleva **${dias} días** sin aparecer en el Discord. ¿Alguien lo extraña?`,
                allowedMentions: { parse: ['everyone', 'users'] }
              }).catch(()=>{});
            }
          }
        } catch(e){}
      }
      const vivos = db.prepare(`SELECT * FROM usuarios WHERE last_activity > datetime('now', '-7 days')`).all();
      for (const u of vivos) {
        try {
          const member = await guild.members.fetch(u.user_id).catch(()=>null);
          if (!member || member.user.bot) continue;
          if (member.roles.cache.has(rolMuerto.id)) {
            await member.roles.remove(rolMuerto);
            console.log(`✅ ${member.user.username} revivió - se le quitó Muerto`);
          }
        } catch(e){}
      }
    } catch(e){ console.log('Error revisarMuertos:', e.message); }
  }
}

async function revivirSiEsMuerto(guild, userId) {
  try {
    if (!guild) return;
    const member = await guild.members.fetch(userId).catch(()=>null);
    if (!member) return;
    const rolMuerto = guild.roles.cache.find(r => r.name === 'Muerto');
    if (rolMuerto && member.roles.cache.has(rolMuerto.id)) {
      await member.roles.remove(rolMuerto);
      console.log(`✅ ${member.user.username} revivió hablando`);
    }
  } catch(e){}
}

// ================= ROLES ÚNICOS - SOLO 5 =================
async function revisarRolesUnicos(guild, member) {
  try {
    const u = getUser(member.id, member.user.username);
    const stats = db.prepare('SELECT * FROM stats_acciones WHERE user_id=?').get(member.id) || {};
    const misLogros = db.prepare('SELECT COUNT(*) as c FROM logros_usuario WHERE user_id=?').get(member.id).c;
    let segundosHoy = 0;
    try {
      const row = db.prepare(`
        SELECT SUM(segundos) as total FROM voz_logs 
        WHERE user_id = ? AND tipo = 'activo' 
        AND date(fecha, 'localtime') = date('now', 'localtime')
      `).get(member.id);
      segundosHoy = row?.total || 0;
    } catch(e) {}
    const sesionActual = sesiones.get(member.id);
    if (sesionActual && sesionActual.estado === 'activo') {
      segundosHoy += Math.floor((Date.now() - sesionActual.inicio) / 1000);
    }
    const rolesUnicos = [
      { nombre: 'Miembro Activo', color: 0xFEE75C, condicion: (u.voz_activo_seg || 0) >= 3600 },
      { nombre: 'Veterano de Voz', color: 0xE67E22, condicion: segundosHoy >= 36000 },
      { nombre: 'Guardián de la Noche', color: 0x9B59B6, condicion: (stats.entradas_voz_noche || 0) >= 5 },
      { nombre: 'Comandante', color: 0xE74C3C, condicion: (stats.pings_creados || 0) >= 10 },
      { nombre: 'Leyenda BTD', color: 0xFFD700, condicion: misLogros >= 15 },
    ];
    for (const ru of rolesUnicos) {
      if (!ru.condicion) continue;
      let rol = guild.roles.cache.find(r => r.name === ru.nombre);
      if (!rol) {
        rol = await guild.roles.create({ name: ru.nombre, color: ru.color, reason: 'Rol único', hoist: true });
        console.log(`Rol único creado: ${ru.nombre}`);
      }
      if (!member.roles.cache.has(rol.id)) {
        await member.roles.add(rol);
        console.log(`${member.user.username} consiguió rol único: ${ru.nombre}`);
        const canal = await getCanalAvisos(guild);
        if (canal) {
          await canal.send(`🎉 ¡<@${member.id}> consiguió el rol único **${ru.nombre}**!`).catch(()=>{});
        }
      }
    }
  } catch(e) { console.log('Error roles únicos:', e.message); }
}

async function revisarRacha(guild, userId, username) {
  const hoy = new Date().toISOString().slice(0,10);
  let r = db.prepare('SELECT * FROM rachas WHERE user_id=?').get(userId);
  if (!r) {
    db.prepare('INSERT INTO rachas (user_id, ultimo_dia, racha_actual) VALUES (?,?,1)').run(userId, hoy, 1);
    return 1;
  }
  if (r.ultimo_dia === hoy) return r.racha_actual;
  const ayer = new Date(Date.now() - 86400000).toISOString().slice(0,10);
  let nuevaRacha = 1;
  if (r.ultimo_dia === ayer) nuevaRacha = r.racha_actual + 1;
  db.prepare('UPDATE rachas SET ultimo_dia=?, racha_actual=?, mejor_racha=MAX(mejor_racha,?) WHERE user_id=?').run(hoy, nuevaRacha, nuevaRacha, userId);
  if (nuevaRacha >= 7) await darLogro(guild, userId, username, 'racha_7');
  if (nuevaRacha >= 30) await darLogro(guild, userId, username, 'siempre_presente');
  return nuevaRacha;
}

async function darLogro(guild, userId, username, logroId) {
  if (!guild) return;
  const ya = db.prepare('SELECT * FROM logros_usuario WHERE user_id=? AND logro_id=?').get(userId, logroId);
  if (ya) return;
  const logro = LOGROS.find(l => l.id === logroId);
  if (!logro) return;
  db.prepare('INSERT INTO logros_usuario (user_id, logro_id) VALUES (?,?)').run(userId, logroId);
  try {
    const member = await guild.members.fetch(userId);
    const misIds = db.prepare('SELECT logro_id FROM logros_usuario WHERE user_id=?').all(userId).map(r => r.logro_id);
    const misLogros = misIds.map(id => LOGROS.find(l => l.id === id)).filter(Boolean);
    misLogros.sort((a,b) => b.prioridad - a.prioridad);
    const vistos = new Set();
    const top = [];
    for (const l of misLogros) {
      if (vistos.has(l.emoji)) continue;
      vistos.add(l.emoji);
      top.push(l);
      if (top.length >= 3) break;
    }
    const emojisTexto = top.map(l => l.emoji).join('');
    let nombreLimpio = (member.nickname || member.user.username)
      .replace(/^\[.*?\] /, '')
      .replace(/^\[Nv \d+ .*?\] /, '')
      .replace(/\s+[🌱⚔️🛡️🦾🗡️🔥👑📢📣🎖️🎙️🎤🌙💚💬🏓👍🤝🎯⭐💎🏆✅👻🌅🦉📅😇❤️🗣️]+\s*$/, '')
      .replace(/\s+\[.*?\]\s*$/, '')
      .trim();
    if (!nombreLimpio) nombreLimpio = member.user.username;
    let nuevoApodo = `${nombreLimpio} ${emojisTexto}`;
    await member.setNickname(nuevoApodo).catch(()=>{});
    await revisarRolesUnicos(guild, member);
    const canal = await getCanalAvisos(guild);
    if (canal) {
      await canal.send(`🎉 ¡<@${userId}> consiguió el logro **${logro.emoji} ${logro.nombre}**! Ahora es **${nuevoApodo}**`).catch(()=>{});
    }
    console.log(`Logro: ${username} consiguió ${logro.emoji} ${logro.nombre} -> ${nuevoApodo}`);
    if (misIds.length >= 8 && !misIds.includes('leyenda')) await darLogro(guild, userId, username, 'leyenda');
  } catch(e){ console.log('Error darLogro:', e.message); }
}

// ================= AVISOS DE REGLAS =================
async function enviarAviso(guild, tipo, datos){
  try{
    const cfg = db.prepare('SELECT * FROM avisos_config WHERE guild_id=?').get(guild.id);
    if(!cfg || !cfg.canal_id) return;
    if(tipo === 'rol' && !cfg.avisar_rol) return;
    if(tipo === 'apodo' && !cfg.avisar_apodo) return;
    const canal = guild.channels.cache.get(cfg.canal_id) || await guild.channels.fetch(cfg.canal_id).catch(()=>null);
    if(!canal) return;
    let texto = tipo === 'rol' ? cfg.mensaje_rol : cfg.mensaje_apodo;
    texto = texto
      .replaceAll('{usuario}', `<@${datos.userId}>`)
      .replaceAll('{nombre}', datos.username || '')
      .replaceAll('{rol_origen}', datos.rolOrigen || '')
      .replaceAll('{rol_destino}', datos.rolDestino || '')
      .replaceAll('{apodo_viejo}', datos.apodoViejo || 'sin apodo')
      .replaceAll('{apodo_nuevo}', datos.apodoNuevo || 'sin apodo');
    await canal.send({ content: texto, allowedMentions: { parse: ['everyone', 'users'] } });
  }catch(e){}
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
  add(msg.author.id, msg.author.username, 'mensajes', 1);
  const stats = sumarAccion(msg.author.id, 'mensajes', 1);
  await revisarRacha(msg.guild, msg.author.id, msg.author.username);
  if (stats.mensajes === 1) await darLogro(msg.guild, msg.author.id, msg.author.username, 'primer_paso');
  if (stats.mensajes === 50) await darLogro(msg.guild, msg.author.id, msg.author.username, 'conversador');
  if (stats.mensajes === 200) await darLogro(msg.guild, msg.author.id, msg.author.username, 'charlatan');
  if (stats.mensajes === 500) await darLogro(msg.guild, msg.author.id, msg.author.username, 'leyenda_chat');
  if (msg.mentions.users.size > 0) {
    const s2 = sumarAccion(msg.author.id, 'pings_lanzados', msg.mentions.users.size);
    if (s2.pings_lanzados >= 10) await darLogro(msg.guild, msg.author.id, msg.author.username, 'ping_master');
    add(msg.author.id, msg.author.username, 'pings_lanzados', msg.mentions.users.size);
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
  enviarAviso(newMember.guild, 'apodo', {
    userId: newMember.id,
    username: newMember.user.username,
    apodoViejo: oldMember.nickname || oldMember.user.username,
    apodoNuevo: newMember.nickname || newMember.user.username
  });
});

// ================= INTERACCIONES / PANEL =================
const creandoRegla = new Map();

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
        const diasSinAct = r.last_activity ? Math.floor((Date.now() - new Date(r.last_activity).getTime()) / 86400000) : 999;
        return `**${i+1}.** ${r.username} - 💬 ${r.mensajes} | 🏓 ${r.pings_lanzados} | 🎙️ ${((r.voz_activo_seg||0)/3600).toFixed(2)}h | 😴 ${diasSinAct}d`;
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
    if(interaction.commandName === 'tabla'){
      await interaction.deferReply();
      const rows = db.prepare('SELECT * FROM usuarios ORDER BY mensajes DESC LIMIT 10').all();
      const texto = rows.map((r,i)=> `**${i+1}.** ${r.username} - 💬 ${r.mensajes}`).join('\n');
      await interaction.editReply({ embeds: [new EmbedBuilder().setTitle('📊 Tabla').setDescription(texto || 'Sin datos').setColor(0x5865F2)] });
    }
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
      cumplen = db.prepare(`SELECT user_id FROM usuarios WHERE ${regla.condicion} >= ?`).all(regla.cantidad).map(r=>r.user_id);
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

// ================= READY - CORRECCIÓN DUPLICADOS =================
client.once('ready', async () => {
  console.log(`✅ Conectado como ${client.user.tag}`);

  // CORRECCIÓN: Borrar comandos globales viejos que hacen que /tabla aparezca 2 veces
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
    new SlashCommandBuilder().setName('tabla').setDescription('Ver tabla de actividad'),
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

const http = require('http');
http.createServer((req, res) => { res.writeHead(200); res.end('Bot de actividad online'); }).listen(process.env.PORT || 3000);
client.login(process.env.DISCORD_TOKEN);
