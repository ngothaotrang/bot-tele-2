const cron = require("node-cron");
const { supabase } = require("../db/supabase");
const { hhmmNow } = require("../utils/date");
const { toError } = require("../utils/errors");
const {
    getConfig,
    upsertConfig,
    getScheduleContentByTypeKey,
} = require("./contentService");
const { runDueGroupSchedules } = require("./groupScheduleService");

// --------------------------------------------------------------------------------

const SCHEDULE_SETTINGS_KEY = "schedule_settings";

function normalizeTimes(times = []) {
    const normalized = Array.from(new Set(
        (Array.isArray(times) ? times : [])
            .map((x) => String(x || "").trim())
            .filter((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)),
    ));

    normalized.sort((a, b) => a.localeCompare(b));

    return normalized;
}

async function getScheduleSettings() {
    const data = await getConfig(SCHEDULE_SETTINGS_KEY, {
        enabled: false,
        times: ["09:00"],
    });

    return {
        enabled: Boolean(data.enabled),
        times: normalizeTimes(data.times),
    };
}

async function setScheduleEnabled(enabled) {
    const existing = await getScheduleSettings();

    await upsertConfig(SCHEDULE_SETTINGS_KEY, {
        enabled: Boolean(enabled),
        times: existing.times,
    });
}

async function setScheduleTimes(times) {
    const normalizedTimes = normalizeTimes(times);
    const existing = await getScheduleSettings();

    await upsertConfig(SCHEDULE_SETTINGS_KEY, {
        enabled: existing.enabled,
        times: normalizedTimes,
    });
}

async function runDueSchedules(bot, timezoneName) {
    await runDueGroupSchedules(bot, timezoneName);

    const settings = await getScheduleSettings();
    if (!settings.enabled || settings.times.length === 0) {
        return;
    }

    const nowHhmm = hhmmNow(timezoneName);
    if (!settings.times.includes(nowHhmm)) {
        return;
    }

    const { data: types, error: typeError } = await supabase
        .from("code_types")
        .select("id, key");

    if (typeError) {
        throw toError(typeError);
    }

    for (const type of types || []) {
        const configuredText = await getScheduleContentByTypeKey(type.key);
        if (!configuredText) {
            continue;
        }

        const { data: users, error: userError } = await supabase
            .from("user_interactions")
            .select("telegram_id")
            .eq("code_type_id", type.id);

        if (userError) {
            continue;
        }

        for (const user of users || []) {
            try {
                await bot.api.sendMessage(
                    user.telegram_id,
                    configuredText, 
                    {
                        parse_mode: 'HTML',
                    }
                );
            } catch (_err) {
            }
        }
    }
}

function startScheduler(bot, timezoneName) {
    return cron.schedule("* * * * *", () => {
        runDueSchedules(bot, timezoneName).catch((error) => {
            console.error("[Scheduler] Error", error.message);
        });
    });
}

module.exports = {
    getScheduleSettings,
    setScheduleEnabled,
    setScheduleTimes,
    startScheduler,
};
