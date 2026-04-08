import {
	AuditLogEvent,
	ChannelType,
	Client,
	Collection,
	DMChannel,
	GuildBasedChannel,
	Guild,
	GuildMember,
	PartialGuildMember,
	PartialUser,
	Role,
	TextChannel,
	User,
} from "discord.js";
import { config } from "../config/env";

const DISCORD_LIMIT = 1900;

let loggerClient: Client | null = null;
let consolePatched = false;
let processHandlersBound = false;
let isForwardingConsole = false;

function truncate(text: string) {
	return text.length > DISCORD_LIMIT ? `${text.slice(0, DISCORD_LIMIT - 3)}...` : text;
}

function chunkText(text: string) {
	const chunks: string[] = [];

	for (let i = 0; i < text.length; i += DISCORD_LIMIT) {
		chunks.push(text.slice(i, i + DISCORD_LIMIT));
	}

	return chunks.length ? chunks : [text];
}

function stringifyUnknown(value: unknown) {
	if (typeof value === "string") return value;

	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return String(value);
	}
}

function formatConsoleArgs(args: unknown[]) {
	return args.map((arg) => stringifyUnknown(arg)).join(" ");
}

async function resolveLogChannel() {
	if (!loggerClient || !config.LOG_CHANNEL_ID) return null;

	const channel = await loggerClient.channels.fetch(config.LOG_CHANNEL_ID).catch(() => null);
	if (!channel || channel.type !== ChannelType.GuildText) return null;

	return channel as TextChannel;
}

export async function sendServerLog(message: string) {
	const channel = await resolveLogChannel();
	if (!channel) return;

	for (const chunk of chunkText(message)) {
		await channel.send({ content: chunk }).catch(() => null);
	}
}

function patchConsole() {
	if (consolePatched) return;
	consolePatched = true;

	const originalLog = console.log.bind(console);
	const originalWarn = console.warn.bind(console);
	const originalError = console.error.bind(console);

	const forward =
		(level: "LOG" | "WARN" | "ERROR", original: (...args: unknown[]) => void) =>
			(...args: unknown[]) => {
				original(...args);

				if (isForwardingConsole || !loggerClient || !config.LOG_CHANNEL_ID) return;

				const body = truncate(formatConsoleArgs(args));
				if (!body) return;

				isForwardingConsole = true;
				void sendServerLog(`[\`${level}\`] \`\`\`\n${body}\n\`\`\``).finally(() => {
					isForwardingConsole = false;
				});
			};

	console.log = forward("LOG", originalLog);
	console.warn = forward("WARN", originalWarn);
	console.error = forward("ERROR", originalError);
}

function mentionUser(user?: User | PartialUser | null) {
	return user ? `<@${user.id}>` : "неизвестно";
}

function isGuildChannel(channel: GuildBasedChannel | DMChannel | null): channel is GuildBasedChannel {
	return !!channel && "guild" in channel;
}

function channelLabel(channel: GuildBasedChannel | null) {
	return channel ? `${channel.name} (\`${channel.id}\`)` : "неизвестный канал";
}

function bindProcessHandlers() {
	if (processHandlersBound) return;
	processHandlersBound = true;

	process.on("unhandledRejection", (reason) => {
		const text = stringifyUnknown(reason);
		void sendServerLog(`[\`UNHANDLED_REJECTION\`] \`\`\`\n${truncate(text)}\n\`\`\``);
	});

	process.on("uncaughtException", (error) => {
		const text = error?.stack || error?.message || String(error);
		void sendServerLog(`[\`UNCAUGHT_EXCEPTION\`] \`\`\`\n${truncate(text)}\n\`\`\``);
	});
}

async function findAuditExecutor(fetcher: () => Promise<Collection<string, any>>, fallback = "неизвестно") {
	try {
		const entries = await fetcher();
		const entry = entries.first();
		return entry?.executor ? mentionUser(entry.executor) : fallback;
	} catch {
		return fallback;
	}
}

async function findTargetAuditExecutor(guild: Guild, type: AuditLogEvent, targetId: string, fallback = "неизвестно") {
	try {
		const logs = await guild.fetchAuditLogs({ type, limit: 6 });
		const now = Date.now();

		const entry = logs.entries.find((item: any) => {
			const entryTargetId = item.target?.id;
			const created = item.createdTimestamp ?? 0;

			return entryTargetId === targetId && now - created < 15_000;
		});

		return entry?.executor ? mentionUser(entry.executor) : fallback;
	} catch {
		return fallback;
	}
}

export async function initServerLogger(client: Client) {
	loggerClient = client;
	patchConsole();
	bindProcessHandlers();

	client.on("guildMemberAdd", (member: GuildMember) => {
		void sendServerLog(`👤 Зашёл участник: ${mentionUser(member.user)} в сервер **${member.guild.name}**`);
	});

	client.on("guildMemberRemove", (member: GuildMember | PartialGuildMember) => {
		const user = member.user;
		const userLabel = user ? `**${user.tag}** (\`${member.id}\`)` : `ID \`${member.id}\``;
		void sendServerLog(`🚪 Вышел участник: ${userLabel}`);
	});

	client.on("channelCreate", async (channel) => {
		if (!isGuildChannel(channel)) return;

		const executor = await findTargetAuditExecutor(channel.guild, AuditLogEvent.ChannelCreate, channel.id);
		void sendServerLog(`📝 Создан канал: **${channelLabel(channel)}**\nКто: ${executor}`);
	});

	client.on("channelDelete", async (channel) => {
		if (!isGuildChannel(channel)) return;

		const executor = await findTargetAuditExecutor(channel.guild, AuditLogEvent.ChannelDelete, channel.id);
		void sendServerLog(`🗑 Удалён канал: **${channelLabel(channel)}**\nКто: ${executor}`);
	});

	client.on("channelUpdate", async (oldChannel, newChannel) => {
		if (!isGuildChannel(oldChannel) || !isGuildChannel(newChannel)) return;
		if (oldChannel.name === newChannel.name) return;

		const executor = await findTargetAuditExecutor(newChannel.guild, AuditLogEvent.ChannelUpdate, newChannel.id);
		void sendServerLog(
			`✏️ Канал переименован: **${oldChannel.name}** -> **${newChannel.name}** (\`${newChannel.id}\`)\nКто: ${executor}`,
		);
	});

	client.on("roleCreate", async (role: Role) => {
		const executor = await findTargetAuditExecutor(role.guild, AuditLogEvent.RoleCreate, role.id);
		void sendServerLog(`➕ Создана роль: **${role.name}** (\`${role.id}\`)\nКто: ${executor}`);
	});

	client.on("roleDelete", async (role: Role) => {
		const executor = await findTargetAuditExecutor(role.guild, AuditLogEvent.RoleDelete, role.id);
		void sendServerLog(`➖ Удалена роль: **${role.name}** (\`${role.id}\`)\nКто: ${executor}`);
	});

	client.on("roleUpdate", async (oldRole: Role, newRole: Role) => {
		if (oldRole.name === newRole.name) return;

		const executor = await findTargetAuditExecutor(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id);
		void sendServerLog(`🏷 Роль переименована: **${oldRole.name}** -> **${newRole.name}**\nКто: ${executor}`);
	});

	client.on("guildBanAdd", async (ban) => {
		const executor = await findAuditExecutor(() =>
			ban.guild.fetchAuditLogs({ type: 22 as any, limit: 1 }).then((x) => x.entries),
		);
		void sendServerLog(`⛔ Бан: ${mentionUser(ban.user)}. Модератор: ${executor}`);
	});

	client.on("guildBanRemove", async (ban) => {
		const executor = await findAuditExecutor(() =>
			ban.guild.fetchAuditLogs({ type: 23 as any, limit: 1 }).then((x) => x.entries),
		);
		void sendServerLog(`✅ Разбан: ${mentionUser(ban.user)}. Модератор: ${executor}`);
	});

	client.on("messageDelete", (message) => {
		if (!message.guild || message.author?.bot) return;

		const content = truncate(message.content || "[без текста]");
		void sendServerLog(
			`🧹 Удалено сообщение от ${mentionUser(message.author)} в <#${message.channelId}>:\n\`\`\`\n${content}\n\`\`\``,
		);
	});

	client.on("messageBulkDelete", (messages) => {
		const first = messages.first();
		if (!first?.guild) return;
		void sendServerLog(`🧺 Массовое удаление сообщений: **${messages.size}** шт. в <#${first.channelId}>`);
	});

	client.on("emojiCreate", (emoji) => {
		void sendServerLog(`😀 Добавлен эмодзи: **${emoji.name ?? emoji.id}**`);
	});

	client.on("emojiDelete", (emoji) => {
		void sendServerLog(`😶 Удалён эмодзи: **${emoji.name ?? emoji.id}**`);
	});

	await sendServerLog(`✅ Логирование сервера подключено. Канал: <#${config.LOG_CHANNEL_ID}>`);
}
