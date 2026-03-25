const CODE_TYPES = [
    { key: "newbie", label: "🎁 Code Tân Thủ" },
    { key: "thankyou", label: "💎 Code Tri Ân" },
    { key: "google", label: "🔎 Code Google" },
    { key: "facebook", label: "📚 Code Facebook" },
    { key: "daily", label: "🎁 Phần Thưởng Hàng Ngày" },
];

const ACTIONS = {
    START_CONTACT_VERIFY: "user:verify:start",
    CONTACT_SUPPORT: "user:support:start",
    ADMIN_HOME: "admin:home",
    ADMIN_USERS: "admin:users",
    ADMIN_CODES: "admin:codes",
    ADMIN_BROADCAST: "admin:broadcast",
    ADMIN_SCHEDULE: "admin:schedule",
    ADMIN_CONTENT: "admin:content",
    ADMIN_SUPPORT: "admin:support",
    ADMIN_RESET: "admin:reset",
    ADMIN_BACK: "admin:back",
};

const FLOWS = {
    NONE: "none",
    USER_SUPPORT_MESSAGE: "user_support_message",
    ADMIN_BROADCAST_CAPTURE: "admin_broadcast_capture",
    ADMIN_BROADCAST_WAIT_CAPTION: "admin_broadcast_wait_caption",
    ADMIN_CODE_UPLOAD_TEXT: "admin_code_upload_text",
    ADMIN_CODE_UPLOAD_FILE: "admin_code_upload_file",
    ADMIN_SUPPORT_REPLY: "admin_support_reply",
    ADMIN_DM_WRITE: "admin_dm_write",
    ADMIN_SCHEDULE_EDIT: "admin_schedule_edit",
    ADMIN_GROUP_SCHEDULE_CREATE: "admin_group_schedule_create",
    ADMIN_CONTENT_EDIT: "admin_content_edit",
    ADMIN_INLINE_EDIT: "admin_inline_edit",
};

const RATE_LIMITS = {
    ACTION_MS: 2000, // Thời gian cho phép giữa 2 thao tác (VD: Bấm nút A xong thì 2s sau bấm nút A tiếp được)
    STRIKE_WINDOW_MS: 60000, // Thời gian hạ nhiệt (Nếu user im lặng trong 60s thì bỏ qua hết vi phạm trước)
    COOLDOWN_MS: 15000, // Thời gian chặn tương tác nếu vi phạm nhẹ
    TEMP_MUTE_MS: 2 * 60 * 1000, // Thời gian chặn tương tác nếu vi phạm nặng
};

module.exports = {
    CODE_TYPES,
    ACTIONS,
    FLOWS,
    RATE_LIMITS,
};
