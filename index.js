require('dotenv').config();
const { Client, GatewayIntentBits, EmbedBuilder, PermissionsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const fs = require('fs');

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const CANAL_GENERAL_ID = process.env.CANAL_GENERAL_ID;
const ID_BOT_PINGS = process.env.ID_BOT_PINGS;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessageReactions
  ]
});

// --- TABLA PUNTOS ---
// Se deja el desbalance de voz a propósito: vale más estar en voz que spamear mensajes
const PUNTOS = { mensaje: 1, voz_activo_min: 3, voz_muteado_min: 1, anotarse_ping: 10, crear_ping: 20 };
const puntosPorPrioridad = (p) => ({1:10, 2:25, 3:50, 4:100, 5:200}[p] || 10);

// --- LOGROS ---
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

// --- DATA (JSON) ---
let data = { users: {} };
if (fs.existsSync('actividad.json')) {
  try { data = JSON.parse(fs.readFileSync('actividad.json', 'utf8')); } catch {}
}
function save() { fs.writeFileSync('actividad.json', JSON.stringify(data, null, 2)); }
function getUser(id) {
  id = String(id);
  if (!data.users[id]) {
    data.users[id] = { mensajes:0, voz_min_activo:0, voz_min_mute:0, voz_madrugada_min:0, pings_creados:0, pings_anotados:0, rol_tanque:0, rol_healer:0, rol_dps:0, rol_soporte:0, logros:[], puntos_semana:0, puntos_mes:0, puntos_dia:0, ultima_actividad: Date.now(), nombre_base:'', asistencia_racha:0, asistencia_total:0, roles_guardados:[] };
  }
  return data.users[id];
}
function addPuntos(id, pts) {
  const u = getUser(id);
  u.puntos_dia += pts; u.puntos_semana += pts; u.puntos_mes += pts; u.ultima_actividad = Date.now();
}
function top3(id) {
  const u = getUser(id);
  const list = u.logros.map(l => LOGROS_DICT[l]).filter(Boolean).filter(l => !['muerto','revivido'].includes(l.id));
  list.sort((a,b) => b.prio - a.prio);
  return list.slice(0,3);
}
async function actualizarApodo(member) {
  try {
    if (member.id === member.guild.ownerId) return;
    const u = getUser(member.id);
    let base = u.nombre_base || member.displayName;
    for (const l of LOGROS) base = base.replaceAll(l.emoji, '').trim();
    if (!base) base = member.user.username;
    u.nombre_base = base;
    const t3 = top3(member.id);
    const emojis = t3.map(l => l.emoji).join(' ');
    let nuevo = emojis ? `${base} ${emojis}` : base;
    if (nuevo.length > 32) nuevo = nuevo.slice(0,32).trim();
    if (member.displayName !== nuevo) await member.setNickname(nuevo, 'Top 3 logros');
  } catch(e) { console.log('Error apodo', e.message); }
}
async function darLogro(member, logroId) {
  const u = getUser(member.id);
  if (u.logros.includes(logroId)) return false;
  if (u.logros.includes('muerto') && logroId !== 'revivido') {
    console.log(`[LOGRO BLOQUEADO] ${member.displayName} tiene muerto, no se le da ${logroId}`);
    return false;
  }
  const logro = LOGROS_DICT[logroId];
  const pts = puntosPorPrioridad(logro.prio);
  u.logros.push(logroId); addPuntos(member.id, pts); save();
  console.log(`[LOGRO] ${member.displayName} gano ${logroId} - CANAL_GENERAL_ID=${CANAL_GENERAL_ID}`);
  let canal = client.channels.cache.get(CANAL_GENERAL_ID);
  if (!canal) {
    console.log(`[LOGRO] Canal no en cache, intentando fetch...`);
    canal = await client.channels.fetch(CANAL_GENERAL_ID).catch(e => {
      console.log(`[LOGRO ERROR FETCH] ${e.message} - Revisa CANAL_GENERAL_ID en Railway`);
      return null;
    });
  }
  if (!canal) {
    console.log(`[LOGRO ERROR] No se encontro el canal general, logro guardado pero no anunciado`);
    await actualizarApodo(member);
    return true;
  }
  let msg = '';
  if (logroId === 'leyenda_total') msg = `💎 **¡¡¡LEYENDA TOTAL!!!**\n${member} acaba de sacar el logro más difícil del servidor\n${logro.emoji} **${logro.nombre}** - ${logro.frase}\n+${pts} pts · Tu apodo ahora es con 💎\n¡Todos a felicitarlo! 👏`;
  else if (logroId === 'muerto') msg = `⚰️ **${member} se convirtió en Muerto**\nLleva 7 días sin actividad... ¿Alguien lo revive?\nTus roles se pausan hasta que vuelvas.`;
  else if (logroId === 'revivido') msg = `💀 **${member} revivió**\n¡Volvió de entre los muertos! Bienvenido de vuelta, te devolvimos tus roles.`;
  else if (logro.prio >= 4) msg = `🔥 **¡WOOOW! ¡${member} sacó un logro difícil!**\n${logro.emoji} **${logro.nombre}** - ${logro.frase}\n+${pts} pts · Ya tienes ${u.logros.length} logros`;
  else if (logroId === 'primer_paso') msg = `👋 **¡Primer logro de ${member}!**\n${logro.emoji} **${logro.nombre}** - ${logro.frase}\n+${pts} pts · Bienvenido a la comunidad, ¡a seguir sumando!`;
  else msg = `🎉 **¡${member} sacó un logro!**\n${logro.emoji} **${logro.nombre}** - ${logro.frase}\n+${pts} pts · Ya tienes ${u.logros.length} logros`;
  try {
    await canal.send(msg);
    console.log(`[LOGRO OK] Mensaje enviado a #${canal.name}`);
  } catch(e) {
    console.log(`[LOGRO ERROR SEND] ${e.message} - El bot no tiene permiso en #${canal.name}`);
  }
  await actualizarApodo(member);
  return true;
}
async function checkLogros(member) {
  const u = getUser(member.id);
  if (u.mensajes >= 1) await darLogro(member, 'primer_paso');
  if (u.mensajes >= 50) await darLogro(member, 'conversador');
  if (u.mensajes >= 200) await darLogro(member, 'charlatan');
  if (u.mensajes >= 500) await darLogro(member, 'leyenda_chat');
  if (u.voz_min_activo >= 60) await darLogro(member, 'miembro_activo');
  if (u.voz_min_activo >= 300) await darLogro(member, 'alma_canal');
  if (u.voz_min_activo >= 1200) await darLogro(member, 'voz_pueblo');
  if (u.voz_madrugada_min >= 180) await darLogro(member, 'insomne');
  if (u.pings_creados >= 1) await darLogro(member, 'convocador');
  if (u.pings_creados >= 3) await darLogro(member, 'lider_grupo');
  if (u.pings_creados >= 10) await darLogro(member, 'maratonista');
  if (u.pings_creados >= 20) await darLogro(member, 'comandante');
  if (u.pings_creados >= 50) await darLogro(member, 'leyenda_convocador');
  if (u.pings_anotados >= 3) await darLogro(member, 'ayudante');
  if (u.pings_anotados >= 10) await darLogro(member, 'siempre_presente');
  if (u.pings_anotados >= 20) await darLogro(member, 'veterano');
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

// --- PARSING BOT PINGS ---
function extraerId(texto) {
  const m = texto.match(/<@!?(\d+)>/);
  return m ? m[1] : null;
}
function baseRol(slot) {
  const r = slot.trim().toLowerCase();
  if (r.startsWith('tanque')) return 'tanque';
  if (r.startsWith('healer')) return 'healer';
  if (r.startsWith('dps')) return 'dps';
  if (r.startsWith('soporte')) return 'soporte';
  return null;
}
async function actividadAnotacion(member, rolSlot, rolViejoSlot = null) {
  const u = getUser(member.id);
  if (rolViejoSlot) {
    const viejo = baseRol(rolViejoSlot); const nuevo = baseRol(rolSlot);
    if (viejo === nuevo) return;
    if (viejo) u['rol_'+viejo] = Math.max(0, (u['rol_'+viejo]||0)-1);
    if (nuevo) u['rol_'+nuevo] = (u['rol_'+nuevo]||0)+1;
    save(); await checkLogros(member); return;
  }
  u.pings_anotados += 1; addPuntos(member.id, PUNTOS.anotarse_ping);
  const b = baseRol(rolSlot);
  if (b) u['rol_'+b] += 1;
  save(); await checkLogros(member);
}
async function actividadPingCreado(member) {
  const u = getUser(member.id); u.pings_creados += 1; addPuntos(member.id, PUNTOS.crear_ping); save(); await checkLogros(member);
}
async function actividadPingCompleto(ultimoMember) {
  if (!ultimoMember) return;
  await darLogro(ultimoMember, 'ping_lleno');
  await darLogro(ultimoMember, 'ultimo_cupo');
}

// --- PANEL GENERAL ---
async function crearPanelGeneral() {
  try {
    const guild = client.guilds.cache.get(GUILD_ID);
    if (!guild) return;
    let canal = guild.channels.cache.find(c => c.name === '📊-mi-actividad');
    if (!canal) {
      canal = await guild.channels.create({ name: '📊-mi-actividad', permissionOverwrites: [{ id: guild.id, deny: [PermissionsBitField.Flags.SendMessages] }] });
    }
    const msgs = await canal.messages.fetch({ limit: 20 }).catch(() => null);
    if (msgs && [...msgs.values()].some(m => m.author.id === client.user.id && m.components.length > 0)) return;
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('panel_mi_perfil').setLabel('👤 Mi Perfil').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('panel_mis_logros').setLabel('🏆 Mis Logros').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('panel_mi_ranking').setLabel('📊 Mi Ranking').setStyle(ButtonStyle.Secondary),
    );
    await canal.send({
      content: `**📊 PANEL DE ACTIVIDAD - BORN TO D1E**\n\nAprieta un botón y te muestro **solo a ti** tus datos. Nadie más los ve.\nEl mensaje se borra solo en 60 segundos.`,
      components: [row]
    });
    console.log('[PANEL] Panel general creado en #📊-mi-actividad');
  } catch(e) { console.log('[PANEL ERROR]', e.message); }
}

client.on('interactionCreate', async (inter) => {
  if (!inter.isButton()) return;
  if (!['panel_mi_perfil','panel_mis_logros','panel_mi_ranking'].includes(inter.customId)) return;
  const u = getUser(inter.user.id);
  const member = inter.member;
  if (inter.customId === 'panel_mi_perfil') {
    await inter.reply({
      ephemeral: true,
      content: `**👤 TU PERFIL**\n\n**${member.displayName}**\n💬 Mensajes: ${u.mensajes}\n🎙️ Voz activa: ${Math.floor(u.voz_min_activo/60)}h ${u.voz_min_activo%60}m\n🎙️ Voz mute: ${Math.floor(u.voz_min_mute/60)}h\n🏓 Pings creados: ${u.pings_creados} | Anotados: ${u.pings_anotados}\n🛡️ Tanque: ${u.rol_tanque} | 💚 Healer: ${u.rol_healer} | ⚔️ DPS: ${u.rol_dps}\n🏆 Logros: ${u.logros.length}\n📊 Puntos hoy: ${u.puntos_dia} | Semana: ${u.puntos_semana} | Mes: ${u.puntos_mes}\n\n*Este mensaje se borra en 60s*`
    });
  }
  if (inter.customId === 'panel_mis_logros') {
    const mis = u.logros.map(id => LOGROS_DICT[id]).filter(Boolean);
    const texto = mis.length ? mis.map(l => `${l.emoji} **${l.nombre}** - ${l.desc}`).join('\n') : 'Aún no tienes logros. ¡A activarte!';
    await inter.reply({ ephemeral: true, content: `**🏆 TUS LOGROS (${mis.length}/${LOGROS.length})**\n\n${texto}\n\n*Este mensaje se borra en 60s*` });
  }
  if (inter.customId === 'panel_mi_ranking') {
    const ordenDia = Object.entries(data.users).sort((a,b) => b[1].puntos_dia - a[1].puntos_dia);
    const ordenSemana = Object.entries(data.users).sort((a,b) => b[1].puntos_semana - a[1].puntos_semana);
    const ordenMes = Object.entries(data.users).sort((a,b) => b[1].puntos_mes - a[1].puntos_mes);
    const posDia = ordenDia.findIndex(([id]) => id === String(inter.user.id)) + 1;
    const posSemana = ordenSemana.findIndex(([id]) => id === String(inter.user.id)) + 1;
    const posMes = ordenMes.findIndex(([id]) => id === String(inter.user.id)) + 1;
    await inter.reply({ ephemeral: true, content: `**📊 TU RANKING**\n\n📅 Hoy: #${posDia || '-'} con ${u.puntos_dia} pts\n📆 Semana: #${posSemana || '-'} con ${u.puntos_semana} pts\n🗓️ Mes: #${posMes || '-'} con ${u.puntos_mes} pts\n\n*Este mensaje se borra en 60s*` });
  }
  setTimeout(() => { inter.deleteReply().catch(() => {}); }, 60 * 1000);
});

client.on('ready', () => {
  console.log(`Bot Actividad listo ${client.user.tag}`);
  crearPanelGeneral();
  // Voz cada 1 min
  setInterval(async () => {
    const guild = client.guilds.cache.get(GUILD_ID);
    if (!guild) return;
    for (const [, vc] of guild.channels.cache.filter(c => c.isVoiceBased())) {
      for (const [, member] of vc.members) {
        if (member.user.bot) continue;
        const u = getUser(member.id);
        const vs = member.voice;
        if (vs.selfMute || vs.mute || vs.selfDeaf || vs.deaf) {
          addPuntos(member.id, PUNTOS.voz_muteado_min); u.voz_min_mute += 1;
        } else {
          addPuntos(member.id, PUNTOS.voz_activo_min); u.voz_min_activo += 1;
          const h = new Date().getHours();
          if (h >= 0 && h < 5) u.voz_madrugada_min += 1;
        }
        u.ultima_actividad = Date.now();
        await checkLogros(member);
      }
    }
    save();
  }, 60*1000);
  // Muerto cada 1h
  setInterval(async () => {
    const guild = client.guilds.cache.get(GUILD_ID);
    if (!guild) return;
    const rolMuerto = guild.roles.cache.find(r => r.name === 'Muerto');
    for (const [, member] of guild.members.cache) {
      if (member.user.bot) continue;
      const u = getUser(member.id);
      if (u.logros.includes('muerto')) continue;
      if (Date.now() - u.ultima_actividad >= 7*24*60*60*1000) {
        await darLogro(member, 'muerto');
        if (rolMuerto) {
          const quitar = member.roles.cache.filter(r => r.name !== '@everyone' && r.name !== 'Muerto');
          u.roles_guardados = [...quitar.keys()];
          try { await member.roles.remove(quitar, 'Muerto'); await member.roles.add(rolMuerto, 'Muerto'); } catch {}
          save();
        }
      }
    }
  }, 60*60*1000);
  // Ranking diario 22:00 Chile
  setInterval(async () => {
    const ahora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Santiago' }));
    if (ahora.getHours() === 22 && ahora.getMinutes() === 0) {
      const guild = client.guilds.cache.get(GUILD_ID);
      if (!guild) return;
      let canal = guild.channels.cache.find(c => c.name === '🏆-ranking');
      if (!canal) {
        canal = await guild.channels.create({ name: '🏆-ranking', permissionOverwrites: [{ id: guild.id, deny: [PermissionsBitField.Flags.SendMessages] }] });
      }
      if (ahora.getDate() === 1) await enviarMensual(guild, canal);
      else if (ahora.getDay() === 0) await enviarSemanal(guild, canal);
      else await enviarDiario(guild, canal);
    }
  }, 60*1000);
});

async function enviarDiario(guild, canal) {
  const top = Object.entries(data.users).sort((a,b) => b[1].puntos_dia - a[1].puntos_dia).slice(0,5);
  const medallas = ['🥇','🥈','🥉','4.','5.'];
  let txt = `📊 **RANKING DEL DÍA**\n\n`;
  top.forEach(([uid, u], i) => {
    const m = guild.members.cache.get(uid);
    const nombre = m ? m.displayName : `User ${uid}`;
    txt += `${medallas[i]} **${i+1}. ${nombre}** - ${u.puntos_dia} pts\n▸ ${u.mensajes} mensajes · ${u.voz_min_activo} min voz · ${u.pings_anotados} pings\n`;
  });
  txt += `\nTe quedan días para el Top Semanal. ¡Vamos!`;
  await canal.send(txt);
  for (const u of Object.values(data.users)) u.puntos_dia = 0;
  save();
}
async function enviarSemanal(guild, canal) {
  const top = Object.entries(data.users).sort((a,b) => b[1].puntos_semana - a[1].puntos_semana).slice(0,3);
  let txt = `🏆 **TOP SEMANAL**\n\n`;
  const medallas = ['🥇','🥈','🥉'];
  top.forEach(([uid, u], i) => {
    const m = guild.members.cache.get(uid);
    const nombre = m ? m.displayName : `User ${uid}`;
    const extra = i === 0 ? `\n🎁 Premio Sorpresa + rol \`👑 Top Semanal\`` : '';
    txt += `${medallas[i]} **${i+1}. ${nombre}** - ${u.puntos_semana} pts\n▸ ${u.mensajes} mensajes · ${Math.floor(u.voz_min_activo/60)}h voz · ${u.pings_anotados} pings${extra}\n`;
  });
  txt += `\nLos puntos semanales se resetean ahora. ¡Nueva semana, todos de 0!`;
  await canal.send(txt);
  let rolTop = guild.roles.cache.find(r => r.name === '👑 Top Semanal');
  if (!rolTop) rolTop = await guild.roles.create({ name: '👑 Top Semanal', color: 0xFFD700 });
  for (const m of rolTop.members.values()) { try { await m.roles.remove(rolTop); } catch {} }
  if (top[0]) {
    const ganador = guild.members.cache.get(top[0][0]);
    if (ganador) try { await ganador.roles.add(rolTop); } catch {}
  }
  for (const u of Object.values(data.users)) u.puntos_semana = 0;
  save();
}
async function enviarMensual(guild, canal) {
  const top = Object.entries(data.users).sort((a,b) => b[1].puntos_mes - a[1].puntos_mes).slice(0,3);
  let txt = `👑 **TOP MENSUAL**\n\n`;
  const medallas = ['🥇','🥈','🥉'];
  top.forEach(([uid, u], i) => {
    const m = guild.members.cache.get(uid);
    const nombre = m ? m.displayName : `User ${uid}`;
    const extra = i === 0 ? `\n🎁 Premio Sorpresa + rol \`🏆 Campeón del Mes\`` : '';
    txt += `${medallas[i]} **${i+1}. ${nombre}** - ${u.puntos_mes} pts\n▸ ${u.mensajes} mensajes · ${Math.floor(u.voz_min_activo/60)}h voz · ${u.pings_anotados} pings · ${u.logros.length} logros${extra}\n`;
  });
  txt += `\nLos puntos mensuales se resetean ahora. ¡Nuevo mes, todos de 0!\nTu historial de logros NO se borra, solo los puntos.`;
  await canal.send(txt);
  let rolC = guild.roles.cache.find(r => r.name === '🏆 Campeón del Mes');
  if (!rolC) rolC = await guild.roles.create({ name: '🏆 Campeón del Mes', color: 0xFFD700 });
  for (const m of rolC.members.values()) { try { await m.roles.remove(rolC); } catch {} }
  if (top[0]) {
    const ganador = guild.members.cache.get(top[0][0]);
    if (ganador) try { await ganador.roles.add(rolC); } catch {}
  }
  for (const u of Object.values(data.users)) u.puntos_mes = 0;
  save();
}

client.on('messageCreate', async (message) => {
  if (!message.guild) return;
  // Mensajes del bot de Pings
  if (message.author.id === ID_BOT_PINGS) {
    const contenido = message.content || '';
    if (contenido.includes('PING_CREADO')) {
      const uid = extraerId(contenido);
      if (uid) {
        const m = message.guild.members.cache.get(uid) || await message.guild.members.fetch(uid).catch(()=>null);
        if (m) await actividadPingCreado(m);
      }
      return;
    }
    if (contenido.includes('PING_COMPLETO')) {
      const ids = [...contenido.matchAll(/<@!?(\d+)>/g)].map(m => m[1]);
      if (ids.length >= 2) {
        const uidUltimo = ids[ids.length - 1];
        const m = message.guild.members.cache.get(uidUltimo) || await message.guild.members.fetch(uidUltimo).catch(()=>null);
        if (m) await actividadPingCompleto(m);
      }
      return;
    }
    if (contenido.includes('se apuntó como')) {
      const uid = extraerId(contenido);
      const mm = contenido.match(/se apuntó como (.+?) ✅/);
      if (uid && mm) {
        const m = message.guild.members.cache.get(uid) || await message.guild.members.fetch(uid).catch(()=>null);
        if (m) await actividadAnotacion(m, mm[1].trim());
      }
      return;
    }
    if (contenido.includes('cambió de')) {
      const uid = extraerId(contenido);
      const mm = contenido.match(/cambió de (.+?) a (.+?) 🔄/);
      if (uid && mm) {
        const m = message.guild.members.cache.get(uid) || await message.guild.members.fetch(uid).catch(()=>null);
        if (m) await actividadAnotacion(m, mm[2].trim(), mm[1].trim());
      }
      return;
    }
    if (contenido.includes('canceló su inscripción como')) {
      const uid = extraerId(contenido);
      const mm = contenido.match(/canceló su inscripción como (.+?) ❌/);
      if (uid && mm) {
        const u = getUser(uid);
        const b = baseRol(mm[1].trim());
        if (b) u['rol_'+b] = Math.max(0, (u['rol_'+b]||0)-1);
        u.pings_anotados = Math.max(0, u.pings_anotados-1);
        save();
      }
      return;
    }
    return;
  }
  if (message.author.bot) return;
  const u = getUser(message.author.id);
  u.mensajes += 1; addPuntos(message.author.id, PUNTOS.mensaje);
  if (u.logros.includes('muerto')) {
    u.logros = u.logros.filter(l => l !== 'muerto');
    await darLogro(message.member, 'revivido');
  }
  await checkLogros(message.member);
  save();
  // Comandos
  if (message.content === '/perfil') {
    const uu = getUser(message.author.id);
    const logrosTxt = uu.logros.map(l => `${LOGROS_DICT[l]?.emoji||''} ${LOGROS_DICT[l]?.nombre||l}`).join(', ') || 'Sin logros aún';
    const embed = new EmbedBuilder().setTitle(`Perfil de ${message.member.displayName}`).setColor(0x3498db)
      .addFields({ name:'Logros', value: logrosTxt.slice(0,1000), inline:false }, { name:'Puntos Semana', value:String(uu.puntos_semana), inline:true }, { name:'Puntos Mes', value:String(uu.puntos_mes), inline:true });
    await message.channel.send({ embeds: [embed] });
  }
  if (message.content === '/ranking') {
    const top = Object.entries(data.users).sort((a,b) => b[1].puntos_mes - a[1].puntos_mes).slice(0,10);
    let txt = `🏆 **RANKING MENSUAL - Top 10**\n\n`;
    top.forEach(([uid, uu], i) => {
      const m = message.guild.members.cache.get(uid);
      txt += `${i+1}. ${m ? m.displayName : uid} - ${uu.puntos_mes} pts - ${uu.logros.length} logros\n`;
    });
    await message.channel.send(txt);
  }
  if (message.content === '/logros') {
    let txt = `📜 **Lista de Logros**\n`;
    for (const l of LOGROS) txt += `${l.emoji} ${l.nombre} - ${l.desc} - +${puntosPorPrioridad(l.prio)} pts\n`;
    await message.channel.send(txt.slice(0,1900));
  }
});

if (!TOKEN) {
  console.log('FALTA DISCORD_TOKEN en Railway Variables');
  process.exit(1);
}
client.login(TOKEN);
