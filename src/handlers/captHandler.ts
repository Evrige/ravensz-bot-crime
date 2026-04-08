import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelType,
	Client,
	EmbedBuilder,
	GuildMember,
	ModalBuilder,
	TextChannel,
	TextInputBuilder,
	TextInputStyle,
} from "discord.js";
import { CAPT_ROLES_IDS, FAMILY_HIGH_ROLE_IDS } from "../config/staff";
import { CUSTOM_IDS } from "../constants/customIds";
import { config } from "../config/env";
const MAIN_FIELD = "Основной состав";
const RESERVE_FIELD = "Резерв";
const TIME_FIELD = "Время";
const COUNT_FIELD = "Слотов";
const ENEMY_FIELD = "Против";
const STATUS_FIELD = "Статус";
const EMPTY_VALUE = "—";
const DEFAULT_CAPT_COUNT = 35;

function isHighStaff(member: GuildMember | null) {
	if (!member) return false;
	return FAMILY_HIGH_ROLE_IDS.some((roleId) => member.roles.cache.has(roleId));
}

function getTierLabel(member: GuildMember | null) {
	const tierRoleIds = CAPT_ROLES_IDS.map((id) => id.trim()).filter(Boolean);
	const tierIndex = tierRoleIds.findIndex((roleId) => member?.roles.cache.has(roleId));
	if (tierIndex === -1) return "";

	return ` [T${tierRoleIds.length - tierIndex}]`;
}

async function formatUserList(guild: any, userIds: string[]) {
	if (!userIds.length) return EMPTY_VALUE;

	const lines = await Promise.all(
		userIds.map(async (id, index) => {
			const member = await guild.members.fetch(id).catch(() => null);
			return `${index + 1}. <@${id}>${getTierLabel(member)}`;
		}),
	);

	return lines.join("\n");
}

function extractMentions(value: string) {
	return [...value.matchAll(/<@!?(\d+)>/g)].map((match) => match[1]);
}

function parseUserId(raw: string) {
	const trimmed = raw.trim();
	if (!trimmed) return null;

	const mention = trimmed.match(/^<@!?(\d+)>$/);
	if (mention) return mention[1];

	return /^\d+$/.test(trimmed) ? trimmed : null;
}

function buildCaptRolesMention() {
	const uniqueRoleIds = [...new Set(CAPT_ROLES_IDS.map((id) => id.trim()).filter(Boolean))];
	return uniqueRoleIds.length ? uniqueRoleIds.map((id) => `<@&${id}>`).join(" ") : null;
}

async function sortUsersByTier(guild: any, userIds: string[]) {
	const uniqueUserIds = [...new Set(userIds)];
	const tierRoleIds = CAPT_ROLES_IDS.map((id) => id.trim()).filter(Boolean);
	const originalIndex = new Map(uniqueUserIds.map((id, index) => [id, index]));

	const members = await Promise.all(
		uniqueUserIds.map(async (userId) => {
			const member = await guild.members.fetch(userId).catch(() => null);
			return { userId, member };
		}),
	);

	return members
		.sort((a, b) => {
			const aTier = tierRoleIds.findIndex((roleId) => a.member?.roles.cache.has(roleId));
			const bTier = tierRoleIds.findIndex((roleId) => b.member?.roles.cache.has(roleId));
			const aRank = aTier === -1 ? Number.MAX_SAFE_INTEGER : aTier;
			const bRank = bTier === -1 ? Number.MAX_SAFE_INTEGER : bTier;

			if (aRank !== bRank) return aRank - bRank;

			return (originalIndex.get(a.userId) ?? 0) - (originalIndex.get(b.userId) ?? 0);
		})
		.map((entry) => entry.userId);
}

function buildPanelEmbed() {
	return new EmbedBuilder()
		.setTitle("Панель каптов")
		.setColor("DarkRed")
		.setDescription("Рега капта");
}

function buildPanelComponents() {
	return [
		new ActionRowBuilder<ButtonBuilder>().addComponents(
			new ButtonBuilder()
				.setCustomId(CUSTOM_IDS.CAPT_PANEL_CREATE)
				.setLabel("Создать капт")
				.setStyle(ButtonStyle.Danger),
		),
	];
}

function isCaptPanelMessage(message: any, botUserId?: string) {
	if (!message) return false;
	if (botUserId && message.author?.id !== botUserId) return false;

	const embed = message.embeds?.[0];
	const hasPanelTitle = embed?.title === "Панель каптов";
	const hasCreateButton = message.components?.some((row: any) =>
		row.components?.some((component: any) => component.customId === CUSTOM_IDS.CAPT_PANEL_CREATE),
	);

	return Boolean(hasPanelTitle && hasCreateButton);
}

async function buildCaptEmbed(guild: any, params: {
	time: string;
	maxPlayers: number;
	enemy: string;
	mainUsers: string[];
	reserveUsers: string[];
	createdById: string;
	frozen: boolean;
}) {
	const currentCount = params.mainUsers.length;
	const mainList = await formatUserList(guild, params.mainUsers);
	const reserveList = await formatUserList(guild, params.reserveUsers);

	return new EmbedBuilder()
		.setTitle("Регистрация на капт")
		.setColor("Red")
		.setDescription(
			`Нажми кнопку ниже, чтобы записаться.\nСейчас: **${currentCount}/${params.maxPlayers}**`,
		)
		.addFields(
			{ name: TIME_FIELD, value: params.time, inline: true },
			{ name: ENEMY_FIELD, value: params.enemy, inline: true },
			{ name: COUNT_FIELD, value: String(params.maxPlayers), inline: true },
			{ name: STATUS_FIELD, value: params.frozen ? "Заморожена" : "Открыта", inline: true },
			{ name: "Создал", value: `<@${params.createdById}>`, inline: false },
			{ name: MAIN_FIELD, value: mainList, inline: true },
			{ name: RESERVE_FIELD, value: reserveList, inline: true },
		)
		.setTimestamp();
}

function buildCaptComponents(frozen: boolean) {
	return [
		new ActionRowBuilder<ButtonBuilder>().addComponents(
			new ButtonBuilder()
				.setCustomId(CUSTOM_IDS.CAPT_ACCEPT)
				.setLabel("Записаться")
				.setStyle(ButtonStyle.Success),
			new ButtonBuilder()
				.setCustomId(CUSTOM_IDS.CAPT_DECLINE)
				.setLabel("Выйти")
				.setStyle(ButtonStyle.Secondary),
			new ButtonBuilder()
				.setCustomId(CUSTOM_IDS.CAPT_REPLACE)
				.setLabel("Замена")
				.setStyle(ButtonStyle.Danger),
			new ButtonBuilder()
				.setCustomId(CUSTOM_IDS.CAPT_TOGGLE_FREEZE)
				.setLabel(frozen ? "Разморозить" : "Заморозить")
				.setStyle(ButtonStyle.Primary),
		),
	];
}

function parseCaptState(embed: EmbedBuilder) {
	const json = embed.toJSON();
	const fields = json.fields ?? [];
	const time = fields.find((field) => field.name === TIME_FIELD)?.value ?? "Не указано";
	const enemy = fields.find((field) => field.name === ENEMY_FIELD)?.value ?? "Не указано";
	const maxPlayersRaw = fields.find((field) => field.name === COUNT_FIELD)?.value;
	const maxPlayers = Number(maxPlayersRaw) || DEFAULT_CAPT_COUNT;
	const frozen = (fields.find((field) => field.name === STATUS_FIELD)?.value ?? "").toLowerCase().includes("заморож");
	const mainUsers = extractMentions(fields.find((field) => field.name === MAIN_FIELD)?.value ?? "");
	const reserveUsers = extractMentions(fields.find((field) => field.name === RESERVE_FIELD)?.value ?? "");

	return { time, enemy, maxPlayers, frozen, mainUsers, reserveUsers };
}

async function rebuildCaptEmbed(guild: any, existing: any, state: { time: string; enemy?: string; maxPlayers: number; frozen: boolean; mainUsers: string[]; reserveUsers: string[] }) {
	const createdByValue = existing.fields?.find((field: any) => field.name === "Создал")?.value ?? "—";
	const currentCount = state.mainUsers.length;
	const mainList = await formatUserList(guild, state.mainUsers);
	const reserveList = await formatUserList(guild, state.reserveUsers);
	const enemyValue = state.enemy ?? existing.fields?.find((field: any) => field.name === ENEMY_FIELD)?.value ?? "Не указано";

	return new EmbedBuilder()
		.setTitle(existing.title ?? "Регистрация на капт")
		.setColor((existing.color as number) ?? 0xed4245)
		.setDescription(`Нажми кнопку ниже, чтобы записаться.\nСейчас: **${currentCount}/${state.maxPlayers}**`)
		.addFields(
			{ name: TIME_FIELD, value: state.time, inline: true },
			{ name: ENEMY_FIELD, value: enemyValue, inline: true },
			{ name: COUNT_FIELD, value: String(state.maxPlayers), inline: true },
			{ name: STATUS_FIELD, value: state.frozen ? "Заморожена" : "Открыта", inline: true },
			{ name: "Создал", value: createdByValue, inline: false },
			{ name: MAIN_FIELD, value: mainList, inline: true },
			{ name: RESERVE_FIELD, value: reserveList, inline: true },
		)
		.setTimestamp();
}

function isCaptRegistrationEmbed(embed: any) {
	return embed?.title === "Регистрация на капт";
}

function parseCaptStartDate(time: string) {
	const match = time.trim().match(/^(\d{1,2}):(\d{2})$/);
	if (!match) return null;

	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;

	const now = new Date();
	const captDate = new Date(now);
	captDate.setHours(hours, minutes, 0, 0);

	if (captDate.getTime() < now.getTime()) {
		captDate.setDate(captDate.getDate() + 1);
	}

	return captDate;
}

async function resolveCaptLogChannel(client: Client) {
	if (!config.CAPT_LOG_CHANNEL_ID) return null;

	const channel = await client.channels.fetch(config.CAPT_LOG_CHANNEL_ID).catch(() => null);
	if (!channel || channel.type !== ChannelType.GuildText) return null;

	return channel as TextChannel;
}

function scheduleCaptCleanup(message: any, time: string) {
	const captDate = parseCaptStartDate(time);
	if (!captDate) return;

	const deleteAt = new Date(captDate.getTime() + 30 * 60 * 1000);
	const delay = deleteAt.getTime() - Date.now();
	if (delay <= 0) return;

	setTimeout(async () => {
		try {
			const freshMessage = await message.channel.messages.fetch(message.id).catch(() => null);
			if (!freshMessage) return;

			const logChannel = await resolveCaptLogChannel(message.client);
			if (logChannel) {
				await logChannel.send({
					content: `🗑 Капт автоматически закрыт через 30 минут после времени **${time}**.`,
					embeds: freshMessage.embeds,
				}).catch(() => null);
			}

			await freshMessage.delete().catch(() => null);
		} catch (error) {
			console.error("capt cleanup error:", error);
		}
	}, delay);
}

async function resolveCaptRegistrationChannel(client: Client) {
	if (!config.CAPT_REGISTRATION_CHANNEL_ID) return null;

	const channel = await client.channels.fetch(config.CAPT_REGISTRATION_CHANNEL_ID).catch(() => null);
	if (!channel || channel.type !== ChannelType.GuildText) return null;

	return channel as TextChannel;
}

export async function ensureCaptPanel(client: Client) {
	if (!config.CAPT_PANEL_CHANNEL_ID) return;

	const channel = await client.channels.fetch(config.CAPT_PANEL_CHANNEL_ID).catch(() => null);
	if (!channel || channel.type !== ChannelType.GuildText) return;

	const textChannel = channel as TextChannel;
	const messages = await textChannel.messages.fetch({ limit: 100 }).catch(() => null);
	const existingPanels = (messages?.filter((message) => isCaptPanelMessage(message, client.user?.id)).values() ?? []);
	const panels = Array.from(existingPanels);
	const primaryPanel = panels[0];

	if (primaryPanel) {
		await primaryPanel.edit({ embeds: [buildPanelEmbed()], components: buildPanelComponents() }).catch(() => null);

		for (const duplicate of panels.slice(1)) {
			await duplicate.delete().catch(() => null);
		}

		return;
	}

	await textChannel.send({ embeds: [buildPanelEmbed()], components: buildPanelComponents() }).catch(() => null);
}

export async function handleCaptInteraction(interaction: any) {
	if (interaction.isButton?.() && interaction.customId === CUSTOM_IDS.CAPT_PANEL_CREATE) {
		const member = interaction.member as GuildMember | null;
		if (!isHighStaff(member)) {
			return interaction.reply({ content: "❌ Только хай-стаф может создавать капты.", ephemeral: true });
		}

		const modal = new ModalBuilder()
			.setCustomId(CUSTOM_IDS.CAPT_CREATE_MODAL)
			.setTitle("Создать капт");

		const timeInput = new TextInputBuilder()
			.setCustomId(CUSTOM_IDS.CAPT_CREATE_TIME_INPUT)
			.setLabel("Время капта")
			.setStyle(TextInputStyle.Short)
			.setRequired(true)
			.setPlaceholder("Например: 21:00");

		const countInput = new TextInputBuilder()
			.setCustomId(CUSTOM_IDS.CAPT_CREATE_COUNT_INPUT)
			.setLabel("Количество людей")
			.setStyle(TextInputStyle.Short)
			.setRequired(false)
			.setPlaceholder("По умолчанию 35");

		const enemyInput = new TextInputBuilder()
			.setCustomId(CUSTOM_IDS.CAPT_CREATE_ENEMY_INPUT)
			.setLabel("Против кого")
			.setStyle(TextInputStyle.Short)
			.setRequired(true)
			.setPlaceholder("Название семьи / фракции");

		modal.addComponents(
			new ActionRowBuilder<TextInputBuilder>().addComponents(timeInput),
			new ActionRowBuilder<TextInputBuilder>().addComponents(countInput),
			new ActionRowBuilder<TextInputBuilder>().addComponents(enemyInput),
		);

		return interaction.showModal(modal);
	}

	if (interaction.isModalSubmit?.() && interaction.customId === CUSTOM_IDS.CAPT_CREATE_MODAL) {
		const member = interaction.member as GuildMember | null;
		if (!isHighStaff(member)) {
			return interaction.reply({ content: "❌ Только хай-стаф может создавать капты.", ephemeral: true });
		}

		const time = interaction.fields.getTextInputValue(CUSTOM_IDS.CAPT_CREATE_TIME_INPUT).trim();
		const countRaw = interaction.fields.getTextInputValue(CUSTOM_IDS.CAPT_CREATE_COUNT_INPUT).trim();
		const enemy = interaction.fields.getTextInputValue(CUSTOM_IDS.CAPT_CREATE_ENEMY_INPUT).trim();
		const maxPlayers = countRaw ? Number(countRaw) : DEFAULT_CAPT_COUNT;

		if (!parseCaptStartDate(time)) {
			return interaction.reply({
				content: "❌ Время капта укажи в формате `HH:MM`, например `21:00`.",
				ephemeral: true,
			});
		}

		if (!Number.isFinite(maxPlayers) || maxPlayers < 1) {
			return interaction.reply({ content: "❌ Количество людей должно быть числом больше 0.", ephemeral: true });
		}

		const registrationChannel = await resolveCaptRegistrationChannel(interaction.client);
		if (!registrationChannel) {
			return interaction.reply({
				content: "❌ Не найден канал регистрации каптов. Проверь `CAPT_REGISTRATION_CHANNEL_ID`.",
				ephemeral: true,
			});
		}

		const embed = await buildCaptEmbed(interaction.guild, {
			time,
			maxPlayers: Math.floor(maxPlayers),
			enemy,
			mainUsers: [],
			reserveUsers: [],
			createdById: interaction.user.id,
			frozen: false,
		});

		const message = await registrationChannel.send({
			content: buildCaptRolesMention() ?? undefined,
			embeds: [embed],
			components: buildCaptComponents(false),
		});

		scheduleCaptCleanup(message, time);

		return interaction.reply({
			content: `✅ Регистрация на капт создана: ${message.url}`,
			ephemeral: true,
		});
	}

	if (interaction.isButton?.() && interaction.customId === CUSTOM_IDS.CAPT_REPLACE) {
		const member = interaction.member as GuildMember | null;
		if (!isHighStaff(member)) {
			return interaction.reply({ content: "❌ Заменять игроков может только хай-стаф.", ephemeral: true });
		}

		const modal = new ModalBuilder()
			.setCustomId(CUSTOM_IDS.CAPT_REPLACE_MODAL)
			.setTitle("Заменить игрока");

		const targetInput = new TextInputBuilder()
			.setCustomId(CUSTOM_IDS.CAPT_REPLACE_TARGET_INPUT)
			.setLabel("Номер игрока в основе")
			.setStyle(TextInputStyle.Short)
			.setRequired(true)
			.setPlaceholder("Например: 3");

		const replacementInput = new TextInputBuilder()
			.setCustomId(CUSTOM_IDS.CAPT_REPLACE_WITH_INPUT)
			.setLabel("Номер игрока из резерва")
			.setStyle(TextInputStyle.Short)
			.setRequired(false)
			.setPlaceholder("Пусто = первый из резерва");

		modal.addComponents(
			new ActionRowBuilder<TextInputBuilder>().addComponents(targetInput),
			new ActionRowBuilder<TextInputBuilder>().addComponents(replacementInput),
		);

		return interaction.showModal(modal);
	}

	if (interaction.isButton?.() && interaction.customId === CUSTOM_IDS.CAPT_TOGGLE_FREEZE) {
		const member = interaction.member as GuildMember | null;
		if (!isHighStaff(member)) {
			return interaction.reply({ content: "❌ Замораживать капт может только хай-стаф.", ephemeral: true });
		}

		const originalEmbed = interaction.message?.embeds?.[0];
		if (!isCaptRegistrationEmbed(originalEmbed)) return;

		const state = parseCaptState(EmbedBuilder.from(originalEmbed));
		const updatedEmbed = await rebuildCaptEmbed(interaction.guild, originalEmbed.toJSON(), {
			...state,
			frozen: !state.frozen,
		});

		await interaction.update({
			embeds: [updatedEmbed],
			components: buildCaptComponents(!state.frozen),
		});
		return;
	}

	if (
		interaction.isButton?.() &&
		(interaction.customId === CUSTOM_IDS.CAPT_ACCEPT || interaction.customId === CUSTOM_IDS.CAPT_DECLINE)
	) {
		const originalEmbed = interaction.message?.embeds?.[0];
		if (!isCaptRegistrationEmbed(originalEmbed)) return;

		const state = parseCaptState(EmbedBuilder.from(originalEmbed));
		if (state.frozen) {
			return interaction.reply({
				content: "❌ Эта регистрация заморожена. Сейчас нельзя записаться или выйти.",
				ephemeral: true,
			});
		}

		const userId = interaction.user.id;
		const mainUsers = state.mainUsers.filter((id) => id !== userId);
		const reserveUsers = state.reserveUsers.filter((id) => id !== userId);

		if (interaction.customId === CUSTOM_IDS.CAPT_ACCEPT) {
			if (mainUsers.length < state.maxPlayers) {
				mainUsers.push(userId);
			} else {
				reserveUsers.push(userId);
			}
		} else {
			const removedFromMain = state.mainUsers.includes(userId);
			if (removedFromMain && reserveUsers.length > 0) {
				const sortedReserve = await sortUsersByTier(interaction.guild, reserveUsers);
				const promoted = sortedReserve[0];
				reserveUsers.length = 0;
				reserveUsers.push(...sortedReserve.slice(1));
				if (promoted) mainUsers.push(promoted);
			}
		}

		const sortedMainUsers = await sortUsersByTier(interaction.guild, mainUsers);
		const sortedReserveUsers = await sortUsersByTier(interaction.guild, reserveUsers);

		const updatedEmbed = await rebuildCaptEmbed(interaction.guild, originalEmbed.toJSON(), {
			time: state.time,
			maxPlayers: state.maxPlayers,
			frozen: state.frozen,
			mainUsers: sortedMainUsers,
			reserveUsers: sortedReserveUsers,
		});

		await interaction.update({
			embeds: [updatedEmbed],
			components: buildCaptComponents(state.frozen),
		});
		return;
	}

	if (interaction.isModalSubmit?.() && interaction.customId === CUSTOM_IDS.CAPT_REPLACE_MODAL) {
		const member = interaction.member as GuildMember | null;
		if (!isHighStaff(member)) {
			return interaction.reply({ content: "❌ Заменять игроков может только хай-стаф.", ephemeral: true });
		}

		const originalEmbed = interaction.message?.embeds?.[0];
		if (!isCaptRegistrationEmbed(originalEmbed)) return;

		const targetIndex = Number(interaction.fields.getTextInputValue(CUSTOM_IDS.CAPT_REPLACE_TARGET_INPUT).trim());
		const replacementRaw = interaction.fields.getTextInputValue(CUSTOM_IDS.CAPT_REPLACE_WITH_INPUT);
		const replacementIndex = replacementRaw.trim() ? Number(replacementRaw.trim()) : null;

		if (!Number.isInteger(targetIndex) || targetIndex < 1) {
			return interaction.reply({ content: "❌ Укажи корректный номер игрока из основы.", ephemeral: true });
		}

		const state = parseCaptState(EmbedBuilder.from(originalEmbed));
		const targetId = state.mainUsers[targetIndex - 1];
		if (!targetId) {
			return interaction.reply({ content: "❌ Этот игрок не находится в основном составе.", ephemeral: true });
		}

		let nextMainUsers = state.mainUsers.filter((id) => id !== targetId);
		let nextReserveUsers = [...state.reserveUsers];

		if (replacementIndex !== null && (!Number.isInteger(replacementIndex) || replacementIndex < 1)) {
			return interaction.reply({ content: "❌ Укажи корректный номер игрока из резерва.", ephemeral: true });
		}

		const candidateId =
			replacementIndex !== null
				? nextReserveUsers[replacementIndex - 1] ?? null
				: nextReserveUsers[0] ?? null;

		if (!candidateId) {
			return interaction.reply({ content: "❌ Резерв пуст, заменить некого.", ephemeral: true });
		}

		nextReserveUsers = nextReserveUsers.filter((id) => id !== candidateId);
		nextMainUsers.push(candidateId);

		const sortedMainUsers = await sortUsersByTier(interaction.guild, nextMainUsers);
		const sortedReserveUsers = await sortUsersByTier(interaction.guild, nextReserveUsers);

		const updatedEmbed = await rebuildCaptEmbed(interaction.guild, originalEmbed.toJSON(), {
			time: state.time,
			maxPlayers: state.maxPlayers,
			frozen: state.frozen,
			mainUsers: sortedMainUsers,
			reserveUsers: sortedReserveUsers,
		});

		await interaction.update({
			embeds: [updatedEmbed],
			components: buildCaptComponents(state.frozen),
		});
	}
}
