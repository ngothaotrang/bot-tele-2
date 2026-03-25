require("dotenv").config();

// --------------------------------------------------------------------------------

function requireEnv(name) {
    const value = process.env[name];

    if (!value) {
        throw new Error(`Missing required env: ${name}`);
    }

    return value;
}

module.exports = {
    BOT_TOKEN: requireEnv("BOT_TOKEN"),
    ADMIN_ID: Number(requireEnv("ADMIN_ID")),
    SUPABASE_URL: requireEnv("SUPABASE_URL"),
    SUPABASE_SERVICE_ROLE_KEY: requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    WEBHOOK_URL: requireEnv("WEBHOOK_URL"),
    PORT: Number(process.env.PORT || 3000),
    TIMEZONE: process.env.TIMEZONE || "Asia/Ho_Chi_Minh",
};
