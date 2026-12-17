require('dotenv').config();
const fs = require('fs');
const { Client, GatewayIntentBits, EmbedBuilder, PermissionsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } = require('discord.js');
const { db, getUser, add, tocarActividad, setCampo, getAllUsers, resetCampo } = require('./db');

// --- MIGRACION ---
try {
  const count = db.prepare('SELECT COUNT(*) as c FROM usuarios').get().c;
  if (count === 0 && fs.existsSync('actividad.json')) {
    const j = JSON.parse(fs.readFileSync('actividad.json', 'utf8'));
    for (const [id, u] of Object.entries(j.users || {})) {
      db.prepare(`INSERT OR REPLACE INTO usuarios (user_id, username, mensajes, pings_lanzados, pings_recibidos, voz_activo_seg, voz_mute_seg, voz_madrugada_seg, puntos_dia, puntos_semana, puntos_mes, logros, nombre_base, rol_tanque, rol_healer, rol_dps, rol_soporte, asistencia_racha, asistencia_total, roles_guardados) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, u.nombre_base || 'desconocido', u.mensajes||0, u.pings_creados||0, u.pings_anotados||0,
        (u.voz_min_activo||0)*60, (u.voz_min_mute||0)*60, (u.voz_madrugada_min||0)*60,
        u.puntos_dia||0, u.puntos_semana||0, u.puntos_mes||0,
        JSON.stringify(u.logros||[]), u.nombre_base||'', u.rol_tanque||0, u.rol_healer||0, u.rol_dps||0, u.rol_soporte||0,
        u.asistencia_racha||0, u.asistencia_total||0, JSON.stringify(u.roles_guardados||[])
      );
    }
    console.log(`[MIGRACION] Importados ${Object.keys(j.users||{}).length} usuarios`);
  }
} catch(e) { console.log('[MIGRACION ERROR]', e.message); }

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const CANAL_GENERAL_ID = process.env.CANAL_GENERAL_ID;
const ID_BOT_PINGS = process.env.ID_BOT_PINGS;

// --- AUTO-COMMIT A GITHUB ---
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const GITHUB_REPO = process.env.GITHUB_REPO || 'Natcho2020/bot-actividad-js';
const GITHUB_BRANCH = 'main';
let guardandoGithub = false;

async function subirAGitHub() {
  if (!GITHUB_TOKEN || !GITHUB_REPO || guardandoGithub) return;
  guardandoGithub = true;
  try {
    const users = {};
    for (const u of getAllUsers()) {
      let logros = u.logros;
      if (typeof logros === 'string') { try { logros = JSON.parse(logros); } catch { logros = []; } }
      users[u.user_id] = {
        mensajes: u.mensajes,
        voz_min_activo: Math.floor(u.voz_activo_seg / 60),
        voz_min_mute: Math.floor(u.voz_mute_seg / 60),
        voz_madrugada_min: Math.floor(u.voz_madrugada_seg / 60),
        pings_creados: u.pings_lanzados,
        pings_anotados: u.pings_recibidos,
        rol_tanque: u.rol_tanque,
        rol_healer: u.rol_healer,
        rol_dps: u.rol_dps,
        rol_soporte: u.rol_soporte,
        logros: logros,
        puntos_semana: u.puntos_semana,
        puntos_mes: u.puntos_mes,
        puntos_dia: u.puntos_dia,
        ultima_actividad: u.last_activity ? new Date(u.last_activity).getTime() : Date.now(),
        nombre_base: u.nombre_base || '',
        asistencia_racha: u.asistencia_racha,
        asistencia_total: u.asistencia_total,
        roles_guardados: u.roles_guardados
      };
    }
    const contenido = JSON.stringify({ users }, null, 2);
    const base64 = Buffer.from(contenido).toString('base64');
    const getRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/actividad.json?ref=${GITHUB_BRANCH}`, {
      headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github.v3+json' }
    });
    let sha = null;
    if (getRes.ok) { const j = await getRes.json(); sha = j.sha; }
    const putRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/actividad.json`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Auto-save actividad ${new Date().toISOString()}`, content: base64, sha: sha, branch: GITHUB_BRANCH })
    });
    if (putRes.ok) console.log('[GITHUB] actividad.json actualizado');
    else console.log('[GITHUB ERROR]', (await putRes.text()).slice(0,500));
  } catch(e) { console.log('[GITHUB ERROR]', e.message); }
  guardandoGithub = false;
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessageReactions]
});

const PUNTOS = { mensaje: 1, voz_activo_min: 3, voz_muteado_min: 1, anotarse_ping: 30, crear_ping: 50 };
const puntosPorPrioridad = (p) => ({1:10, 2:25, 3:50, 4:100, 5:200}[p] || 10);

const LOGROS = [
  { id:'primer_paso', nombre:'Primer Paso', emoji:'✨', prio:1, desc:'Mandó su primer mensaje', frase:'Mandó su primer mensaje, bienvenido' },
  { id:'conversador', nombre:'Conversador', emoji:'💬', prio:2, desc:'50 mensajes', frase:'50 mensajes, ya no se calla' },
  { id:'charlatan', nombre:'Charlatán', emoji:'🗣️', prio:3, desc:'200 mensajes', frase:'200 mensajes, habla más que todos' },
  { id:'leyenda_chat', nombre:'Leyenda del Chat', emoji:'👑', prio:5, desc:'500 mensajes', frase:'500 mensajes, el dueño del chat' },
  { id:'miembro_activo', nombre:'Miembro Activo', emoji:'✅', prio:1, desc:'1 hora en voz activa', frase:'1 hora en voz activa, ya es parte de la comunidad' },
  { id:'alma_canal', nombre:'Alma del Canal', emoji:'🎤', prio:2, desc:'5 horas en voz', frase:'5 horas en voz, siempre está' },
  { id:'voz_pueblo', nombre:'Voz del Pueblo', emoji:'🔊', prio:3, desc:'20 horas en voz', frase:'20 horas en voz, vive acá' },
  { id:'insomne', nombre:'Insomne', emoji:'🌙', prio:4, desc:'3h voz 00:00-05:00', frase:'3 horas en voz de madrugada, ¿duermes?' },
  { id:'convocador', nombre:'Convocador', emoji:'📣', prio:1, desc:'Creó su primer ping', frase:'Creó su primer ping, el que inicia todo' },
  { id:'lider_grupo', nombre:'Líder de Grupo', emoji:'🛡️', prio:2, desc:'3 pings creados', frase:'3 pings creados, ya lidera' },
  { id:'maratonista', nombre:'Maratonista', emoji:'🏃', prio:3, desc:'10 pings creados', frase:'10 pings creados, no para' },
  { id:'comandante', nombre:'Comandante', emoji:'🔴', prio:5, desc:'20 pings creados', frase:'20 pings creados, el jefe' },
  { id:'leyenda_convocador', nombre:'Leyenda Convocador', emoji:'🎤👑', prio:5, desc:'50 pings creados', frase:'50 pings creados, leyenda de convocar' },
  { id:'ping_lleno', nombre:'Ping Lleno', emoji:'🎯', prio:4, desc:'Llenó un ping', frase:'Llenó un ping completo, cupo lleno' },
  { id:'ping_perfecto', nombre:'Ping Perfecto', emoji:'✨', prio:4, desc:'Ping lleno + asistencia', frase:'Ping lleno y todos asistieron, perfecto' },
  { id:'ayudante', nombre:'Ayudante', emoji:'🤝', prio:2, desc:'3 anotaciones', frase:'Se anotó a 3 pings, siempre apoya' },
  { id:'siempre_presente', nombre:'Siempre Presente', emoji:'📌', prio:3, desc:'10 anotaciones', frase:'Se anotó a 10 pings, nunca falta' },
  { id:'veterano', nombre:'Veterano de Mazmorra', emoji:'🎖️', prio:3, desc:'20 anotaciones', frase:'Se anotó a 20 pings, veterano de guerra' },
  { id:'sanador', nombre:'Sanador', emoji:'💚', prio:2, desc:'3 veces healer', frase:'3 veces healer, nos mantiene vivos' },
  { id:'corazon_sanador', nombre:'Corazón Sanador', emoji:'💖', prio:3, desc:'10 veces healer', frase:'10 veces healer, corazón del equipo' },
  { id:'angel_guardian', nombre:'Ángel Guardián', emoji:'👼', prio:4, desc:'20 veces healer', frase:'20 veces healer, un ángel' },
  { id:'dps', nombre:'DPS', emoji:'⚔️', prio:2, desc:'3 veces DPS', frase:'3 veces DPS, a pegar se ha dicho' },
  { id:'alma_dps', nombre:'Alma DPS', emoji:'💥', prio:3, desc:'10 veces DPS', frase:'10 veces DPS, daño puro' },
  { id:'asesino', nombre:'Asesino', emoji:'🗡️', prio:4, desc:'20 veces DPS', frase:'20 veces DPS, eres una máquina' },
  { id:'tanque_fiel', nombre:'Tanque Fiel', emoji:'🛡️', prio:2, desc:'3 veces tanque', frase:'3 veces tanque, siempre al frente' },
  { id:'tanque_corazon', nombre:'Tanque de Corazón', emoji:'🧱', prio:3, desc:'10 veces tanque', frase:'10 veces tanque, muro con corazón' },
  { id:'tanque_acero', nombre:'Tanque de Acero', emoji:'🏰', prio:4, desc:'20 veces tanque', frase:'20 veces tanque, muro total' },
  { id:'trio_hierro', nombre:'Trío de Hierro', emoji:'🔗', prio:3, desc:'Tanque+Healer+DPS', frase:'Fue tanque, healer y DPS, completo' },
  { id:'comodin', nombre:'El Comodín', emoji:'🃏', prio:3, desc:'3 veces cada rol', frase:'3 veces cada rol, sirve para todo' },
  { id:'todo_terreno', nombre:'Todo Terreno', emoji:'🌍', prio:4, desc:'5 veces cada rol', frase:'5 veces cada rol, todoterreno' },
  { id:'equilibrado', nombre:'El Equilibrado', emoji:'⚖️', prio:4, desc:'10 veces cada rol', frase:'10 veces cada rol, perfecto equilibrio' },
  { id:'asistencia_perfecta', nombre:'Asistencia Perfecta', emoji:'✅', prio:4, desc:'5 pings seguidos', frase:'Asistió a 5 pings seguidos sin faltar' },
  { id:'sin_fallas', nombre:'Sin Fallas', emoji:'🏅', prio:4, desc:'10 pings sin faltar', frase:'10 pings sin faltar a ninguno, impecable' },
  { id:'ultimo_cupo', nombre:'Último Cupo', emoji:'🏆', prio:3, desc:'Último cupo', frase:'Se anotó al último cupo, justo a tiempo' },
  { id:'leyenda_total', nombre:'Leyenda Total', emoji:'💎', prio:5, desc:'4 roles únicos', frase:'4 roles únicos, el más difícil del servidor' },
  { id:'soporte', nombre:'Soporte', emoji:'🆘', prio:2, desc:'Ayudó con soporte', frase:'Ayudó con soporte, gracias por apoyar' },
  { id:'muerto', nombre:'Muerto', emoji:'💀', prio:5, desc:'7 días inactivo', frase:'Lleva 7 días sin actividad' },
  { id:'revivido', nombre:'Revivido', emoji:'💀', prio:2, desc:'Volvió de Muerto', frase:'Volvió después de estar Muerto' },
];
const LOGROS_DICT = Object.fromEntries(LOGROS.map(l => [l.id, l]));

function limpiarNombre(nombre) {
  // FIX bug "5. 5. blazzerder": quita "5. " o "1. " del inicio del apodo
  return (nombre || '').replace(/^\d+\.\s*/, '').trim();
}
function addPuntos(id, username, pts) {
  add(id, username, 'puntos_dia', pts);
  add(id, username, 'puntos_semana', pts);
  add(id, username, 'puntos_mes', pts);
  tocarActividad(id, username);
}
function top3(id, username) {
  const u = getUser(id, username);
  const list = (Array.isArray(u.logros) ? u.logros : []).map(l => LOGROS_DICT[l]).filter(Boolean).filter(l => !['muerto','revivido'].includes(l.id));
  list.sort((a,b) => b.prio - a.prio);
  return list.slice(0,3);
}
async function actualizarApodo(member) {
  try {
    if (member.id === member.guild.ownerId) return;
    const u = getUser(member.id, member.user.username);
    let base = u.nombre_base || member.displayName;
    for (const l of LOGROS) base = base.replaceAll(l.emoji, '').trim();
    base = limpiarNombre(base);
    if (!base) base = member.user.username;
    setCampo(member.id, 'nombre_base', base);
    const t3 = top3(member.id, member.user.username);
    const emojis = t3.map(l => l.emoji).join(' ');
    let nuevo = emojis ? `${base} ${emojis}` : base;
    if (nuevo.length > 32) nuevo = nuevo.slice(0,32).trim();
    if (member.displayName !== nuevo) await member.setNickname(nuevo, 'Top 3 logros');
  } catch(e) { console.log('Error apodo', e.message); }
}
async function darLogro(member, logroId) {
  const u = getUser(member.id, member.user.username);
  const logrosArr = Array.isArray(u.logros) ? u.logros : [];
  if (logrosArr.includes(logroId)) return false;
  if (logrosArr.includes('muerto') && logroId !== 'revivido') return false;
  const logro = LOGROS_DICT[logroId];
  const pts = puntosPorPrioridad(logro.prio);
  const nuevos = [...logrosArr, logroId];
  setCampo(member.id, 'logros', nuevos);
  addPuntos(member.id, member.user.username, pts);
  let canal = client.channels.cache.get(CANAL_GENERAL_ID);
  if (!canal) canal = await client.channels.fetch(CANAL_GENERAL_ID).catch(()=>null);
  if (!canal) { await actualizarApodo(member); return true; }
  let msg = '';
  if (logroId === 'leyenda_total') msg = `💎 **¡¡¡LEYENDA TOTAL!!!**\n${member} acaba de sacar el logro más difícil del servidor\n${logro.emoji} **${logro.nombre}** - ${logro.frase}\n+${pts} pts`;
  else if (logroId === 'muerto') msg = `⚰️ **${member} se convirtió en Muerto**\nLleva 7 días sin actividad... ¿Alguien lo revive?`;
  else if (logroId === 'revivido') msg = `💀 **${member} revivió**\n¡Volvió de entre los muertos! Bienvenido de vuelta.`;
  else if (logro.prio >= 4) msg = `🔥 **¡WOOOW! ¡${member} sacó un logro difícil!**\n${logro.emoji} **${logro.nombre}** - ${logro.frase}\n+${pts} pts · Ya tienes ${nuevos.length} logros`;
  else if (logroId === 'primer_paso') msg = `👋 **¡Primer logro de ${member}!**\n${logro.emoji} **${logro.nombre}** - ${logro.frase}\n+${pts} pts · Bienvenido a la comunidad!`;
  else msg = `🎉 **¡${member} sacó un logro!**\n${logro.emoji} **${logro.nombre}** - ${logro.frase}\n+${pts} pts · Ya tienes ${nuevos.length} logros`;
  try { await canal.send(msg); } catch(e) { console.log(e.message); }
  await actualizarApodo(member);
  return true;
}
async function checkLogros(member) {
  const u = getUser(member.id, member.user.username);
  const vozMinActivo = Math.floor(u.voz_activo_seg / 60);
  if (u.mensajes >= 1) await darLogro(member, 'primer_paso');
  if (u.mensajes >= 50) await darLogro(member, 'conversador');
  if (u.mensajes >= 200) await darLogro(member, 'charlatan');
  if (u.mensajes >= 500) await darLogro(member, 'leyenda_chat');
  if (vozMinActivo >= 60) await darLogro(member, 'miembro_activo');
  if (vozMinActivo >= 300) await darLogro(member, 'alma_canal');
  if (vozMinActivo >= 1200) await darLogro(member, 'voz_pueblo');
  if (Math.floor(u.voz_madrugada_seg / 60) >= 180) await darLogro(member, 'insomne');
  if (u.pings_lanzados >= 1) await darLogro(member, 'convocador');
  if (u.pings_lanzados >= 3) await darLogro(member, 'lider_grupo');
  if (u.pings_lanzados >= 10) await darLogro(member, 'maratonista');
  if (u.pings_lanzados >= 20) await darLogro(member, 'comandante');
  if (u.pings_lanzados >= 50) await darLogro(member, 'leyenda_convocador');
  if (u.pings_recibidos >= 3) await darLogro(member, 'ayudante');
  if (u.pings_recibidos >= 10) await darLogro(member, 'siempre_presente');
  if (u.pings_recibidos >= 20) await darLogro(member, 'veterano');
  if (u.rol_tanque >= 3) await darLogro(member, 'tanque_fiel');
  if (u.rol_tanque >= 10) await darLogro(member, 'tanque_corazon');
  if (u.rol_tanque >= 20) await darLogro(member, 'tanque_acero');
  if (u.rol_healer >= 3) await darLogro(member, 'sanador');
  if (u.rol_healer >= 10) await darLogro(member, 'corazon_sanador');
  if (u.rol_healer >= 20) await darLogro(member, 'angel_guardian');
  if (u.rol_dps >= 3) await darLogro(member, 'dps');
  if (u.rol_dps >= 10) await darLogro(member, 'alma_dps');
  if (u.rol_dps >= 20) await darLogro(member, 'asesino');
  if (u.rol_tanque >= 1 && u.rol_healer >= 1 && u.rol_dps >= 1) await darLogro(member, 'trio_hierro');
  if (u.rol_tanque >= 3 && u.rol_healer >= 3 && u.rol_dps >= 3) await darLogro(member, 'comodin');
  if (u.rol_tanque >= 5 && u.rol_healer >= 5 && u.rol_dps >= 5) await darLogro(member, 'todo_terreno');
  if (u.rol_tanque >= 10 && u.rol_healer >= 10 && u.rol_dps >= 10) await darLogro(member, 'equilibrado');
  if (u.asistencia_racha >= 5) await darLogro(member, 'asistencia_perfecta');
  if (u.asistencia_total >= 10) await darLogro(member, 'sin_fallas');
}
function extraerId(texto) { const m = texto.match(/<@!?(\d+)>/); return m ? m[1] : null; }
function baseRol(slot) {
  const r = slot.trim().toLowerCase();
  if (r.startsWith('tanque')) return 'tanque';
  if (r.startsWith('healer')) return 'healer';
  if (r.startsWith('dps')) return 'dps';
  if (r.startsWith('soporte')) return 'soporte';
  return null;
}
async function actividadAnotacion(member, rolSlot, rolViejoSlot = null) {
  if (rolViejoSlot) {
    const viejo = baseRol(rolViejoSlot); const nuevo = baseRol(rolSlot);
    if (viejo === nuevo) return;
    if (viejo) add(member.id, member.user.username, 'rol_'+viejo, -1);
    if (nuevo) add(member.id, member.user.username, 'rol_'+nuevo, 1);
    await checkLogros(member); return;
  }
  add(member.id, member.user.username, 'pings_recibidos', 1);
  addPuntos(member.id, member.user.username, PUNTOS.anotarse_ping);
  const b = baseRol(rolSlot);
  if (b) add(member.id, member.user.username, 'rol_'+b, 1);
  await checkLogros(member);
}
async function actividadPingCreado(member) {
  const u = getUser(member.id, member.user.username);
  const hoy = new Date().toISOString().slice(0,10);
  if (u.fecha_creados_hoy !== hoy) {
    setCampo(member.id, 'fecha_creados_hoy', hoy);
    setCampo(member.id, 'pings_creados_hoy', 0);
    u.pings_creados_hoy = 0;
  }
  if (u.pings_creados_hoy >= 3) {
    add(member.id, member.user.username, 'pings_lanzados', 1);
    await checkLogros(member); return;
  }
  setCampo(member.id, 'pings_creados_hoy', u.pings_creados_hoy + 1);
  add(member.id, member.user.username, 'pings_lanzados', 1);
  addPuntos(member.id, member.user.username, PUNTOS.crear_ping);
  await checkLogros(member);
}
async function actividadPingCompleto(ultimoMember) {
  if (!ultimoMember) return;
  await darLogro(ultimoMember, 'ping_lleno');
  await darLogro(ultimoMember, 'ultimo_cupo');
}
async function crearPanelGeneral() {
  try {
    const guild = client.guilds.cache.get(GUILD_ID);
    if (!guild) return;
    let canal = guild.channels.cache.find(c => c.name === '📊-mi-actividad');
    if (!canal) canal = await guild.channels.create({ name: '📊-mi-actividad', permissionOverwrites: [{ id: guild.id, deny: [PermissionsBitField.Flags.SendMessages] }] });
    const msgs = await canal.messages.fetch({ limit: 20 }).catch(() => null);
    if (msgs && [...msgs.values()].some(m => m.author.id === client.user.id && m.components.length > 0)) return;
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('panel_mi_perfil').setLabel('👤 Mi Perfil').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('panel_mis_logros').setLabel('🏆 Mis Logros').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('panel_mi_ranking').setLabel('📊 Mi Ranking').setStyle(ButtonStyle.Secondary),
    );
    await canal.send({ content: `**📊 PANEL DE ACTIVIDAD - BORN TO D1E**\n\nAprieta un botón y te muestro **solo a ti** tus datos.`, components: [row] });
  } catch(e) { console.log('[PANEL ERROR]', e.message); }
}

// --- FIX 1: BOTONES CON deferReply INMEDIATO ---
client.on('interactionCreate', async (inter) => {
  if (!inter.isButton()) return;
  if (!['panel_mi_perfil','panel_mis_logros','panel_mi_ranking'].includes(inter.customId)) return;
  try {
    await inter.deferReply({ ephemeral: true });
    const u = getUser(inter.user.id, inter.user.username);
    const member = inter.member;
    if (inter.customId === 'panel_mi_perfil') {
      await inter.editReply({ content: `**👤 TU PERFIL**\n\n**${limpiarNombre(member.displayName)}**\n💬 Mensajes: ${u.mensajes}\n🎙️ Voz activa: ${Math.floor(u.voz_activo_seg/60)} min\n🏓 Pings creados: ${u.pings_lanzados} | Anotados: ${u.pings_recibidos}\n🛡️ Tanque: ${u.rol_tanque} | 💚 Healer: ${u.rol_healer} | ⚔️ DPS: ${u.rol_dps}\n🏆 Logros: ${(Array.isArray(u.logros)?u.logros:[]).length}\n📊 Puntos hoy: ${u.puntos_dia} | Semana: ${u.puntos_semana} | Mes: ${u.puntos_mes}` });
    }
    if (inter.customId === 'panel_mis_logros') {
      const arr = Array.isArray(u.logros) ? u.logros : [];
      const mis = arr.map(id => LOGROS_DICT[id]).filter(Boolean);
      const texto = mis.length ? mis.map(l => `${l.emoji} **${l.nombre}** - ${l.desc}`).join('\n') : 'Aún no tienes logros.';
      await inter.editReply({ content: `**🏆 TUS LOGROS (${mis.length}/${LOGROS.length})**\n\n${texto}` });
    }
    if (inter.customId === 'panel_mi_ranking') {
      const all = getAllUsers();
      const ordenDia = [...all].sort((a,b) => b.puntos_dia - a.puntos_dia);
      const ordenSemana = [...all].sort((a,b) => b.puntos_semana - a.puntos_semana);
      const ordenMes = [...all].sort((a,b) => b.puntos_mes - a.puntos_mes);
      const posDia = ordenDia.findIndex(x => x.user_id === String(inter.user.id)) + 1;
      const posSemana = ordenSemana.findIndex(x => x.user_id === String(inter.user.id)) + 1;
      const posMes = ordenMes.findIndex(x => x.user_id === String(inter.user.id)) + 1;
      await inter.editReply({ content: `**📊 TU RANKING**\n\n📅 Hoy: #${posDia} con ${u.puntos_dia} pts\n📆 Semana: #${posSemana} con ${u.puntos_semana} pts\n🗓️ Mes: #${posMes} con ${u.puntos_mes} pts` });
    }
  } catch(e) { console.log('[INTERACTION ERROR]', e.message); }
});

function horaChile() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hour: 'numeric', minute: 'numeric', hour12: false, day: 'numeric', weekday: 'short' }).formatToParts(new Date());
  const get = (t) => Number(parts.find(p => p.type === t)?.value);
  return { hora: get('hour'), minuto: get('minute'), dia: get('day'), diaSemana: parts.find(p => p.type === 'weekday')?.value };
}
let ultimoRankingDia = '';

client.on('ready', () => {
  console.log(`Bot Actividad listo ${client.user.tag} - SQLite`);
  crearPanelGeneral();
  setInterval(subirAGitHub, 5 * 60 * 1000);
  subirAGitHub();
  // Voz: cada 60s solo suma puntos, NO checkLogros cada vez
  setInterval(async () => {
    const guild = client.guilds.cache.get(GUILD_ID);
    if (!guild) return;
    for (const [, vc] of guild.channels.cache.filter(c => c.isVoiceBased())) {
      for (const [, member] of vc.members) {
        if (member.user.bot) continue;
        const vs = member.voice;
        if (vs.selfMute || vs.mute || vs.selfDeaf || vs.deaf) {
          add(member.id, member.user.username, 'voz_mute_seg', 60);
          addPuntos(member.id, member.user.username, PUNTOS.voz_muteado_min);
        } else {
          add(member.id, member.user.username, 'voz_activo_seg', 60);
          addPuntos(member.id, member.user.username, PUNTOS.voz_activo_min);
          const h = horaChile().hora;
          if (h >= 0 && h < 5) add(member.id, member.user.username, 'voz_madrugada_seg', 60);
        }
        tocarActividad(member.id, member.user.username);
      }
    }
  }, 60*1000);
  // Logros de voz cada 10 min, no cada 1 min
  setInterval(async () => {
    const guild = client.guilds.cache.get(GUILD_ID);
    if (!guild) return;
    for (const [, vc] of guild.channels.cache.filter(c => c.isVoiceBased())) {
      for (const [, member] of vc.members) {
        if (member.user.bot) continue;
        await checkLogros(member).catch(()=>{});
      }
    }
  }, 10*60*1000);
  setInterval(async () => {
    const guild = client.guilds.cache.get(GUILD_ID);
    if (!guild) return;
    const rolMuerto = guild.roles.cache.find(r => r.name === 'Muerto');
    for (const [, member] of guild.members.cache) {
      if (member.user.bot) continue;
      const u = getUser(member.id, member.user.username);
      const arr = Array.isArray(u.logros) ? u.logros : [];
      if (arr.includes('muerto')) continue;
      const last = u.last_activity ? new Date(u.last_activity).getTime() : 0;
      if (Date.now() - last >= 7*24*60*60*1000) {
        await darLogro(member, 'muerto');
        if (rolMuerto) {
          const quitar = member.roles.cache.filter(r => r.name !== '@everyone' && r.name !== 'Muerto');
          setCampo(member.id, 'roles_guardados', [...quitar.keys()]);
          try { await member.roles.remove(quitar); await member.roles.add(rolMuerto); } catch {}
        }
      }
    }
  }, 60*60*1000);
  // FIX 2: RANKING CON BANDERA, no depende del minuto exacto
  setInterval(async () => {
    const { hora, minuto, dia, diaSemana } = horaChile();
    const hoyKey = `${dia}-${hora}`;
    if (hora !== 22 || minuto > 5) return;
    if (ultimoRankingDia === `${dia}`) return;
    ultimoRankingDia = `${dia}`;
    const guild = client.guilds.cache.get(GUILD_ID);
    if (!guild) return;
    let canal = guild.channels.cache.find(c => c.name === '🏆-ranking');
    if (!canal) canal = await guild.channels.create({ name: '🏆-ranking', permissionOverwrites: [{ id: guild.id, deny: [PermissionsBitField.Flags.SendMessages] }] });
    console.log('[RANKING] Publicando ranking 22:00 Chile, dia', dia);
    try {
      if (dia === 1) await enviarMensual(guild, canal);
      else if (diaSemana === 'Sun') await enviarSemanal(guild, canal);
      else await enviarDiario(guild, canal);
    } catch(e) { console.log('[RANKING ERROR]', e.message); ultimoRankingDia = ''; }
  }, 30*1000);
});

async function enviarDiario(guild, canal) {
  const top = getAllUsers().sort((a,b) => b.puntos_dia - a.puntos_dia).slice(0,5);
  const medallas = ['🥇','🥈','🥉','4.','5.'];
  let txt = `📊 **RANKING DEL DÍA**\n\n`;
  top.forEach((u, i) => {
    const m = guild.members.cache.get(u.user_id);
    const nombre = limpiarNombre(m ? m.displayName : u.username);
    const totalPings = u.pings_lanzados + u.pings_recibidos;
    txt += `${medallas[i]} **${nombre}** - ${u.puntos_dia} pts\n▸ ${u.mensajes} mensajes · ${Math.floor(u.voz_activo_seg/60)} min voz · ${totalPings} pings (${u.pings_lanzados} creados · ${u.pings_recibidos} anotados)\n`;
  });
  txt += `\nTe quedan días para el Top Semanal. ¡Vamos!`;
  await canal.send(txt);
  resetCampo('puntos_dia');
}
async function enviarSemanal(guild, canal) {
  const top = getAllUsers().sort((a,b) => b.puntos_semana - a.puntos_semana).slice(0,5);
  const medallas = ['🥇','🥈','🥉','4.','5.'];
  let txt = `🏆 **TOP SEMANAL**\n\n`;
  top.forEach((u, i) => {
    const m = guild.members.cache.get(u.user_id);
    const nombre = limpiarNombre(m ? m.displayName : u.username);
    const totalPings = u.pings_lanzados + u.pings_recibidos;
    const extra = i === 0 ? `\n🎁 Premio Sorpresa + rol \`👑 Top Semanal\`` : '';
    txt += `${medallas[i]} **${nombre}** - ${u.puntos_semana} pts\n▸ ${u.mensajes} mensajes · ${Math.floor(u.voz_activo_seg/60)} min voz · ${totalPings} pings (${u.pings_lanzados} creados · ${u.pings_recibidos} anotados)${extra}\n`;
  });
  txt += `\nLos puntos semanales se resetean ahora. ¡Nueva semana, todos de 0!`;
  await canal.send(txt);
  let rolTop = guild.roles.cache.find(r => r.name === '👑 Top Semanal');
  if (!rolTop) rolTop = await guild.roles.create({ name: '👑 Top Semanal', color: 0xFFD700 });
  for (const m of rolTop.members.values()) { try { await m.roles.remove(rolTop); } catch {} }
  if (top[0]) { const ganador = guild.members.cache.get(top[0].user_id); if (ganador) try { await ganador.roles.add(rolTop); } catch {} }
  resetCampo('puntos_semana');
}
async function enviarMensual(guild, canal) {
  const top = getAllUsers().sort((a,b) => b.puntos_mes - a.puntos_mes).slice(0,5);
  const medallas = ['🥇','🥈','🥉','4.','5.'];
  let txt = `👑 **TOP MENSUAL**\n\n`;
  top.forEach((u, i) => {
    const m = guild.members.cache.get(u.user_id);
    const nombre = limpiarNombre(m ? m.displayName : u.username);
    const totalPings = u.pings_lanzados + u.pings_recibidos;
    const extra = i === 0 ? `\n🎁 Premio Sorpresa + rol \`🏆 Campeón del Mes\`` : '';
    txt += `${medallas[i]} **${nombre}** - ${u.puntos_mes} pts\n▸ ${u.mensajes} mensajes · ${Math.floor(u.voz_activo_seg/60)} min voz · ${totalPings} pings (${u.pings_lanzados} creados · ${u.pings_recibidos} anotados) · ${(Array.isArray(u.logros)?u.logros:[]).length} logros${extra}\n`;
  });
  txt += `\nLos puntos mensuales se resetean ahora. ¡Nuevo mes, todos de 0!\nTu historial de logros NO se borra, solo los puntos.`;
  await canal.send(txt);
  let rolC = guild.roles.cache.find(r => r.name === '🏆 Campeón del Mes');
  if (!rolC) rolC = await guild.roles.create({ name: '🏆 Campeón del Mes', color: 0xFFD700 });
  for (const m of rolC.members.values()) { try { await m.roles.remove(rolC); } catch {} }
  if (top[0]) { const ganador = guild.members.cache.get(top[0].user_id); if (ganador) try { await ganador.roles.add(rolC); } catch {} }
  resetCampo('puntos_mes');
}
client.on('messageCreate', async (message) => {
  if (!message.guild) return;
  if (message.author.id === ID_BOT_PINGS) {
    const contenido = message.content || '';
    if (contenido.includes('PING_CREADO')) {
      const uid = extraerId(contenido);
      if (uid) { const m = message.guild.members.cache.get(uid) || await message.guild.members.fetch(uid).catch(()=>null); if (m) await actividadPingCreado(m); }
      return;
    }
    if (contenido.includes('PING_COMPLETO')) {
      const ids = [...contenido.matchAll(/<@!?(\d+)>/g)].map(m => m[1]);
      if (ids.length >= 2) { const uidUltimo = ids[ids.length - 1]; const m = message.guild.members.cache.get(uidUltimo) || await message.guild.members.fetch(uidUltimo).catch(()=>null); if (m) await actividadPingCompleto(m); }
      return;
    }
    if (contenido.includes('se apuntó como')) {
      const uid = extraerId(contenido); const mm = contenido.match(/se apuntó como (.+?) ✅/);
      if (uid && mm) { const m = message.guild.members.cache.get(uid) || await message.guild.members.fetch(uid).catch(()=>null); if (m) await actividadAnotacion(m, mm[1].trim()); }
      return;
    }
    if (contenido.includes('cambió de')) {
      const uid = extraerId(contenido); const mm = contenido.match(/cambió de (.+?) a (.+?) 🔄/);
      if (uid && mm) { const m = message.guild.members.cache.get(uid) || await message.guild.members.fetch(uid).catch(()=>null); if (m) await actividadAnotacion(m, mm[2].trim(), mm[1].trim()); }
      return;
    }
    if (contenido.includes('canceló su inscripción como')) {
      const uid = extraerId(contenido); const mm = contenido.match(/canceló su inscripción como (.+?) ❌/);
      if (uid && mm) {
        const u = getUser(uid, 'desconocido');
        const b = baseRol(mm[1].trim());
        if (b) add(uid, u.username, 'rol_'+b, -1);
        db.prepare('UPDATE usuarios SET pings_recibidos = MAX(0, pings_recibidos - 1) WHERE user_id=?').run(uid);
      }
      return;
    }
    return;
  }
  if (message.author.bot) return;
  const u = getUser(message.author.id, message.author.username);
  const logrosArr = Array.isArray(u.logros) ? u.logros : [];
  add(message.author.id, message.author.username, 'mensajes', 1);
  addPuntos(message.author.id, message.author.username, PUNTOS.mensaje);
  if (logrosArr.includes('muerto')) {
    const nuevos = logrosArr.filter(l => l !== 'muerto');
    setCampo(message.author.id, 'logros', nuevos);
    await darLogro(message.member, 'revivido');
  }
  await checkLogros(message.member);
  if (message.content === '/ranking-dia' || message.content === '/ranking-hoy') {
    const top = getAllUsers().sort((a,b) => b.puntos_dia - a.puntos_dia).slice(0,5);
    const medallas = ['🥇','🥈','🥉','4.','5.'];
    let txt = `📊 **RANKING DEL DÍA**\n\n`;
    top.forEach((uu, i) => {
      const m = message.guild.members.cache.get(uu.user_id);
      const nombre = limpiarNombre(m ? m.displayName : uu.username);
      txt += `${medallas[i]} **${nombre}** - ${uu.puntos_dia} pts\n▸ ${uu.mensajes} mensajes · ${Math.floor(uu.voz_activo_seg/60)} min voz · ${uu.pings_lanzados + uu.pings_recibidos} pings (${uu.pings_lanzados} creados · ${uu.pings_recibidos} anotados)\n`;
    });
    await message.channel.send(txt);
    return;
  }
  if (message.content === '/ranking-semana') {
    const top = getAllUsers().sort((a,b) => b.puntos_semana - a.puntos_semana).slice(0,5);
    const medallas = ['🥇','🥈','🥉','4.','5.'];
    let txt = `🏆 **TOP SEMANAL**\n\n`;
    top.forEach((uu, i) => {
      const m = message.guild.members.cache.get(uu.user_id);
      const nombre = limpiarNombre(m ? m.displayName : uu.username);
      txt += `${medallas[i]} **${nombre}** - ${uu.puntos_semana} pts\n▸ ${uu.mensajes} mensajes · ${Math.floor(uu.voz_activo_seg/60)} min voz · ${uu.pings_lanzados + uu.pings_recibidos} pings (${uu.pings_lanzados} creados · ${uu.pings_recibidos} anotados)\n`;
    });
    await message.channel.send(txt);
    return;
  }
  if (message.content === '/tabla-puntos' || message.content === '/puntos') {
    let txt = `📊 **TABLA DE PUNTOS - BORN TO D1E**\n\n💬 Mensaje: **1 pt**\n🎙️ 1 min en voz activo: **3 pts**\n🔇 1 min en voz muteado: **1 pt**\n🏓 Anotarse a un ping: **30 pts** (sin límite)\n📣 Crear un ping: **50 pts** (max 3 por día = 150 pts)\n\n🏆 **LOGROS**\nPrioridad 1: **10 pts**\nPrioridad 2: **25 pts**\nPrioridad 3: **50 pts**\nPrioridad 4: **100 pts**\nPrioridad 5: **200 pts**\n\n💡 *Tip: Lo que más da puntos es estar en voz + anotarse.*`;
    await message.channel.send(txt);
    return;
  }
  if (message.content === '/forzaranking') {
    if (message.author.id !== message.guild.ownerId) { await message.reply('Solo el dueño.'); return; }
    const guild = message.guild;
    let canal = guild.channels.cache.find(c => c.name === '🏆-ranking');
    if (!canal) canal = await guild.channels.create({ name: '🏆-ranking', permissionOverwrites: [{ id: guild.id, deny: [PermissionsBitField.Flags.SendMessages] }] });
    await enviarDiario(guild, canal);
    await message.reply('Ranking forzado ✅');
    return;
  }
  if (message.content === '/backup' || message.content === '!backup') {
    if (message.author.id !== message.guild.ownerId) { await message.reply('Solo el dueño puede pedir backup.'); return; }
    try {
      const file = new AttachmentBuilder('./actividad.db', { name: `actividad_backup_${new Date().toISOString().slice(0,10)}.db` });
      await message.author.send({ content: `💾 Respaldo SQLite - ${getAllUsers().length} usuarios`, files: [file] });
      await message.reply('Te mandé el respaldo por DM ✅');
    } catch(e) { await message.reply('Error backup: ' + e.message); }
    return;
  }
  if (message.content === '/perfil') {
    const uu = getUser(message.author.id, message.author.username);
    const arr = Array.isArray(uu.logros) ? uu.logros : [];
    const logrosTxt = arr.map(l => `${LOGROS_DICT[l]?.emoji||''} ${LOGROS_DICT[l]?.nombre||l}`).join(', ') || 'Sin logros aún';
    const embed = new EmbedBuilder().setTitle(`Perfil de ${limpiarNombre(message.member.displayName)}`).setColor(0x3498db)
      .addFields({ name:'Logros', value: logrosTxt.slice(0,1000), inline:false }, { name:'Puntos Semana', value:String(uu.puntos_semana), inline:true }, { name:'Puntos Mes', value:String(uu.puntos_mes), inline:true });
    await message.channel.send({ embeds: [embed] });
  }
  if (message.content === '/ranking') {
    const top = getAllUsers().sort((a,b) => b.puntos_mes - a.puntos_mes).slice(0,10);
    let txt = `🏆 **RANKING MENSUAL - Top 10**\n\n`;
    top.forEach((uu, i) => {
      const m = message.guild.members.cache.get(uu.user_id);
      txt += `${i+1}. ${limpiarNombre(m ? m.displayName : uu.username)} - ${uu.puntos_mes} pts - ${(Array.isArray(uu.logros)?uu.logros:[]).length} logros\n`;
    });
    await message.channel.send(txt);
  }
  if (message.content === '/logros') {
    let txt = `📜 **Lista de Logros**\n`;
    for (const l of LOGROS) txt += `${l.emoji} ${l.nombre} - ${l.desc} - +${puntosPorPrioridad(l.prio)} pts\n`;
    await message.channel.send(txt.slice(0,1900));
  }
});
if (!TOKEN) { console.log('FALTA DISCORD_TOKEN en Railway Variables'); process.exit(1); }
client.login(TOKEN);
