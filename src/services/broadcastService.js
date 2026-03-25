const { supabase } = require("../db/supabase");
const { toError } = require("../utils/errors");

// --------------------------------------------------------------------------------

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createBroadcast(
    {
        adminTelegramId,
        messageType,
        textContent,
        photoFileId,
    },
) {
    const { data, error } = await supabase
        .from("broadcasts")
        .insert({
            admin_telegram_id: adminTelegramId,
            message_type: messageType,
            text_content: textContent || null,
            photo_file_id: photoFileId || null,
            status: "pending",
        })
        .select("*")
        .single();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function runBroadcast({ bot, broadcast }) {
    const { data: users, error: userError } = await supabase
        .from("users")
        .select("telegram_id");

    if (userError) {
        throw toError(userError);
    }

    const total = users?.length || 0;
    let sent = 0;
    let failed = 0;

    await supabase
        .from("broadcasts")
        .update({ total_users: total })
        .eq("id", broadcast.id);

    for (const user of users || []) {
        try {
            if (broadcast.message_type === "text") {
                await bot.api.sendMessage(
                    user.telegram_id,
                    broadcast.text_content || "",
                );
            }

            if (broadcast.message_type === "photo") {
                await bot.api.sendPhoto(
                    user.telegram_id,
                    broadcast.photo_file_id,
                );
            }

            if (broadcast.message_type === "photo_text") {
                await bot.api.sendPhoto(
                    user.telegram_id,
                    broadcast.photo_file_id,
                    {
                        caption: broadcast.text_content || "",
                    },
                );
            }

            if (broadcast.message_type === "voice") {
                await bot.api.sendVoice(
                    user.telegram_id,
                    broadcast.photo_file_id,
                );
            }

            if (broadcast.message_type === "video") {
                await bot.api.sendVideo(
                    user.telegram_id,
                    broadcast.photo_file_id,
                );
            }

            if (broadcast.message_type === "gif") {
                await bot.api.sendAnimation(
                    user.telegram_id,
                    broadcast.photo_file_id,
                );
            }

            if (broadcast.message_type === "mp4") {
                await bot.api.sendDocument(
                    user.telegram_id,
                    broadcast.photo_file_id,
                );
            }

            sent += 1;
        } catch (_error) {
            failed += 1;
        }

        await sleep(40);
    }

    await supabase
        .from("broadcasts")
        .update({
            sent_count: sent,
            failed_count: failed,
            status: failed >= total && total > 0 ? "failed" : "sent",
            completed_at: new Date().toISOString(),
        })
        .eq("id", broadcast.id);

    return { total, sent, failed };
}

module.exports = {
    createBroadcast,
    runBroadcast,
};
