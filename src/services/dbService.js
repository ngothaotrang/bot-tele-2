const { supabase } = require("../db/supabase");
const { CODE_TYPES } = require("../constants");
const { toError } = require("../utils/errors");

// --------------------------------------------------------------------------------

async function bootstrapCodeTypes() {
    const { error } = await supabase
        .from("code_types")
        .upsert(
            CODE_TYPES.map(
                (type) => ({ key: type.key, label: type.label })
            ),
            {
                onConflict: "key",
                ignoreDuplicates: true,
            },
        );

    if (error) {
        throw toError(error);
    }
}

async function logAdminAction(adminId, actionType, payload = {}) {
    await supabase
        .from("admin_actions")
        .insert({
            admin_telegram_id: adminId,
            action_type: actionType,
            payload,
        });
}

module.exports = {
    bootstrapCodeTypes,
    logAdminAction,
};
