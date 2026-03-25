const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const timezone = require("dayjs/plugin/timezone");
const customParseFormat = require("dayjs/plugin/customParseFormat");
const { supabase } = require("../db/supabase");
const { toError } = require("../utils/errors");

// --------------------------------------------------------------------------------

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

function isGroupChat(chat) {
    const type = String(chat?.type || "");
    return type === "group" || type === "supergroup";
}

function computeNextDailyRunAt(hhmm, timezoneName, fromDate = new Date()) {
    const [hh, mm] = String(hhmm || "").split(":").map(Number);
    const now = dayjs(fromDate).tz(timezoneName);

    let target = now
        .hour(Number.isInteger(hh) ? hh : 0)
        .minute(Number.isInteger(mm) ? mm : 0)
        .second(0)
        .millisecond(0);

    if (!target.isAfter(now)) {
        target = target.add(1, "day");
    }

    return target.toISOString();
}

function parseOneTimeInput(input, timezoneName) {
    const text = String(input || "").trim();
    const parsed = dayjs.tz(text, "DD/MM/YYYY HH:mm", timezoneName);
    if (!parsed.isValid()) {
        return null;
    }

    return parsed.toISOString();
}

async function upsertBotGroup(chat) {
    if (!isGroupChat(chat)) {
        return null;
    }

    const payload = {
        group_id: Number(chat.id),
        title: chat.title || `Group ${chat.id}`,
        chat_type: chat.type,
        is_active: true,
        updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
        .from("bot_groups")
        .upsert(payload, { onConflict: "group_id" })
        .select("group_id, title, chat_type, is_active")
        .single();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function setBotGroupActive(groupId, isActive) {
    const { error } = await supabase
        .from("bot_groups")
        .update({
            is_active: Boolean(isActive),
            updated_at: new Date().toISOString(),
        })
        .eq("group_id", Number(groupId));

    if (error) {
        throw toError(error);
    }
}

async function listActiveBotGroups() {
    const { data, error } = await supabase
        .from("bot_groups")
        .select("group_id, title, chat_type, is_active, updated_at")
        .eq("is_active", true)
        .order("updated_at", { ascending: false })
        .limit(50);

    if (error) {
        throw toError(error);
    }

    return data || [];
}

async function getBotGroupById(groupId) {
    const { data, error } = await supabase
        .from("bot_groups")
        .select("group_id, title, chat_type, is_active, updated_at")
        .eq("group_id", Number(groupId))
        .maybeSingle();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function listGroupSchedules(groupId) {
    const { data, error } = await supabase
        .from("group_schedules")
        .select("id, group_id, schedule_kind, run_time, run_at, message_type, text_content, media_file_id, is_enabled, next_run_at, created_at")
        .eq("group_id", Number(groupId))
        .order("id", { ascending: false })
        .limit(50);

    if (error) {
        throw toError(error);
    }

    return data || [];
}

async function createGroupSchedule({
    groupId,
    scheduleKind,
    runTime,
    runAt,
    messageType,
    textContent,
    mediaFileId,
    timezoneName,
}) {
    let nextRunAt = null;

    if (scheduleKind === "daily") {
        nextRunAt = computeNextDailyRunAt(runTime, timezoneName);
    } else if (scheduleKind === "one_time") {
        nextRunAt = runAt;
    }

    const { data, error } = await supabase
        .from("group_schedules")
        .insert({
            group_id: Number(groupId),
            schedule_kind: scheduleKind,
            run_time: runTime || null,
            run_at: runAt || null,
            message_type: messageType,
            text_content: textContent || null,
            media_file_id: mediaFileId || null,
            is_enabled: true,
            next_run_at: nextRunAt,
        })
        .select("id, group_id, schedule_kind, run_time, run_at, message_type, text_content, media_file_id, is_enabled, next_run_at")
        .single();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function toggleGroupSchedule(scheduleId, enabled, timezoneName) {
    const { data: current, error: currentError } = await supabase
        .from("group_schedules")
        .select("id, schedule_kind, run_time, run_at")
        .eq("id", Number(scheduleId))
        .maybeSingle();

    if (currentError) {
        throw toError(currentError);
    }

    if (!current) {
        return null;
    }

    let nextRunAt = null;
    if (enabled) {
        if (current.schedule_kind === "daily") {
            nextRunAt = computeNextDailyRunAt(current.run_time, timezoneName);
        } else {
            nextRunAt = current.run_at;
        }
    }

    const { data, error } = await supabase
        .from("group_schedules")
        .update({
            is_enabled: Boolean(enabled),
            next_run_at: nextRunAt,
            updated_at: new Date().toISOString(),
        })
        .eq("id", Number(scheduleId))
        .select("id, is_enabled, next_run_at")
        .single();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function deleteGroupSchedule(scheduleId) {
    const { error } = await supabase
        .from("group_schedules")
        .delete()
        .eq("id", Number(scheduleId));

    if (error) {
        throw toError(error);
    }
}

async function runDueGroupSchedules(bot, timezoneName) {
    const nowIso = new Date().toISOString();

    const { data: dueRows, error } = await supabase
        .from("group_schedules")
        .select("id, group_id, schedule_kind, run_time, run_at, message_type, text_content, media_file_id, is_enabled, next_run_at")
        .eq("is_enabled", true)
        .not("next_run_at", "is", null)
        .lte("next_run_at", nowIso)
        .order("next_run_at", { ascending: true })
        .limit(100);

    if (error) {
        throw toError(error);
    }

    for (const row of dueRows || []) {
        try {
            if (row.message_type === "text") {
                await bot.api.sendMessage(row.group_id, row.text_content || "");
            }

            if (row.message_type === "photo") {
                await bot.api.sendPhoto(row.group_id, row.media_file_id, {
                    caption: row.text_content || "",
                });
            }

            if (row.message_type === "video") {
                await bot.api.sendVideo(row.group_id, row.media_file_id, {
                    caption: row.text_content || "",
                });
            }
        } catch (sendError) {
            console.error("[GroupScheduler] Send error", row.id, sendError?.message || sendError);
        }

        if (row.schedule_kind === "daily") {
            const next = computeNextDailyRunAt(row.run_time, timezoneName, new Date());
            await supabase
                .from("group_schedules")
                .update({
                    next_run_at: next,
                    updated_at: new Date().toISOString(),
                })
                .eq("id", row.id);
        } else {
            await supabase
                .from("group_schedules")
                .update({
                    is_enabled: false,
                    next_run_at: null,
                    updated_at: new Date().toISOString(),
                })
                .eq("id", row.id);
        }
    }
}

module.exports = {
    isGroupChat,
    parseOneTimeInput,
    upsertBotGroup,
    setBotGroupActive,
    listActiveBotGroups,
    getBotGroupById,
    listGroupSchedules,
    createGroupSchedule,
    toggleGroupSchedule,
    deleteGroupSchedule,
    runDueGroupSchedules,
};
