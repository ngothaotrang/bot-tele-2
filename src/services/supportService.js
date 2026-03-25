const { supabase } = require("../db/supabase");
const { toError } = require("../utils/errors");

// --------------------------------------------------------------------------------

async function getOrCreateThread(telegramId) {
    const { data: existing, error: selectError } = await supabase
        .from("support_threads")
        .select("id, telegram_id, status, updated_at")
        .eq("telegram_id", telegramId)
        .maybeSingle();

    if (selectError) {
        throw toError(selectError);
    }

    if (existing) {
        return existing;
    }

    const { data, error } = await supabase
        .from("support_threads")
        .insert({
            telegram_id: telegramId,
            status: "open",
        })
        .select("id, telegram_id, status, updated_at")
        .single();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function addSupportMessage(
    {
        threadId,
        senderType,
        senderTelegramId,
        messageType,
        textContent,
        photoFileId,
    },
) {
    const { error } = await supabase
        .from("support_messages")
        .insert({
            thread_id: threadId,
            sender_type: senderType,
            sender_telegram_id: senderTelegramId,
            message_type: messageType,
            text_content: textContent || null,
            photo_file_id: photoFileId || null,
        });

    if (error) {
        throw toError(error);
    }

    await supabase
        .from("support_threads")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", threadId);
}

async function listRecentThreads(limit = 20) {
    const { data, error } = await supabase
        .from("support_threads")
        .select("id, telegram_id, status, updated_at, users(name)")
        .order("updated_at", { ascending: false })
        .limit(limit);

    if (error) {
        throw toError(error);
    }

    return data || [];
}

async function listThreadMessages(threadId, limit = 30) {
    const { data, error } = await supabase
        .from("support_messages")
        .select("id, sender_type, sender_telegram_id, message_type, text_content, photo_file_id, created_at")
        .eq("thread_id", threadId)
        .order("created_at", { ascending: false })
        .limit(limit);

    if (error) {
        throw toError(error);
    }

    return (data || []).reverse();
}

module.exports = {
    getOrCreateThread,
    addSupportMessage,
    listRecentThreads,
    listThreadMessages,
};
