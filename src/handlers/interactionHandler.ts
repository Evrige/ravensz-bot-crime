import { Interaction, MessageFlags } from "discord.js";
import "dotenv/config";
import { familyCommand } from "../commands/application";
import {
	balanceCheckCommand,
	balanceCommand,
	giveCommand,
	takeCommand,
} from "../commands/balanceKeeper";
import { marketAddCommand, marketCommand } from "../commands/market";
import {
	banCommand,
	muteCommand,
	unbanCommand,
	unmuteCommand,
	unwarnCommand,
	warnCommand,
} from "../commands/moderation-command";
import { profileCommand } from "../commands/profile";
import { recruitCommand } from "../commands/recruit";
import { recruitStatsCommand } from "../commands/recruit-stats";
import { staffListCommand } from "../commands/staff-list";
import { streamerAddCommand } from "../commands/streamer-add";
import { streamerRemoveCommand } from "../commands/streamer-remove";
import { voiceTopCommand } from "../commands/voiceTop";
import { weeklyFeeAddCommand } from "../commands/weekly-fee-add";
import { weeklyFeePanelCommand } from "../commands/weekly-fee-panel";
import { weeklyFeeRemoveCommand } from "../commands/weekly-fee-remove";
import { CUSTOM_COMMAND } from "../constants/customIds";
import { client } from "../index";
import { handleFamilyButtons } from "./application/ravens-family/handleFamilyButtons";
import { handleCaptInteraction } from "./captHandler";
import { handleTierApplicationInteraction } from "./tierApplicationHandler";
import { handleFamilySubmit } from "./application/ravens-family/handleFamilySubmit";
import { handleWeeklyFeeUI } from "./handleWeeklyFeeUI";
import { handleMarketButtons } from "./market/handleMarketButtons";
import { handleMarketModalSubmit } from "./market/handleMarketModalSubmit";
import { handleStaffListToggle } from "../services/updateStaffList";

const commandsMap: Record<string, any> = {
	[CUSTOM_COMMAND.FAMILY_APPLICATION]: familyCommand,
	[CUSTOM_COMMAND.MUTE]: muteCommand,
	[CUSTOM_COMMAND.UNMUTE]: unmuteCommand,
	[CUSTOM_COMMAND.BAN]: banCommand,
	[CUSTOM_COMMAND.UNBAN]: unbanCommand,
	[CUSTOM_COMMAND.WARN]: warnCommand,
	[CUSTOM_COMMAND.UNWARN]: unwarnCommand,
	[CUSTOM_COMMAND.VOICETOP]: voiceTopCommand,
	[CUSTOM_COMMAND.STAFF_LIST]: staffListCommand,
	[CUSTOM_COMMAND.RECRUIT_STATS]: recruitStatsCommand,
	[CUSTOM_COMMAND.STREAMER_ADD]: streamerAddCommand,
	[CUSTOM_COMMAND.STREAMER_REMOVE]: streamerRemoveCommand,
	[CUSTOM_COMMAND.BALANCE]: balanceCommand,
	[CUSTOM_COMMAND.BALANCE_GIVE]: giveCommand,
	[CUSTOM_COMMAND.BALANCE_TAKE]: takeCommand,
	[CUSTOM_COMMAND.BALANCE_CHECK]: balanceCheckCommand,
	[CUSTOM_COMMAND.MARKET]: marketCommand,
	[CUSTOM_COMMAND.MARKET_ADD]: marketAddCommand,
	[CUSTOM_COMMAND.PROFILE]: profileCommand,
	[CUSTOM_COMMAND.FEE_ADD]: weeklyFeeAddCommand,
	[CUSTOM_COMMAND.FEE_PANEL]: weeklyFeePanelCommand,
	[CUSTOM_COMMAND.FEE_REMOVE]: weeklyFeeRemoveCommand,
	[CUSTOM_COMMAND.RECRUIT]: recruitCommand,
};

export async function handleInteractions(interaction: Interaction) {
	try {
		if (interaction.isChatInputCommand()) {
			const command = commandsMap[interaction.commandName];
			if (!command) return;

			await command.execute(interaction);
			return;
		}

		if (interaction.isButton()) {
			await handleCaptInteraction(interaction);
			await handleTierApplicationInteraction(interaction);
			await handleFamilyButtons(interaction);
			await handleMarketButtons(interaction);
			await handleWeeklyFeeUI(interaction);

			if (interaction.customId.startsWith("staff_toggle:")) {
				const handled = await handleStaffListToggle(client, interaction);
				if (handled) return;
			}

			return;
		}

		if (interaction.isModalSubmit()) {
			await handleCaptInteraction(interaction);
			await handleTierApplicationInteraction(interaction);
			await handleFamilySubmit(interaction);
			await handleMarketModalSubmit(interaction);
			await handleWeeklyFeeUI(interaction);
		}
	} catch (error) {
		console.error("=== INTERACTION ERROR ===");
		console.error("interaction type:", interaction.type);

		if (interaction.isChatInputCommand()) {
			console.error("commandName:", interaction.commandName);
		}

		if (interaction.isButton() || interaction.isModalSubmit()) {
			console.error("customId:", interaction.customId);
		}

		console.error(error);

		if (!interaction.isRepliable()) return;

		if (!interaction.replied && !interaction.deferred) {
			await interaction.reply({
				content: "❌ Ошибка при обработке интеракции.",
				flags: MessageFlags.Ephemeral,
			}).catch(() => {});
			return;
		}

		await interaction.followUp({
			content: "❌ Ошибка при обработке интеракции.",
			flags: MessageFlags.Ephemeral,
		}).catch(() => {});
	}
}
