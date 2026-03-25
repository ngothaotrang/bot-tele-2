const { supabase } = require("../db/supabase");
const { toError } = require("../utils/errors");

// --------------------------------------------------------------------------------

async function getConfig(key, fallback = {}) {
    const { data, error } = await supabase
        .from("content_configs")
        .select("key, data")
        .eq("key", key)
        .maybeSingle();

    if (error) {
        throw toError(error);
    }

    return data?.data || fallback;
}

async function upsertConfig(key, data) {
    const { error } = await supabase
        .from("content_configs")
        .upsert(
            {
                key,
                data,
                updated_at: new Date().toISOString(),
            },
            { onConflict: "key" },
        );

    if (error) {
        throw toError(error);
    }
}

async function listInlineButtons() {
    const { data, error } = await supabase
        .from("inline_buttons")
        .select("id, text, url, display_order, is_active")
        .eq("is_active", true)
        .order("display_order", { ascending: true });

    if (error) {
        throw toError(error);
    }

    return data || [];
}

async function listInlineButtonsForAdmin() {
    const { data, error } = await supabase
        .from("inline_buttons")
        .select("id, text, url, display_order, is_active")
        .order("display_order", { ascending: true });

    if (error) {
        throw toError(error);
    }

    return data || [];
}

async function addInlineButton(text, url) {
    const { data: maxOrderRows } = await supabase
        .from("inline_buttons")
        .select("display_order")
        .order("display_order", { ascending: false })
        .limit(1);

    const { error } = await supabase
        .from("inline_buttons")
        .insert({
            text,
            url,
            display_order: (maxOrderRows?.[0]?.display_order || 0) + 1,
            is_active: true,
        });

    if (error) {
        throw toError(error);
    }
}

async function removeInlineButton(id) {
    const { error } = await supabase
        .from("inline_buttons")
        .update({
            is_active: false,
            updated_at: new Date().toISOString(),
        })
        .eq("id", id);

    if (error) {
        throw toError(error);
    }
}

async function getScheduleContentByTypeKey(codeTypeKey) {
    const config = await getConfig(
        `schedule_content_${codeTypeKey}`,
        { text: "" },
    );

    return config.text || "";
}

async function upsertScheduleContentByTypeKey(codeTypeKey, text) {
    await upsertConfig(`schedule_content_${codeTypeKey}`, { text });
}

module.exports = {
    getConfig,
    upsertConfig,
    listInlineButtons,
    listInlineButtonsForAdmin,
    addInlineButton,
    removeInlineButton,
    getScheduleContentByTypeKey,
    upsertScheduleContentByTypeKey,
};
