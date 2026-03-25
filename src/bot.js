const { Bot, session } = require("grammy");
const config = require("./config");
const { FLOWS } = require("./constants");
const { bootstrapCodeTypes } = require("./services/dbService");
const { startCommand, adminCommand } = require("./commands");
const { onMessage } = require("./handlers/onMessage");
const { onCallbackQuery } = require("./handlers/onCallbackQuery");
const { onMyChatMember } = require("./handlers/onMyChatMember");

// --------------------------------------------------------------------------------

const bot = new Bot(config.BOT_TOKEN);

bot.catch(async (err) => {
    const raw = err?.error;

    const normalized = raw instanceof Error
        ? raw
        : new Error(raw?.message || JSON.stringify(raw || {}));

    console.error("[bot.catch]", normalized.message, raw && !(raw instanceof Error) ? raw : "");

    try {
        await err.ctx.reply("Xảy ra lỗi trong quá trình xử lý. Vui lòng thử lại.");
    } catch (_) {
    }
});

bot.use(session({
    initial: () => ({
        flow: FLOWS.NONE,
        data: {}
    })
}));

bot.command("start", startCommand);
bot.command("admin", adminCommand);

bot.on("message", onMessage);
bot.on("callback_query:data", onCallbackQuery);
bot.on("my_chat_member", onMyChatMember);

async function startBot() {
    await bootstrapCodeTypes();
    await bot.init();

    console.log("[Server] Bot started");
}

module.exports = {
    bot,
    startBot
};
