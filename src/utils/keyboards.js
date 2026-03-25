const { InlineKeyboard, Keyboard } = require("grammy");
const { CODE_TYPES, ACTIONS } = require("../constants");

// --------------------------------------------------------------------------------

function mainReplyKeyboard(codeTypes = CODE_TYPES) {
    const keyboard = new Keyboard().resized();

    codeTypes.forEach((item, index) => {
        keyboard.text(item.label);

        if ((index + 1) % 2 === 0) {
            keyboard.row();
        }
    });

    keyboard
        .row()
        .text("💬 Liên Hệ Hỗ Trợ");

    return keyboard;
}

function buildDynamicInlineButtons(buttons) {
    const keyboard = new InlineKeyboard();
    if (!buttons || buttons.length === 0) {
        return keyboard;
    }

    buttons
        .sort((a, b) => a.display_order - b.display_order)
        .forEach((btn) => {
            keyboard.url(btn.text, btn.url).row();
        });

    return keyboard;
}

function adminHomeKeyboard() {
    return new InlineKeyboard()
        .text("👤 Quản lý Users", ACTIONS.ADMIN_USERS)
        .row()
        .text("🏷️ Quản lý Codes", ACTIONS.ADMIN_CODES)
        .row()
        .text("📢 Nhắn tin hàng loạt", ACTIONS.ADMIN_BROADCAST)
        .row()
        .text("⏰ Hẹn giờ nhắn tin", ACTIONS.ADMIN_SCHEDULE)
        .row()
        .text("📣 Lịch gửi Group", "admin:gs:list")
        .row()
        .text("✏️ Sửa nội dung", ACTIONS.ADMIN_CONTENT)
        .row()
        .text("💬 Yêu cầu hỗ trợ", ACTIONS.ADMIN_SUPPORT)
        .row()
        .text("🔄 Reset CSDL", ACTIONS.ADMIN_RESET);
}

function adminBackKeyboard() {
    return new InlineKeyboard().text(
        "« Admin Panel",
        ACTIONS.ADMIN_HOME
    );
}

function codeTypeInline(prefix, codeTypes = CODE_TYPES, backAction = ACTIONS.ADMIN_CODES) {
    const keyboard = new InlineKeyboard();

    codeTypes.forEach((item, index) => {
        keyboard.text(item.label, `${prefix}:${item.key}`);

        if (index % 2 === 1) {
            keyboard.row();
        }
    });

    keyboard
        .row()
        .text("‹ Quay lại", backAction)
        .row()
        .text("« Admin Panel", ACTIONS.ADMIN_HOME);

    return keyboard;
}

module.exports = {
    mainReplyKeyboard,
    buildDynamicInlineButtons,
    adminHomeKeyboard,
    adminBackKeyboard,
    codeTypeInline,
};
