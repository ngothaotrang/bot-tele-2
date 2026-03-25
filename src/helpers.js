const { FLOWS, ACTIONS } = require("./constants");
const config = require("./config");
const { adminHomeKeyboard } = require("./utils/keyboards");
const { InlineKeyboard } = require("grammy");

// --------------------------------------------------------------------------------

function resetFlow(ctx) {
    ctx.session.flow = FLOWS.NONE;
    ctx.session.data = {};
}

function isAdmin(ctx) {
    return Number(ctx.from?.id) === Number(config.ADMIN_ID);
}

async function renderInlineView(ctx, text, extra = {}) {
    if (ctx.callbackQuery?.message) {
        try {
            await ctx.editMessageText(text, extra);
            return;
        } catch (error) {
            const message = String(error?.description || error?.message || "").toLowerCase();
            if (message.includes("message is not modified")) {
                return;
            }
        }
    }

    await ctx.reply(text, extra);
}

async function sendAdminHome(ctx) {
    await renderInlineView(
        ctx,
        "<b>Admin Panel</b>\n\n" +
        "Huỷ bất cứ hành động nào bằng lệnh /huy",
        { // TODO: Add uptime counter
            parse_mode: 'HTML',
            reply_markup: adminHomeKeyboard(),
        },
    );
}

function getFullName(from) {
    return [from.first_name, from.last_name].filter(Boolean).join(" ");
}

function doneNavKeyboard(sectionCallback, sectionLabel = "‹ Quay lại") {
    return new InlineKeyboard()
        .text(sectionLabel, sectionCallback)
        .row()
        .text("« Admin Panel", ACTIONS.ADMIN_HOME);
}

module.exports = {
    resetFlow,
    isAdmin,
    renderInlineView,
    sendAdminHome,
    getFullName,
    doneNavKeyboard,
};
