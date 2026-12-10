import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
} from 'discord.js';

export const GUILD_ID = '1575522895755743386';
export const VERIFY_BUTTON_ID = `lh:verify:${GUILD_ID}`;

function parseEmoji(value) {
  const raw = String(value || '').trim();
  const custom = raw.match(/^<(a?):([a-zA-Z0-9_]{2,32}):(\d{17,20})>$/);
  if (custom) {
    return {
      button: { id: custom[3], name: custom[2], animated: custom[1] === 'a' },
      reaction: custom[3],
      comparison: custom[3],
    };
  }
  if (!raw) throw new Error('Emoji tidak boleh kosong.');
  return { button: raw, reaction: raw, comparison: raw };
}

function toButtonStyle(style) {
  if (style === 'primary') return ButtonStyle.Primary;
  if (style === 'secondary') return ButtonStyle.Secondary;
  return ButtonStyle.Success;
}

export function buildVerificationEmbed(config) {
  const embed = new EmbedBuilder()
    .setColor(config.color || '#5865f2')
    .setTitle(config.title)
    .setDescription(config.description)
    .setTimestamp();
  if (config.author) embed.setAuthor({ name: config.author });
  if (config.thumbnailUrl) embed.setThumbnail(config.thumbnailUrl);
  if (config.footer) embed.setFooter({ text: config.footer });
  return embed;
}

export function buildVerificationComponents(config) {
  if (!config.buttonEnabled) return [];
  const emoji = parseEmoji(config.buttonEmoji);
  const button = new ButtonBuilder()
    .setCustomId(VERIFY_BUTTON_ID)
    .setLabel(config.buttonLabel)
    .setStyle(toButtonStyle(config.buttonStyle))
    .setEmoji(emoji.button);
  return [new ActionRowBuilder().addComponents(button)];
}

export function getReactionEmoji(config) {
  return parseEmoji(config.reactionEmoji);
}

export async function fetchVerificationMetadata(client) {
  const guild = await client.guilds.fetch(GUILD_ID);
  const [channels, roles] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
  return {
    channels: [...channels.values()]
      .filter((channel) => channel && [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type))
      .map((channel) => ({ id: channel.id, name: channel.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    roles: [...roles.values()]
      .filter((role) => role && role.id !== guild.id && !role.managed)
      .map((role) => ({ id: role.id, name: role.name, position: role.position }))
      .sort((a, b) => b.position - a.position || a.name.localeCompare(b.name)),
  };
}

export async function validateVerificationRoles(client, config) {
  const guild = await client.guilds.fetch(GUILD_ID);
  const [targetRole, botMember] = await Promise.all([
    guild.roles.fetch(config.roleId),
    guild.members.fetchMe(),
  ]);
  if (!targetRole || targetRole.id === guild.id || targetRole.managed) {
    throw new Error('Role verified tidak ditemukan atau tidak dapat diberikan oleh bot.');
  }
  if (botMember.roles.highest.comparePositionTo(targetRole) <= 0) {
    throw new Error('Posisi role bot harus lebih tinggi dari role verified sebelum pesan dapat diterbitkan.');
  }
  if (config.unverifiedRoleId) {
    const unverifiedRole = await guild.roles.fetch(config.unverifiedRoleId).catch(() => null);
    if (!unverifiedRole || unverifiedRole.id === guild.id || unverifiedRole.managed) {
      throw new Error('Role unverified tidak ditemukan atau tidak dapat dicabut oleh bot.');
    }
    if (botMember.roles.highest.comparePositionTo(unverifiedRole) <= 0) {
      throw new Error('Posisi role bot harus lebih tinggi dari role unverified sebelum pesan dapat diterbitkan.');
    }
  }
}

export async function sendVerificationMessage(client, config) {
  const guild = await client.guilds.fetch(GUILD_ID);
  const channel = await guild.channels.fetch(config.channelId);
  if (!channel || channel.guildId !== GUILD_ID || !channel.isTextBased() || typeof channel.send !== 'function') {
    throw new Error('Channel tujuan tidak ditemukan atau bukan channel teks yang dapat mengirim pesan.');
  }
  const message = await channel.send({
    embeds: [buildVerificationEmbed(config)],
    components: buildVerificationComponents(config),
    allowedMentions: { parse: [], roles: [] },
  });
  let warning = '';
  if (config.reactionEnabled) {
    try {
      await message.react(getReactionEmoji(config).reaction);
    } catch (error) {
      warning = `Pesan terkirim, tetapi reaction gagal ditambahkan: ${error?.message || 'periksa izin Add Reactions.'}`;
    }
  }
  return { messageId: message.id, warning };
}

export async function updateVerificationMessage(client, config, messageId) {
  const guild = await client.guilds.fetch(GUILD_ID);
  const channel = await guild.channels.fetch(config.channelId);
  if (!channel || channel.guildId !== GUILD_ID || !channel.isTextBased() || typeof channel.messages?.fetch !== 'function') {
    throw new Error('Channel tujuan tidak ditemukan atau bukan channel teks yang dapat mengirim pesan.');
  }
  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (!message || message.guildId !== GUILD_ID) {
    throw new Error('Pesan yang tersimpan tidak ditemukan di channel terpilih. Kirim pesan baru untuk membuat pesan verifikasi.');
  }
  await message.edit({
    embeds: [buildVerificationEmbed(config)],
    components: buildVerificationComponents(config),
    allowedMentions: { parse: [], roles: [] },
  });

  const desired = config.reactionEnabled ? getReactionEmoji(config).comparison : '';
  const currentReactions = await message.reactions.fetch();
  for (const reaction of currentReactions.values()) {
    const emojiId = reaction.emoji.id;
    const reactionKey = emojiId || reaction.emoji.name;
    if (reaction.me && reactionKey !== desired) {
      await reaction.users.remove(client.user.id);
    }
  }
  let warning = '';
  if (config.reactionEnabled) {
    const botReactionExists = [...currentReactions.values()].some((reaction) =>
      reaction.me && (reaction.emoji.id || reaction.emoji.name) === desired
    );
    if (!botReactionExists) {
      try {
        await message.react(getReactionEmoji(config).reaction);
      } catch (error) {
        warning = `Embed diperbarui, tetapi reaction gagal disinkronkan: ${error?.message || 'periksa izin Add Reactions.'}`;
      }
    }
  }
  return { messageId: message.id, warning };
}

export async function applyVerificationRole(guild, userId, config) {
  const [member, targetRole, botMember] = await Promise.all([
    guild.members.fetch(userId),
    guild.roles.fetch(config.roleId),
    guild.members.fetchMe(),
  ]);
  if (!targetRole || targetRole.guild.id !== GUILD_ID) {
    return { success: false, message: 'Role verified tidak ditemukan. Hubungi admin server.' };
  }
  if (targetRole.id === guild.id || targetRole.managed) {
    return { success: false, message: 'Role verified tidak dapat diberikan oleh bot.' };
  }
  if (member.roles.cache.has(targetRole.id)) {
    return { success: false, message: 'Kamu sudah terverifikasi!' };
  }
  if (botMember.roles.highest.comparePositionTo(targetRole) <= 0) {
    return { success: false, message: 'Bot tidak dapat memberikan role: posisi role bot harus lebih tinggi dari role verified.' };
  }

  const unverifiedRole = config.unverifiedRoleId
    ? await guild.roles.fetch(config.unverifiedRoleId).catch(() => null)
    : null;
  if (config.unverifiedRoleId && !unverifiedRole) {
    return { success: false, message: 'Role unverified tidak ditemukan. Periksa kembali konfigurasi role.' };
  }
  if (unverifiedRole && (unverifiedRole.id === guild.id || unverifiedRole.managed)) {
    return { success: false, message: 'Role unverified tidak dapat dicabut oleh bot.' };
  }
  if (unverifiedRole && member.roles.cache.has(unverifiedRole.id) &&
      botMember.roles.highest.comparePositionTo(unverifiedRole) <= 0) {
    return { success: false, message: 'Bot tidak dapat mencabut role unverified: naikkan posisi role bot di atas role tersebut.' };
  }

  await member.roles.add(targetRole, 'Discord verification panel');
  if (unverifiedRole && member.roles.cache.has(unverifiedRole.id)) {
    await member.roles.remove(unverifiedRole, 'Member completed Discord verification');
  }
  return { success: true, message: 'Verifikasi berhasil! Selamat datang di server.' };
}
