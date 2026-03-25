const express = require("express");
const { webhookCallback } = require("grammy");
const config = require("./config");
const { bot, startBot } = require("./bot");
const { startScheduler } = require("./services/scheduleService");

// --------------------------------------------------------------------------------

async function bootstrap() {
    const app = express();
    app.use(express.json());

    app.get("/health", (_, res) => {
        res.status(200).json({ ok: true, ts: Date.now() });
    });

    app.use("/webhook", webhookCallback(bot, "express"));

    app.listen(config.PORT, () => {
        console.log(`[Server] HTTP server running on PORT ${config.PORT}`);
    });

    await bot.api.setWebhook(`${config.WEBHOOK_URL}/webhook`);

    await startBot();
    startScheduler(bot, config.TIMEZONE);
}

bootstrap().catch((error) => {
    console.error("[Server] Bootstrap error", error);
    process.exit(1);
});
