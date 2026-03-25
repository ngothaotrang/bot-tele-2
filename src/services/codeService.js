const { supabase } = require("../db/supabase");
const { parseExpireDateVN } = require("../utils/date");
const { toError } = require("../utils/errors");
const { doneNavKeyboard } = require("../helpers");

// --------------------------------------------------------------------------------

async function listCodeTypes() {
    const { data, error } = await supabase
        .from("code_types")
        .select("id, key, label")
        .order("id", { ascending: true });

    if (error) {
        throw toError(error);
    }

    return data || [];
}

async function getCodeTypeByLabel(label) {
    const normalized = String(label || "").trim();
    if (!normalized) {
        return null;
    }

    const allTypes = await listCodeTypes();

    return allTypes.find(
        (item) => String(item.label || "").toLowerCase() === normalized.toLowerCase(),
    ) || null;
}

async function getCodeLabelByType(type) {
    const normalized = String(type || "").trim();
    if (!normalized) {
        return null;
    }

    const allTypes = await listCodeTypes();

    const foundType = allTypes.find(
        (item) => String(item.key || "").toLowerCase() === normalized.toLowerCase(),
    );

    return foundType ? foundType.label : null;
}

async function getCodeTypeRowByKey(key) {
    const { data, error } = await supabase
        .from("code_types")
        .select("id, key, label")
        .eq("key", key)
        .single();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function updateCodeTypeLabelByKey(key, newLabel) {
    const { data, error } = await supabase
        .from("code_types")
        .update({ label: newLabel })
        .eq("key", key)
        .select("id, key, label")
        .single();

    if (error) {
        throw toError(error);
    }

    return data;
}

async function recordUserInteraction(telegramId, codeTypeKey) {
    const typeRow = await getCodeTypeRowByKey(codeTypeKey);
    const { error } = await supabase
        .from("user_interactions")
        .upsert(
            {
                telegram_id: telegramId,
                code_type_id: typeRow.id,
                clicked_at: new Date().toISOString(),
            },
            {
                onConflict: "telegram_id,code_type_id",
            },
        );

    if (error) {
        throw toError(error);
    }
}

async function canClaimCode(telegramId, codeTypeKey) {
    const type = await getCodeTypeRowByKey(codeTypeKey);

    const { data: claims, error } = await supabase
        .from("code_claims")
        .select("claimed_at")
        .eq("telegram_id", telegramId)
        .eq("code_type_id", type.id)
        .order("claimed_at", { ascending: false })
        .limit(1);

    if (error) {
        throw toError(error);
    }

    if (!claims || claims.length === 0) {
        return {
            ok: true,
        };
    }

    if (codeTypeKey === "daily") {
        const lastClaimAt = new Date(claims[0].claimed_at).getTime();
        const now = Date.now();
        if (now - lastClaimAt >= 24 * 60 * 60 * 1000) {
            return {
                ok: true,
            };
        }

        return {
            ok: false,
            reason: "Bạn đã nhận phần thưởng ngày hôm nay. Hãy thử lại vào ngày mai.",
        };
    }

    return {
        ok: false,
        reason: "Bạn đã nhận code này rồi.",
    };
}

async function claimCode(telegramId, codeTypeKey) {
    const type = await getCodeTypeRowByKey(codeTypeKey);
    const nowIso = new Date().toISOString();

    const check = await canClaimCode(telegramId, codeTypeKey);
    if (!check.ok) {
        return check;
    }

    for (let i = 0; i < 3; i += 1) {
        const { data: availableCodes, error: selectError } = await supabase
            .from("codes")
            .select("id, code, expires_at")
            .eq("code_type_id", type.id)
            .is("claimed_by_telegram_id", null)
            .gt("expires_at", nowIso)
            .order("id", { ascending: true })
            .limit(1);

        if (selectError) {
            throw toError(selectError);
        }

        const picked = availableCodes?.[0];
        if (!picked) {
            return {
                ok: false,
                reason: "Hiện tại đã hết code khả dụng",
            };
        }

        const { data: updatedRows, error: updateError } = await supabase
            .from("codes")
            .update({
                claimed_by_telegram_id: telegramId,
                claimed_at: nowIso,
            })
            .eq("id", picked.id)
            .is("claimed_by_telegram_id", null)
            .select("id, code, expires_at");

        if (updateError) {
            throw toError(updateError);
        }

        if (updatedRows && updatedRows.length > 0) {
            const claimed = updatedRows[0];
            const { error: insertError } = await supabase
                .from("code_claims")
                .insert({
                    telegram_id: telegramId,
                    code_id: claimed.id,
                    code_type_id: type.id,
                    claimed_at: nowIso,
                });

            if (insertError) {
                throw toError(insertError);
            }

            return {
                ok: true,
                code: claimed.code,
                expiresAt: claimed.expires_at,
                typeLabel: type.label,
            };
        }
    }

    return {
        ok: false,
        reason: "Có người đã nhận code này. Hãy thử lại.",
    };
}

function parseCodeLine(line, timezoneName) {
    const cleaned = String(line || "").trim();
    if (!cleaned) {
        return null;
    }

    const formatForHtml = (value, maxLength = 200) => {
        const normalized = String(value || "")
            .replace(/[\u0000-\u001F\u007F]/g, " ")
            .replace(/\s+/g, " ")
            .trim();

        const shortened = normalized.length > maxLength
            ? `${normalized.slice(0, maxLength)}...`
            : normalized;

        return shortened
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\"/g, "&quot;")
            .replace(/'/g, "&#39;");
    };

    const [codeRaw, dateRaw] = cleaned
        .split("|")
        .map((x) => String(x || "").trim());

    if (!codeRaw || !dateRaw) {
        return {
            ok: false,
            reason: `Code không hợp lệ: <b>${formatForHtml(cleaned)}</b>`,
        };
    }

    const expiresAt = parseExpireDateVN(dateRaw, timezoneName);
    if (!expiresAt) {
        return {
            ok: false,
            reason: `Ngày hết hạn không hợp lệ: <b>${formatForHtml(dateRaw)}</b> (Code ${formatForHtml(codeRaw)})`,
        };
    }

    return {
        ok: true,
        code: codeRaw,
        expiresAt,
    };
}

async function addCodes(ctx, codeTypeKey, lines, timezoneName) {
    const type = await getCodeTypeRowByKey(codeTypeKey);
    const parsed = [];

    for (const line of lines) {
        const item = parseCodeLine(line, timezoneName);
        if (item && item.ok) {
            parsed.push({
                code_type_id: type.id,
                code: item.code,
                expires_at: item.expiresAt,
            });
        } else {
            await ctx.reply(
                item.reason,
                {
                    parse_mode: 'HTML',
                },
            );
        }
    }

    if (parsed.length === 0) {
        return {
            inserted: 0,
        };
    }

    const { error } = await supabase
        .from("codes")
        .upsert(
            parsed,
            {
                onConflict: "code_type_id,code",
                ignoreDuplicates: true,
            },
        );

    if (error) {
        throw toError(error);
    }

    return {
        inserted: parsed.length,
    };
}

async function getCodeStats() {
    const { data: rows, error } = await supabase
        .from("codes")
        .select("id, code_type_id, claimed_by_telegram_id, expires_at, code_types!inner(key,label)");

    if (error) {
        throw toError(error);
    }

    const now = Date.now();
    const byType = {};

    rows.forEach((row) => {
        const key = row.code_types.key;
        if (!byType[key]) {
            byType[key] = {
                label: row.code_types.label,
                total: 0,
                used: 0,
                valid: 0,
            };
        }

        byType[key].total += 1;

        if (row.claimed_by_telegram_id) {
            byType[key].used += 1;
        }

        if (
            !row.claimed_by_telegram_id
            && new Date(row.expires_at).getTime() > now
        ) {
            byType[key].valid += 1;
        }
    });

    return byType;
}

async function getCodeTotalStats() {
    const [
        { count: totalCount, error: totalError },
        { count: claimedCount, error: claimedError },
    ] = await Promise.all([
        supabase
            .from("codes")
            .select("id", { count: "exact", head: true }),
        supabase
            .from("codes")
            .select("id", { count: "exact", head: true })
            .not("claimed_by_telegram_id", "is", null),
    ]);

    if (totalError) {
        throw toError(totalError);
    }

    if (claimedError) {
        throw toError(claimedError);
    }

    return {
        total: totalCount || 0,
        claimed: claimedCount || 0,
    };
}

async function getUsedCodes(limit = 200) {
    const { data, error } = await supabase
        .from("codes")
        .select("code, claimed_at, claimed_by_telegram_id, code_types!inner(label)")
        .not("claimed_by_telegram_id", "is", null)
        .order("claimed_at", { ascending: false })
        .limit(limit);

    if (error) {
        throw toError(error);
    }

    return data || [];
}

async function listAllCodes() {
    const { data, error } = await supabase
        .from("codes")
        .select("code, expires_at, claimed_at, claimed_by_telegram_id, code_types!inner(key,label)")
        .order("id", { ascending: false });

    if (error) {
        throw toError(error);
    }

    return data || [];
}

module.exports = {
    listCodeTypes,
    getCodeTypeByLabel,
    getCodeLabelByType,
    getCodeTypeRowByKey,
    updateCodeTypeLabelByKey,
    recordUserInteraction,
    claimCode,
    addCodes,
    getCodeStats,
    getCodeTotalStats,
    getUsedCodes,
    listAllCodes,
};
