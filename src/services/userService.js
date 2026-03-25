const { supabase } = require("../db/supabase");
const { toError } = require("../utils/errors");
const { getFullName } = require("../helpers");

// --------------------------------------------------------------------------------

async function upsertUser(user) {
    const { error } = await supabase
        .from("users")
        .upsert(
            {
                telegram_id: user.id,
                username: user.username || null,
                name: getFullName(user) || null,
                last_active_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            },
            {
                onConflict: "telegram_id",
            },
        );

    if (error) {
        throw toError(error);
    }
}

async function verifyUserPhone(telegramId, phone) {
    const { error } = await supabase
        .from("users")
        .update({
            phone,
            phone_verified: true,
            updated_at: new Date().toISOString(),
        })
        .eq("telegram_id", telegramId);

    if (error) {
        throw toError(error);
    }
}

async function getUserById(telegramId) {
    const { data, error } = await supabase
        .from("users")
        .select("*")
        .eq("telegram_id", telegramId)
        .maybeSingle();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function getUserStats() {
    const now = new Date();
    const activeSince = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

    const [
        { count: total },
        { count: active24h },
        claimedRowsResponse,
    ] = await Promise.all([
        supabase
            .from("users")
            .select("telegram_id", { count: "exact", head: true }),

        supabase
            .from("users")
            .select("telegram_id", { count: "exact", head: true })
            .gte("last_active_at", activeSince),

        supabase
            .from("code_claims")
            .select("telegram_id"),
    ]);

    const claimedUsersSet = new Set((claimedRowsResponse.data || []).map((x) => x.telegram_id));

    return {
        total: total || 0,
        active24h: active24h || 0,
        claimedUsers: claimedUsersSet.size,
    };
}

async function listRecentActiveUsers(limit = 10) {
    const { data, error } = await supabase
        .from("users")
        .select("telegram_id, username, name, last_active_at, phone_verified")
        .order("last_active_at", { ascending: false })
        .limit(limit);

    if (error) {
        throw toError(error);
    }

    return data || [];
}

async function listAllUsers() {
    const { data, error } = await supabase
        .from("users")
        .select("telegram_id, username, name, phone, phone_verified, last_active_at, created_at")
        .order("created_at", { ascending: false });

    if (error) {
        throw toError(error);
    }

    return data || [];
}

module.exports = {
    upsertUser,
    verifyUserPhone,
    getUserById,
    getUserStats,
    listRecentActiveUsers,
    listAllUsers,
};
