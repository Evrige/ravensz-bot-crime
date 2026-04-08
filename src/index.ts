import { Client, GatewayIntentBits, Partials, REST, Routes } from "discord.js";
import * as dotenv from "dotenv";
import "dotenv/config";
import { familyCommand } from "./commands/application";
import {
	balanceCheckCommand,
	balanceCommand,
	giveCommand,
	takeCommand,
} from "./commands/balanceKeeper";
import { marketAddCommand, marketCommand } from "./commands/market";
import {
	banCommand,
	muteCommand,
	unbanCommand,
	unmuteCommand,
	unwarnCommand,
	warnCommand,
} from "./commands/moderation-command";
import { profileCommand } from "./commands/profile";
import { recruitCommand } from "./commands/recruit";
import { recruitStatsCommand } from "./commands/recruit-stats";
import { staffListCommand } from "./commands/staff-list";
import { streamerAddCommand } from "./commands/streamer-add";
import { streamerRemoveCommand } from "./commands/streamer-remove";
import { voiceTopCommand } from "./commands/voiceTop";
import { weeklyFeeAddCommand } from "./commands/weekly-fee-add";
import { weeklyFeePanelCommand } from "./commands/weekly-fee-panel";
import { weeklyFeeRemoveCommand } from "./commands/weekly-fee-remove";
import { config } from "./config/env";
import { handleInteractions } from "./handlers/interactionHandler";
import { initMessageTracker } from "./services/messageTracker";
import { ensureCaptPanel } from "./handlers/captHandler";
import { ensureTierPanel } from "./handlers/tierApplicationHandler";
import { startMarketUpdater } from "./services/startMarketUpdater";
import { startRecruitStatsUpdater } from "./services/recruitStatsUpdater";
import { initServerLogger } from "./services/serverLogger";
import { startStaffListUpdater } from "./services/startStaffListUpdater";
import { startTwitchChecker } from "./services/twitchChecker";
import { startWeeklyFeeUpdater } from "./services/startWeeklyFeeUpdater";
import { initVoiceTracker } from "./services/voiceChecker";
import { initTempVoice } from "./tempvoice/tempVoice";
import { syncMembers } from "./utils/syncMembers";
import { startWebServer } from "./web/server";

dotenv.config();

export const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		GatewayIntentBits.GuildMembers,
		GatewayIntentBits.GuildVoiceStates,
		GatewayIntentBits.GuildMessages,
	],
	partials: [Partials.Channel],
});

const familyCommands = [
	familyCommand.data.toJSON(),
	recruitStatsCommand.data.toJSON(),
	staffListCommand.data.toJSON(),
	warnCommand.data.toJSON(),
	unwarnCommand.data.toJSON(),
	banCommand.data.toJSON(),
	unbanCommand.data.toJSON(),
	muteCommand.data.toJSON(),
	unmuteCommand.data.toJSON(),
	balanceCommand.data.toJSON(),
	voiceTopCommand.data.toJSON(),
	streamerAddCommand.data.toJSON(),
	streamerRemoveCommand.data.toJSON(),
	balanceCheckCommand.data.toJSON(),
	giveCommand.data.toJSON(),
	takeCommand.data.toJSON(),
	marketCommand.data.toJSON(),
	marketAddCommand.data.toJSON(),
	profileCommand.data.toJSON(),
	weeklyFeeAddCommand.data.toJSON(),
	weeklyFeePanelCommand.data.toJSON(),
	weeklyFeeRemoveCommand.data.toJSON(),
	recruitCommand.data.toJSON(),
];

async function getAccessibleFamilyGuild() {
	try {
		return await client.guilds.fetch(config.FAMILY_SERVER_GUID);
	} catch (error: any) {
		const code = error?.code;

		if (code === 10004) {
			console.error(
				`❌ FAMILY_SERVER_GUID=${config.FAMILY_SERVER_GUID}: сервер не найден для этого бота. Проверь ID сервера и что бот приглашён именно туда.`,
			);
			return null;
		}

		if (code === 50001) {
			console.error(
				`❌ Нет доступа к серверу ${config.FAMILY_SERVER_GUID}. Проверь, что TOKEN относится к нужному боту и у него есть доступ к серверу.`,
			);
			return null;
		}

		console.error(`❌ Не удалось получить доступ к серверу ${config.FAMILY_SERVER_GUID}:`, error);
		return null;
	}
}

client.once("ready", async () => {
	await initServerLogger(client);
	console.log(`Бот запущен как ${client.user?.tag}`);

	startWebServer();

	const rest = new REST({ version: "10" }).setToken(config.TOKEN);
	const familyGuild = await getAccessibleFamilyGuild();

	if (familyGuild) {
		try {
			await rest.put(
				Routes.applicationGuildCommands(client.user!.id, familyGuild.id),
				{ body: familyCommands },
			);
			console.log(`✅ Команды зарегистрированы на сервере ${familyGuild.id}`);
		} catch (error) {
			console.error(`❌ Ошибка регистрации команд на сервере ${familyGuild.id}:`, error);
		}

		try {
			await syncMembers(client, familyGuild.id);
			console.log("✅ syncMembers завершён");
		} catch (error) {
			console.error("❌ syncMembers error:", error);
		}
	}

	startMarketUpdater(client);
	startTwitchChecker(client);
	startWeeklyFeeUpdater(client);
	startStaffListUpdater(client);
	await ensureCaptPanel(client);
	await ensureTierPanel(client);
	initVoiceTracker(client);
	initMessageTracker(client);
	initTempVoice(client);
	await startRecruitStatsUpdater();
});

client.on("interactionCreate", async (interaction) => {
	await handleInteractions(interaction);
});

client.login(config.TOKEN);
