const { upsertBotGroup, setBotGroupActive, isGroupChat } = require("../services/groupScheduleService");

// --------------------------------------------------------------------------------

async function onMyChatMember(ctx) {
    try {
        const chat = ctx.chat;
        if (!isGroupChat(chat)) {
            return;
        }

        const nextStatus = ctx.update?.my_chat_member?.new_chat_member?.status;
        if (nextStatus === "member" || nextStatus === "administrator") {
            await upsertBotGroup(chat);
            return;
        }

        if (nextStatus === "left" || nextStatus === "kicked") {
            await setBotGroupActive(chat.id, false);
        }
    } catch (error) {
        console.error("[Bot] my_chat_member error", error?.message || error);
    }
}

module.exports = {
    onMyChatMember,
};
