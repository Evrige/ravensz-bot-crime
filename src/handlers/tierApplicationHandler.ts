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

const TIER_PANEL_TITLE = "Подача на тир";
const TIER_REVIEW_TITLE = "Заявка на тир";
const TIER_LINK_FIELD = "Ссылка";
const TIER_AUTHOR_FIELD = "Игрок";
const TIER_STATUS_FIELD = "Статус";

function isHighStaff(member: GuildMember | null) {
	return !!member && FAMILY_HIGH_ROLE_IDS.some((roleId) => member.roles.cache.has(roleId));
}

function buildTierPanelEmbed() {
	return new EmbedBuilder()
		.setTitle(TIER_PANEL_TITLE)
		.setColor("DarkBlue")
		.setDescription("Нажми кнопку ниже, чтобы подать заявку на тир.");
}

function buildTierPanelComponents() {
	return [
		new ActionRowBuilder<ButtonBuilder>().addComponents(
			new ButtonBuilder()
				.setCustomId(CUSTOM_IDS.TIER_PANEL_APPLY)
				.setLabel("Подать на тир")
				.setStyle(ButtonStyle.Primary),
		),
	];
}

function isTierPanelMessage(message: any, botUserId?: string) {
	if (!message) return false;
	if (botUserId && message.author?.id !== botUserId) return false;

	return Boolean(
		message.embeds?.[0]?.title === TIER_PANEL_TITLE &&
			message.components?.some((row: any) =>
				row.components?.some((component: any) => component.customId === CUSTOM_IDS.TIER_PANEL_APPLY),
			),
	);
}

function parseMentionedUserId(value?: string) {
	if (!value) return null;
	const match = value.match(/<@!?(\d+)>/);
	return match?.[1] ?? null;
}

function getTierLabelByIndex(index: number) {
	return `Тир ${CAPT_ROLES_IDS.length - index}`;
}

function buildTierReviewEmbed(params: { userId: string; link: string; status?: string }) {
	return new EmbedBuilder()
		.setTitle(TIER_REVIEW_TITLE)
		.setColor("Blue")
		.addFields(
			{ name: TIER_AUTHOR_FIELD, value: `<@${params.userId}>`, inline: false },
			{ name: TIER_LINK_FIELD, value: params.link, inline: false },
			{ name: TIER_STATUS_FIELD, value: params.status ?? "На рассмотрении", inline: false },
		)
		.setTimestamp();
}

async function buildTierReviewComponents(guild: any, userId: string) {
	const member = await guild.members.fetch(userId).catch(() => null);
	const normalizedTierRoleIds = CAPT_ROLES_IDS.map((id) => id.trim()).filter(Boolean);
	const currentTierIndex = normalizedTierRoleIds.findIndex((roleId) => member?.roles.cache.has(roleId));
	const allowedTierIndexes =
		currentTierIndex === -1
			? normalizedTierRoleIds.map((_, index) => index)
			: normalizedTierRoleIds.map((_, index) => index).filter((index) => index > currentTierIndex);

	const approveButtons = allowedTierIndexes.map((index) =>
		new ButtonBuilder()
			.setCustomId(`${CUSTOM_IDS.TIER_APPROVE_PREFIX}${normalizedTierRoleIds[index]}`)
			.setLabel(getTierLabelByIndex(index))
			.setStyle(ButtonStyle.Success),
	);

	const rows: ActionRowBuilder<ButtonBuilder>[] = [];
	const firstRow = new ActionRowBuilder<ButtonBuilder>();

	for (const button of approveButtons.slice(0, 4)) {
		firstRow.addComponents(button);
	}

	firstRow.addComponents(
		new ButtonBuilder()
			.setCustomId(CUSTOM_IDS.TIER_DECLINE)
			.setLabel("Отклонить")
			.setStyle(ButtonStyle.Danger),
	);

	rows.push(firstRow);

	return rows;
}

async function resolveTierReviewChannel(client: Client) {
	if (!config.TIER_REVIEW_CHANNEL_ID) return null;

	const channel = await client.channels.fetch(config.TIER_REVIEW_CHANNEL_ID).catch(() => null);
	if (!channel || channel.type !== ChannelType.GuildText) return null;

	return channel as TextChannel;
}

async function resolveTierLogChannel(client: Client) {
	if (!config.TIER_LOG_CHANNEL_ID) return null;

	const channel = await client.channels.fetch(config.TIER_LOG_CHANNEL_ID).catch(() => null);
	if (!channel || channel.type !== ChannelType.GuildText) return null;

	return channel as TextChannel;
}

async function sendTierLog(client: Client, content: string, embed?: any) {
	const logChannel = await resolveTierLogChannel(client);
	if (!logChannel) return;

	await logChannel.send({
		content,
		embeds: embed ? [embed] : [],
	}).catch(() => null);
}

async function notifyDeclineInDm(client: Client, userId: string, reason: string) {
	const user = await client.users.fetch(userId).catch(() => null);
	if (!user) return;

	await user.send(`Ваша заявка на тир отклонена.\nПричина: ${reason}`).catch(() => null);
}

async function notifyApproveInDm(client: Client, userId: string, tierLabel: string) {
	const user = await client.users.fetch(userId).catch(() => null);
	if (!user) return;

	await user.send(`Ваша заявка одобрена. Вам выдан ${tierLabel}.`).catch(() => null);
}

export async function ensureTierPanel(client: Client) {
	if (!config.TIER_PANEL_CHANNEL_ID) return;

	const channel = await client.channels.fetch(config.TIER_PANEL_CHANNEL_ID).catch(() => null);
	if (!channel || channel.type !== ChannelType.GuildText) return;

	const textChannel = channel as TextChannel;
	const messages = await textChannel.messages.fetch({ limit: 100 }).catch(() => null);
	const existingPanels = Array.from(
		messages?.filter((message) => isTierPanelMessage(message, client.user?.id)).values() ?? [],
	);
	const primaryPanel = existingPanels[0];

	if (primaryPanel) {
		await primaryPanel.edit({ embeds: [buildTierPanelEmbed()], components: buildTierPanelComponents() }).catch(() => null);

		for (const duplicate of existingPanels.slice(1)) {
			await duplicate.delete().catch(() => null);
		}

		return;
	}

	await textChannel.send({ embeds: [buildTierPanelEmbed()], components: buildTierPanelComponents() }).catch(() => null);
}

export async function handleTierApplicationInteraction(interaction: any) {
	if (interaction.isButton?.() && interaction.customId === CUSTOM_IDS.TIER_PANEL_APPLY) {
		const modal = new ModalBuilder()
			.setCustomId(CUSTOM_IDS.TIER_APPLY_MODAL)
			.setTitle("Подача на тир");

		const linkInput = new TextInputBuilder()
			.setCustomId(CUSTOM_IDS.TIER_APPLY_LINK_INPUT)
			.setLabel("Ссылка")
			.setStyle(TextInputStyle.Short)
			.setRequired(true)
			.setPlaceholder("Вставь ссылку");

		modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(linkInput));
		return interaction.showModal(modal);
	}

	if (interaction.isModalSubmit?.() && interaction.customId === CUSTOM_IDS.TIER_APPLY_MODAL) {
		const reviewChannel = await resolveTierReviewChannel(interaction.client);
		if (!reviewChannel) {
			return interaction.reply({
				content: "❌ Не найден канал для проверки tier-заявок.",
				ephemeral: true,
			});
		}

		const link = interaction.fields.getTextInputValue(CUSTOM_IDS.TIER_APPLY_LINK_INPUT).trim();
		const embed = buildTierReviewEmbed({ userId: interaction.user.id, link });
		const components = await buildTierReviewComponents(interaction.guild, interaction.user.id);
		const highMention = config.CAPT_HIGH_ID ? `<@&${config.CAPT_HIGH_ID}>` : "";

		await reviewChannel.send({
			content: highMention || undefined,
			embeds: [embed],
			components,
		});

		return interaction.reply({
			content: "✅ Заявка на тир отправлена.",
			ephemeral: true,
		});
	}

	if (interaction.isButton?.() && interaction.customId === CUSTOM_IDS.TIER_DECLINE) {
		const member = interaction.member as GuildMember | null;
		if (!isHighStaff(member)) {
			return interaction.reply({ content: "❌ Только хай-стаф может проверять tier-заявки.", ephemeral: true });
		}

		const modal = new ModalBuilder()
			.setCustomId(`${CUSTOM_IDS.TIER_DECLINE_MODAL}_${interaction.message.id}`)
			.setTitle("Причина отклонения");

		const reasonInput = new TextInputBuilder()
			.setCustomId(CUSTOM_IDS.TIER_DECLINE_REASON_INPUT)
			.setLabel("Причина")
			.setStyle(TextInputStyle.Paragraph)
			.setRequired(true);

		modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(reasonInput));
		return interaction.showModal(modal);
	}

	if (interaction.isButton?.() && interaction.customId.startsWith(CUSTOM_IDS.TIER_APPROVE_PREFIX)) {
		const member = interaction.member as GuildMember | null;
		if (!isHighStaff(member)) {
			return interaction.reply({ content: "❌ Только хай-стаф может проверять tier-заявки.", ephemeral: true });
		}

		const roleId = interaction.customId.replace(CUSTOM_IDS.TIER_APPROVE_PREFIX, "");
		const embed = interaction.message?.embeds?.[0];
		if (!embed || embed.title !== TIER_REVIEW_TITLE) return;

		const userId = parseMentionedUserId(embed.fields?.find((field: any) => field.name === TIER_AUTHOR_FIELD)?.value);
		if (!userId) {
			return interaction.reply({ content: "❌ Не удалось определить игрока из заявки.", ephemeral: true });
		}

		const targetMember = await interaction.guild.members.fetch(userId).catch(() => null);
		if (!targetMember) {
			return interaction.reply({ content: "❌ Игрок не найден на сервере.", ephemeral: true });
		}

		const tierRoleIdsToRemove = CAPT_ROLES_IDS
			.map((id) => id.trim())
			.filter((id) => Boolean(id) && id !== roleId && targetMember.roles.cache.has(id));

		if (tierRoleIdsToRemove.length > 0) {
			await targetMember.roles.remove(tierRoleIdsToRemove).catch(() => null);
		}

		await targetMember.roles.add(roleId).catch(() => null);

		const normalizedTierRoleIds = CAPT_ROLES_IDS.map((id) => id.trim()).filter(Boolean);
		const tierIndex = normalizedTierRoleIds.findIndex((id) => id === roleId);
		const tierLabel = tierIndex === -1 ? "новый тир" : getTierLabelByIndex(tierIndex);
		const updatedEmbed = buildTierReviewEmbed({
			userId,
			link: embed.fields?.find((field: any) => field.name === TIER_LINK_FIELD)?.value ?? "—",
			status: `Одобрено: ${tierLabel} • <@${interaction.user.id}>`,
		});

		await interaction.deferUpdate().catch(() => null);
		await notifyApproveInDm(interaction.client, userId, tierLabel);
		await sendTierLog(interaction.client, `✅ ${tierLabel} выдан пользователю <@${userId}> модератором <@${interaction.user.id}>.`, updatedEmbed);
		await interaction.message.delete().catch(() => null);
		return;
	}

	if (interaction.isModalSubmit?.() && interaction.customId.startsWith(`${CUSTOM_IDS.TIER_DECLINE_MODAL}_`)) {
		const member = interaction.member as GuildMember | null;
		if (!isHighStaff(member)) {
			return interaction.reply({ content: "❌ Только хай-стаф может проверять tier-заявки.", ephemeral: true });
		}

		const embed = interaction.message?.embeds?.[0];
		if (!embed || embed.title !== TIER_REVIEW_TITLE) return;

		const reason = interaction.fields.getTextInputValue(CUSTOM_IDS.TIER_DECLINE_REASON_INPUT).trim();
		const userId = parseMentionedUserId(embed.fields?.find((field: any) => field.name === TIER_AUTHOR_FIELD)?.value);
		if (!userId) {
			return interaction.reply({ content: "❌ Не удалось определить игрока из заявки.", ephemeral: true });
		}

		const updatedEmbed = buildTierReviewEmbed({
			userId,
			link: embed.fields?.find((field: any) => field.name === TIER_LINK_FIELD)?.value ?? "—",
			status: `Отклонено • <@${interaction.user.id}>\nПричина: ${reason}`,
		});

		await interaction.deferUpdate().catch(() => null);
		await notifyDeclineInDm(interaction.client, userId, reason);
		await sendTierLog(interaction.client, `❌ Заявка на тир отклонена для <@${userId}> модератором <@${interaction.user.id}>.`, updatedEmbed);
		await interaction.message.delete().catch(() => null);
	}
}
