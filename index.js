require('dotenv').config();
const { Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, SlashCommandBuilder, REST, Routes, ButtonBuilder, ButtonStyle } = require('discord.js');
const { db, getUser, add, tocarActividad } = require('./db');
const cron = require('node-cron');

// Crear tabla de avisos si no existe (para que no tengas que tocar db.js)
db.exec(`
CREATE TABLE IF NOT EXISTS avisos_config (
  guild_id TEXT PRIMARY KEY,
  canal_id TEXT,
  mensaje_rol TEXT DEFAULT '@everyone 🎉 ¡{usuario} subió de {rol_origen} a {rol_destino}!',
  mensaje_apodo TEXT DEFAULT '@everyone ✏️ {usuario} se cambió el apodo de {apodo_viejo} a {apodo_nuevo}',
  avisar_rol INTEGER DEFAULT 1,
  avisar_apodo INTEGER DEFAULT 1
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

// ================= VOZ =================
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

// ================= AVISOS @everyone =================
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

// ================= MENSAJES / PINGS =================
client.on('messageCreate', msg => {
  if(msg.author.bot) return;
  tocarActividad(msg.author.id, msg.author.username);
  add(msg.author.id, msg.author.username, 'mensajes', 1);
  if(msg.mentions.users.size > 0){
    add(msg.author.id, msg.author.username, 'pings_lanzados', msg.mentions.users.size);
    msg.mentions.users.forEach(u => {
      if(!u.bot) add(u.id, u.username, 'pings_recibidos', 1);
    });
  }
});

client.on('messageReactionAdd', (reaction, user) => {
  if(user.bot) return;
  tocarActividad(user.id, user.username);
});

// ================= PRESENCIA / CONECTADO INACTIVO =================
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
      if(estuvoInactivo && segundos > 5){
        add(userId, username, 'tiempo_inactivo_seg', segundos);
      }
      if(segundos > 5){
        add(userId, username, 'tiempo_conectado_seg', segundos);
      }
      db.prepare('DELETE FROM presencia_sesiones WHERE user_id=?').run(userId);
    }
  } else {
    if(!sesion){
      db.prepare('INSERT OR REPLACE INTO presencia_sesiones (user_id, inicio, estado) VALUES (?,?,?)').run(userId, new Date().toISOString(), estado);
    }
  }
});

// ================= VOZ STATE =================
client.on('voiceStateUpdate', (oldState, newState) => {
  const userId = newState.id;
  const member = newState.member || oldState.member;
  if(!member) return;
  tocarActividad(userId, member.user.username);
  if(!newState.channelId){
    cerrarSesion(userId, member.user.username);
    return;
  }
  const nuevoEstado = getEstadoVoice(newState);
  const sesion = sesiones.get(userId);
  if(!sesion){
    sesiones.set(userId, { inicio: Date.now(), estado: nuevoEstado });
  } else if(sesion.estado !== nuevoEstado){
    cerrarSesion(userId, member.user.username);
    sesiones.set(userId, { inicio: Date.now(), estado: nuevoEstado });
  }
});

// ================= CAMBIO DE APODO =================
client.on('guildMemberUpdate', async (oldMember, newMember) => {
  if(oldMember.nickname === newMember.nickname) return;
  enviarAviso(newMember.guild, 'apodo', {
    userId: newMember.id,
    username: newMember.user.username,
    apodoViejo: oldMember.nickname || oldMember.user.username,
    apodoNuevo: newMember.nickname || newMember.user.username
  });
});

// ================= CREAR REGLAS CON MENÚ =================
const creandoRegla = new Map();

client.on('interactionCreate', async interaction => {
  if(interaction.user && !interaction.user.bot){
    try{ tocarActividad(interaction.user.id, interaction.user.username); }catch(e){}
    try{ add(interaction.user.id, interaction.user.username, 'interacciones', 1); }catch(e){}
  }

  // --- /panel - MENU CLICKEABLE ---
  if(interaction.isChatInputCommand() && interaction.commandName === 'panel'){
    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_tabla').setLabel('📊 Tabla').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('btn_perfil').setLabel('👤 Mi Perfil').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('btn_reglas').setLabel('📜 Ver Reglas').setStyle(ButtonStyle.Secondary),
    );
    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_regla').setLabel('⚙️ Crear Regla').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('btn_config_avisos').setLabel('🔔 Configurar Avisos').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('btn_limpieza').setLabel('🧹 Limpieza').setStyle(ButtonStyle.Danger),
    );
    await interaction.reply({ content: '**🎛️ Panel de Actividad**\nElige qué quieres hacer, no necesitas escribir comandos:', components: [row1, row2], ephemeral: true });
    return;
  }

  // --- Botones del panel ---
  if(interaction.isButton()){
    if(interaction.customId === 'btn_tabla'){
      await interaction.deferReply({ ephemeral: true });
      const rows = db.prepare('SELECT * FROM usuarios ORDER BY mensajes DESC LIMIT 10').all();
      for (const r of rows) {
        const s = sesiones.get(r.user_id);
        if (s) {
          const seg = Math.floor((Date.now() - s.inicio) / 1000);
          if (s.estado === 'activo') r.voz_activo_seg = (r.voz_activo_seg || 0) + seg;
          if (s.estado === 'mute') r.voz_mute_seg = (r.voz_mute_seg || 0) + seg;
          if (s.estado === 'sordo') r.voz_sordo_seg = (r.voz_sordo_seg || 0) + seg;
        }
      }
      const texto = rows.map((r,i)=> {
        const diasSinAct = r.last_activity ? Math.floor((Date.now() - new Date(r.last_activity).getTime()) / 86400000) : 999;
        return `**${i+1}.** ${r.username} - 💬 ${r.mensajes} | 🏓 ${r.pings_lanzados} | 🎙️ ${((r.voz_activo_seg||0)/3600).toFixed(2)}h activo | 🔇 ${((r.voz_mute_seg||0)/3600).toFixed(2)}h mute | 👻 ${((r.tiempo_inactivo_seg||0)/3600).toFixed(2)}h | 😴 ${diasSinAct}d`;
      }).join('\n');
      await interaction.editReply({ embeds: [new EmbedBuilder().setTitle('📊 Tabla de Actividad').setDescription(texto || 'Sin datos aún').setColor(0x5865F2)] });
      return;
    }
    if(interaction.customId === 'btn_perfil'){
      await interaction.deferReply({ ephemeral: true });
      const u = getUser(interaction.user.id, interaction.user.username);
      const s = sesiones.get(interaction.user.id);
      let activo = u.voz_activo_seg || 0;
      let mute = u.voz_mute_seg || 0;
      let sordo = u.voz_sordo_seg || 0;
      if (s) {
        const seg = Math.floor((Date.now() - s.inicio) / 1000);
        if (s.estado === 'activo') activo += seg;
        if (s.estado === 'mute') mute += seg;
        if (s.estado === 'sordo') sordo += seg;
      }
      const diasSinAct = u.last_activity ? Math.floor((Date.now() - new Date(u.last_activity).getTime()) / 86400000) : 999;
      await interaction.editReply(`**${u.username}**\n💬 Mensajes: ${u.mensajes}\n🏓 Pings lanzados: ${u.pings_lanzados} | Recibidos: ${u.pings_recibidos}\n🖱️ Interacciones: ${u.interacciones}\n🎙️ Voz Activo: ${(activo/3600).toFixed(2)}h\n🔇 Voz Mute: ${(mute/3600).toFixed(2)}h\n🔕 Voz Sordo: ${(sordo/3600).toFixed(2)}h\n👻 Conectado sin interactuar: ${((u.tiempo_inactivo_seg||0)/3600).toFixed(2)}h\n😴 Sin actividad hace: ${diasSinAct} días`);
      return;
    }
    if(interaction.customId === 'btn_reglas'){
      const reglas = db.prepare('SELECT * FROM reglas WHERE guild_id=? AND activo=1').all(interaction.guild.id);
      if(!reglas.length) return interaction.reply({ content: 'No hay reglas aún. Usa Crear Regla', ephemeral: true });
      const texto = reglas.map(r => `**ID ${r.id}** - ${r.rol_origen_nombre} → ${r.rol_destino_nombre} | ${r.cantidad} ${r.condicion} en ${r.dias} días | Quitar: ${r.quitar_si_no_cumple ? 'Sí' : 'No'}`).join('\n');
      await interaction.reply({ content: texto, ephemeral: true });
      return;
    }
    if(interaction.customId === 'btn_limpieza'){
      const dias = 14;
      const rows = db.prepare(`SELECT * FROM usuarios WHERE last_activity <= datetime('now', ?) ORDER BY last_activity ASC LIMIT 20`).all(`-${dias} days`);
      if(!rows.length) return interaction.reply({ content: `✅ Nadie lleva más de ${dias} días sin actividad.`, ephemeral: true });
      const texto = rows.map(r => {
        const d = Math.floor((Date.now() - new Date(r.last_activity).getTime())/86400000);
        return `• ${r.username} - ${d} días sin actividad - 💬 ${r.mensajes} msgs - 👻 ${((r.tiempo_inactivo_seg||0)/3600).toFixed(1)}h conectado inactivo`;
      }).join('\n');
      await interaction.reply({ embeds: [new EmbedBuilder().setTitle(`🧹 Limpieza - Más de ${dias} días sin actividad`).setDescription(texto).setColor(0xED4245)], ephemeral: true });
      return;
    }
    if(interaction.customId === 'btn_config_regla'){
      if(!interaction.memberPermissions.has('Administrator')) return interaction.reply({ content: '❌ Solo admins.', ephemeral: true });
      const roles = interaction.guild.roles.cache.filter(r => !r.managed && r.name !== '@everyone').map(r => ({ label: r.name.slice(0,100), value: r.id })).slice(0,25);
      const row1 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_origen').setPlaceholder('1. Elige ROL ORIGEN').addOptions(roles));
      const row2 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_destino').setPlaceholder('2. Elige ROL DESTINO').addOptions(roles));
      const row3 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_condicion').setPlaceholder('3. Elige CONDICIÓN').addOptions([
        { label: '🎙️ Horas en Voz Activo', value: 'voz_activo' },
        { label: '🔇 Horas en Voz Muteado', value: 'voz_mute' },
        { label: '🔕 Horas en Voz Ensordecido', value: 'voz_sordo' },
        { label: '💬 Cantidad de Mensajes', value: 'mensajes' },
        { label: '🏓 Pings Lanzados', value: 'pings_lanzados' },
        { label: '🏓 Pings Recibidos', value: 'pings_recibidos' },
        { label: '🖱️ Interacciones', value: 'interacciones' },
        { label: '😴 Días SIN actividad en el server', value: 'inactividad' },
        { label: '👻 Horas conectado pero SIN interactuar', value: 'tiempo_inactivo' },
      ]));
      creandoRegla.set(interaction.user.id, { guildId: interaction.guild.id });
      await interaction.reply({ content: '⚙️ **Crear nueva regla** - Elige en orden:', components: [row1, row2, row3], ephemeral: true });
      return;
    }
    if(interaction.customId === 'btn_config_avisos'){
      if(!interaction.memberPermissions.has('Administrator')) return interaction.reply({ content: '❌ Solo admins.', ephemeral: true });
      const canales = interaction.guild.channels.cache.filter(c => c.isTextBased()).map(c => ({ label: '#'+c.name.slice(0,95), value: c.id })).slice(0,25);
      const row = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('aviso_canal').setPlaceholder('Elige en qué canal se avisa').addOptions(canales));
      await interaction.reply({ content: '🔔 **¿En qué canal mando los avisos de @everyone?**', components: [row], ephemeral: true });
      return;
    }
    return;
  }

  // --- /config-regla ---
  if(interaction.isChatInputCommand() && interaction.commandName === 'config-regla'){
    if(!interaction.memberPermissions.has('Administrator')) return interaction.reply({ content: '❌ Solo admins.', ephemeral: true });
    const roles = interaction.guild.roles.cache.filter(r => !r.managed && r.name !== '@everyone').map(r => ({ label: r.name.slice(0,100), value: r.id })).slice(0,25);
    const row1 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_origen').setPlaceholder('1. Elige ROL ORIGEN').addOptions(roles));
    const row2 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_destino').setPlaceholder('2. Elige ROL DESTINO').addOptions(roles));
    const row3 = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_condicion').setPlaceholder('3. Elige CONDICIÓN').addOptions([
      { label: '🎙️ Horas en Voz Activo', value: 'voz_activo' },
      { label: '🔇 Horas en Voz Muteado', value: 'voz_mute' },
      { label: '🔕 Horas en Voz Ensordecido', value: 'voz_sordo' },
      { label: '💬 Cantidad de Mensajes', value: 'mensajes' },
      { label: '🏓 Pings Lanzados', value: 'pings_lanzados' },
      { label: '🏓 Pings Recibidos', value: 'pings_recibidos' },
      { label: '🖱️ Interacciones', value: 'interacciones' },
      { label: '😴 Días SIN actividad en el server', value: 'inactividad' },
      { label: '👻 Horas conectado pero SIN interactuar', value: 'tiempo_inactivo' },
    ]));
    creandoRegla.set(interaction.user.id, { guildId: interaction.guild.id });
    await interaction.reply({ content: '⚙️ **Crear nueva regla** - Elige en orden:', components: [row1, row2, row3], ephemeral: true });
  }

  // --- /config-avisos ---
  if(interaction.isChatInputCommand() && interaction.commandName === 'config-avisos'){
    if(!interaction.memberPermissions.has('Administrator')) return interaction.reply({ content: '❌ Solo admins.', ephemeral: true });
    const canales = interaction.guild.channels.cache.filter(c => c.isTextBased()).map(c => ({ label: '#'+c.name.slice(0,95), value: c.id })).slice(0,25);
    const row = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('aviso_canal').setPlaceholder('Elige en qué canal se avisa').addOptions(canales));
    await interaction.reply({ content: '🔔 **¿En qué canal mando los avisos de @everyone?**', components: [row], ephemeral: true });
  }

  // --- Menús ---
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
      await interaction.reply({ content: `✅ Origen: **${rol.name}**\nAhora elige el Rol Destino.`, ephemeral: true });
    }
    if(interaction.customId === 'regla_destino'){
      const rol = interaction.guild.roles.cache.get(valor);
      data.rol_destino = valor; data.rol_destino_nombre = rol.name;
      await interaction.reply({ content: `✅ Destino: **${rol.name}**\nAhora elige la Condición.`, ephemeral: true });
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
      await interaction.reply({ content: `✅ **Regla creada!**\n**${data2.rol_origen_nombre}** → **${data2.rol_destino_nombre}**\nCondición: **${data2.condicion}** = ${data2.cantidad} en ${data2.dias} días\nQuitar si deja de cumplir: ${quitar ? 'Sí' : 'No'}`, ephemeral: true });
    }
  }

  // --- Modal ---
  if(interaction.isModalSubmit() && interaction.customId === 'aviso_modal'){
    const msgRol = interaction.fields.getTextInputValue('msg_rol');
    const msgApodo = interaction.fields.getTextInputValue('msg_apodo');
    db.prepare('UPDATE avisos_config SET mensaje_rol=?, mensaje_apodo=? WHERE guild_id=?').run(msgRol, msgApodo, interaction.guild.id);
    await interaction.reply({ content: `✅ **Avisos guardados!**\n\n**Rol:** ${msgRol}\n**Apodo:** ${msgApodo}\n\nVariables: {usuario} {nombre} {rol_origen} {rol_destino} {apodo_viejo} {apodo_nuevo} + @everyone`, ephemeral: true });
    return;
  }
  if(interaction.isModalSubmit() && interaction.customId === 'regla_modal'){
    const data = creandoRegla.get(interaction.user.id);
    const cantidad = parseInt(interaction.fields.getTextInputValue('cantidad'));
    const dias = parseInt(interaction.fields.getTextInputValue('dias'));
    if(!data?.rol_origen || !data?.rol_destino || !data?.condicion) return interaction.reply({ content: '❌ Te faltó elegir rol o condición. Vuelve a hacer /panel > Crear Regla', ephemeral: true });
    const info = db.prepare('INSERT INTO reglas (guild_id, rol_origen_id, rol_origen_nombre, rol_destino_id, rol_destino_nombre, condicion, cantidad, dias) VALUES (?,?,?,?,?,?,?,?)').run(data.guildId, data.rol_origen, data.rol_origen_nombre, data.rol_destino, data.rol_destino_nombre, data.condicion, cantidad, dias);
    data.pendiente = info.lastInsertRowid;
    data.cantidad = cantidad; data.dias = dias;
    creandoRegla.set(interaction.user.id, data);
    const rowQuitar = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('regla_quitar').setPlaceholder('¿Quitar rol si deja de cumplir?').addOptions([
      { label: '✅ Sí, quitar y devolver al rol origen', value: '1' },
      { label: '❌ No, que se quede con el rol', value: '0' },
    ]));
    await interaction.reply({ content: 'Último paso: ¿Quitar rol si deja de cumplir?', components: [rowQuitar], ephemeral: true });
  }

  // --- Comandos viejos ---
  if(interaction.isChatInputCommand()){
    if(interaction.commandName === 'tabla'){
      await interaction.deferReply();
      const rows = db.prepare('SELECT * FROM usuarios ORDER BY mensajes DESC LIMIT 10').all();
      for (const r of rows) {
        const s = sesiones.get(r.user_id);
        if (s) {
          const seg = Math.floor((Date.now() - s.inicio) / 1000);
          if (s.estado === 'activo') r.voz_activo_seg = (r.voz_activo_seg || 0) + seg;
          if (s.estado === 'mute') r.voz_mute_seg = (r.voz_mute_seg || 0) + seg;
          if (s.estado === 'sordo') r.voz_sordo_seg = (r.voz_sordo_seg || 0) + seg;
        }
      }
      const texto = rows.map((r,i)=> {
        const diasSinAct = r.last_activity ? Math.floor((Date.now() - new Date(r.last_activity).getTime()) / 86400000) : 999;
        return `**${i+1}.** ${r.username} - 💬 ${r.mensajes} | 🏓 ${r.pings_lanzados} | 🎙️ ${((r.voz_activo_seg||0)/3600).toFixed(2)}h activo | 🔇 ${((r.voz_mute_seg||0)/3600).toFixed(2)}h mute | 👻 Inactivo conectado: ${((r.tiempo_inactivo_seg||0)/3600).toFixed(2)}h | 😴 Sin actividad: ${diasSinAct}d`;
      }).join('\n');
      await interaction.editReply({ embeds: [new EmbedBuilder().setTitle('📊 Tabla de Actividad').setDescription(texto || 'Sin datos aún').setColor(0x5865F2)] });
    }
    if(interaction.commandName === 'perfil'){
      await interaction.deferReply();
      const u = getUser(interaction.user.id, interaction.user.username);
      const s = sesiones.get(interaction.user.id);
      let activo = u.voz_activo_seg || 0;
      let mute = u.voz_mute_seg || 0;
      let sordo = u.voz_sordo_seg || 0;
      if (s) {
        const seg = Math.floor((Date.now() - s.inicio) / 1000);
        if (s.estado === 'activo') activo += seg;
        if (s.estado === 'mute') mute += seg;
        if (s.estado === 'sordo') sordo += seg;
      }
      const diasSinAct = u.last_activity ? Math.floor((Date.now() - new Date(u.last_activity).getTime()) / 86400000) : 999;
      await interaction.editReply(`**${u.username}**\n💬 Mensajes: ${u.mensajes}\n🏓 Pings lanzados: ${u.pings_lanzados} | Recibidos: ${u.pings_recibidos}\n🖱️ Interacciones: ${u.interacciones}\n🎙️ Voz Activo: ${(activo/3600).toFixed(2)}h\n🔇 Voz Mute: ${(mute/3600).toFixed(2)}h\n🔕 Voz Sordo: ${(sordo/3600).toFixed(2)}h\n👻 Conectado sin interactuar: ${((u.tiempo_inactivo_seg||0)/3600).toFixed(2)}h\n😴 Sin actividad hace: ${diasSinAct} días`);
    }
    if(interaction.commandName === 'ver-reglas'){
      const reglas = db.prepare('SELECT * FROM reglas WHERE guild_id=? AND activo=1').all(interaction.guild.id);
      if(!reglas.length) return interaction.reply({ content: 'No hay reglas aún. Usa /panel > Crear Regla', ephemeral: true });
      const texto = reglas.map(r => `**ID ${r.id}** - ${r.rol_origen_nombre} → ${r.rol_destino_nombre} | ${r.cantidad} ${r.condicion} en ${r.dias} días | Quitar: ${r.quitar_si_no_cumple ? 'Sí' : 'No'}`).join('\n');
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
      if(!rows.length) return interaction.reply({ content: `✅ Nadie lleva más de ${dias} días sin actividad.`, ephemeral: true });
      const texto = rows.map(r => {
        const d = Math.floor((Date.now() - new Date(r.last_activity).getTime())/86400000);
        return `• ${r.username} - ${d} días sin actividad - 💬 ${r.mensajes} msgs - 👻 ${((r.tiempo_inactivo_seg||0)/3600).toFixed(1)}h conectado inactivo`;
      }).join('\n');
      await interaction.reply({ embeds: [new EmbedBuilder().setTitle(`🧹 Limpieza - Más de ${dias} días sin actividad`).setDescription(texto).setColor(0xED4245)], ephemeral: true });
    }
  }
});

// ================= MOTOR DE REGLAS =================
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
            await member.roles.remove(rolOrigen);
            await member.roles.add(rolDestino);
            enviarAviso(guild, 'rol', { userId: member.id, username: member.user.username, rolOrigen: rolOrigen.name, rolDestino: rolDestino.name });
          }
        }catch(e){}
      }
      if(regla.quitar_si_no_cumple === 1){
        const activos = db.prepare(`SELECT user_id FROM usuarios WHERE last_activity > datetime('now', ?)`).all(`-${regla.cantidad} days`);
        for(const u of activos){
          try{
            const member = await guild.members.fetch(u.user_id);
            if(member.roles.cache.has(rolDestino.id)){
              await member.roles.remove(rolDestino);
              await member.roles.add(rolOrigen);
              enviarAviso(guild, 'rol', { userId: member.id, username: member.user.username, rolOrigen: rolDestino.name, rolDestino: rolOrigen.name });
            }
          }catch(e){}
        }
      }
      continue;
    }
    let cumplen = [];
    if(regla.condicion.startsWith('voz_')){
      const tipo = regla.condicion === 'voz_activo' ? 'activo' : regla.condicion === 'voz_mute' ? 'mute' : 'sordo';
      cumplen = db.prepare(`SELECT user_id FROM voz_logs WHERE tipo=? AND fecha >= datetime('now', ?) GROUP BY user_id HAVING SUM(segundos) >= ?`).all(tipo, `-${regla.dias} days`, regla.cantidad * 3600).map(r=>r.user_id);
    } else if(regla.condicion === 'tiempo_inactivo'){
      cumplen = db.prepare(`SELECT user_id FROM usuarios WHERE tiempo_inactivo_seg >= ?`).all(regla.cantidad * 3600).map(r=>r.user_id);
    } else {
      cumplen = db.prepare(`SELECT user_id FROM usuarios WHERE ${regla.condicion} >= ?`).all(regla.cantidad).map(r=>r.user_id);
    }
    for(const userId of cumplen){
      try{
        const member = await guild.members.fetch(userId);
        if(member.roles.cache.has(rolOrigen.id) && !member.roles.cache.has(rolDestino.id)){
          await member.roles.remove(rolOrigen);
          await member.roles.add(rolDestino);
          enviarAviso(guild, 'rol', { userId: member.id, username: member.user.username, rolOrigen: rolOrigen.name, rolDestino: rolDestino.name });
        }
      }catch(e){}
    }
    if(regla.quitar_si_no_cumple === 1){
      try{
        const miembrosConDestino = guild.members.cache.filter(m => m.roles.cache.has(rolDestino.id));
        for(const [, member] of miembrosConDestino){
          if(!cumplen.includes(member.id)){
            await member.roles.remove(rolDestino);
            await member.roles.add(rolOrigen);
            enviarAviso(guild, 'rol', { userId: member.id, username: member.user.username, rolOrigen: rolDestino.name, rolDestino: rolOrigen.name });
          }
        }
      }catch(e){}
    }
  }
}
cron.schedule('0 * * * *', revisarRoles);

// ================= READY - CORREGIDO PARA QUE /panel SALGA AL TIRO =================
client.once('ready', async () => {
  console.log(`✅ Conectado como ${client.user.tag}`);
  for (const guild of client.guilds.cache.values()) {
    try { await guild.members.fetch(); } catch(e){}
    for (const channel of guild.channels.cache.values()) {
      if (channel.isVoiceBased && channel.isVoiceBased()) {
        for (const [, member] of channel.members) {
          if (member.user.bot) continue;
          const estado = getEstadoVoice(member);
          sesiones.set(member.id, { inicio: Date.now(), estado });
          console.log(`Recuperado en voz: ${member.user.username} - ${estado}`);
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
    new SlashCommandBuilder().setName('limpieza').setDescription('Ver usuarios sin actividad').addIntegerOption(o=>o.setName('dias').setDescription('Días sin actividad, ej: 14').setRequired(false)),
  ].map(c=>c.toJSON());

  // CAMBIO CLAVE: comandos por servidor = aparecen en segundos, no en 1 hora
  const rest = new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
  for (const guild of client.guilds.cache.values()) {
    try {
      await rest.put(Routes.applicationGuildCommands(client.user.id, guild.id), {body: cmds});
      console.log(`✅ Comandos en ${guild.name}`);
    } catch(e){ console.log('Error comandos en '+guild.name, e.message) }
  }
  console.log('✅ Comandos registrados');
});

const http = require('http');
http.createServer((req, res) => {
  res.writeHead(200);
  res.end('Bot de actividad online');
}).listen(process.env.PORT || 3000);

client.login(process.env.DISCORD_TOKEN);
