const { upsertUser } = require("./services/userService");
const { getConfig, listInlineButtons } = require("./services/contentService");
const { buildDynamicInlineButtons, mainReplyKeyboard } = require("./utils/keyboards");
const { listCodeTypes } = require("./services/codeService");
const { isAdmin, resetFlow, sendAdminHome } = require("./helpers");

// --------------------------------------------------------------------------------

async function startCommand(ctx) {
    await upsertUser(ctx.from);

    await sendWelcome(ctx);
}

async function sendWelcome(ctx) {
    const welcome = await getConfig("welcome");
    const inlineButtons = await listInlineButtons();
    const dynamicInline = buildDynamicInlineButtons(inlineButtons);

    if (welcome.photo_file_id) {
        await ctx.replyWithPhoto(
            welcome.photo_file_id,
            {
                caption: welcome.text,
                parse_mode: 'HTML',
                reply_markup: dynamicInline,
            },
        );
    } else {
        await ctx.reply(
            welcome.text,
            {
                parse_mode: 'HTML',
                reply_markup: dynamicInline,
            },
        );
    }

    const codeTypes = await listCodeTypes();
    await ctx.reply("Chọn chức năng bên dưới để tiếp tục:", {
        reply_markup: mainReplyKeyboard(codeTypes),
    });
}

async function adminCommand(ctx) {
    await upsertUser(ctx.from);

    if (!isAdmin(ctx)) {
        return;
    }

    resetFlow(ctx);
    await sendAdminHome(ctx);
}

module.exports = {
    startCommand,
    adminCommand,
};
