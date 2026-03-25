const { upsertUser, getUserStats, listRecentActiveUsers } = require("../services/userService");
const { renderInlineView, isAdmin, resetFlow, sendAdminHome, doneNavKeyboard } = require("../helpers");
const { ACTIONS, FLOWS } = require("../constants");
const { adminBackKeyboard, codeTypeInline } = require("../utils/keyboards");
const { InlineKeyboard, InputFile } = require("grammy");
const { formatVN } = require("../utils/date");
const {
    listCodeTypes,
    getCodeStats,
    getUsedCodes,
    getCodeTypeRowByKey,
    getCodeLabelByType, getCodeTotalStats,
} = require("../services/codeService");
const { createBroadcast, runBroadcast } = require("../services/broadcastService");
const {
    listActiveBotGroups,
    getBotGroupById,
    listGroupSchedules,
    toggleGroupSchedule,
    deleteGroupSchedule,
} = require("../services/groupScheduleService");
const {
    getScheduleSettings,
    setScheduleEnabled,
} = require("../services/scheduleService");
const {
    getScheduleContentByTypeKey,
    listInlineButtonsForAdmin,
    removeInlineButton,
} = require("../services/contentService");
const { logAdminAction, bootstrapCodeTypes } = require("../services/dbService");
const { listRecentThreads, listThreadMessages } = require("../services/supportService");
const { exportUsersWorkbook, exportCodesWorkbook } = require("../services/exportService");
const { supabase } = require("../db/supabase");
const config = require("../config");

// --------------------------------------------------------------------------------

function setFlow(ctx, flow, data = {}) {
    ctx.session.flow = flow;
    ctx.session.data = data;
}

async function handleCommonAdminCallbacks(ctx, data, show) {
    if (data === ACTIONS.ADMIN_HOME || data === ACTIONS.ADMIN_BACK) {
        resetFlow(ctx);
        await sendAdminHome(ctx);

        return true;
    }

    if (data === "admin:cancel") {
        resetFlow(ctx);

        await show(
            "Đã huỷ thao tác hiện tại.",
            { reply_markup: adminBackKeyboard() },
        );

        return true;
    }

    return false;
}

async function handleUserAdminCallbacks(ctx, data, show) {
    if (data === ACTIONS.ADMIN_USERS) {
        const stats = await getUserStats();
        await show(
            "👤 <b>Quản lý Users</b>\n\n" +
            `– Tổng: ${stats.total}\n– Hoạt động 24h qua: ${stats.active24h}\n– Đã nhận code: ${stats.claimedUsers}`,
            {
                parse_mode: "HTML",
                reply_markup: new InlineKeyboard()
                    .text("Top 20 Users", "admin:users:recent:20")
                    .row()
                    .text("Nhắn tin", "admin:users:dm")
                    .row()
                    .text("Xuất ra file Excel", "admin:users:export")
                    .row()
                    .text("‹ Quay lại", ACTIONS.ADMIN_HOME),
            },
        );

        return true;
    }

    if (data.startsWith("admin:users:recent:")) {
        const limit = Number(data.split(":").pop());
        const users = await listRecentActiveUsers(limit);

        if (users.length === 0) {
            await show(
                "Không có user nào để hiển thị.",
                {
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_USERS,
                        "‹ Quay lại",
                    ),
                },
            );
        } else {
            const lines = users.map(
                (u, index) => `${index + 1}. ${u.telegram_id} | ` +
                    `${u.username || u.name || "N/A"} | ` +
                    `${formatVN(u.last_active_at, config.TIMEZONE)}`,
            );

            await show(
                `<b>Top ${limit} users hoạt động gần đây</b>\n\n${lines.join("\n")}`,
                {
                    parse_mode: 'HTML',
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_USERS,
                        "‹ Quay lại",
                    ),
                },
            );
        }

        return true;
    }

    if (data === "admin:users:dm") { // TODO: Refactor to pagination (LATER)
        const users = await listRecentActiveUsers(10);

        const keyboard = new InlineKeyboard();

        users.forEach((u) => {
            if (u.telegram_id === config.ADMIN_ID) {
                return;
            }

            keyboard.text(u.name, `admin:dm:user:${u.telegram_id}:${u.name}`).row();
        });

        keyboard
            .text("‹ Quay lại", ACTIONS.ADMIN_USERS)
            .row()
            .text("« Admin Panel", ACTIONS.ADMIN_HOME);

        await show(
            "Chọn user để nhắn tin:",
            { reply_markup: keyboard },
        );

        return true;
    }

    if (data.startsWith("admin:dm:user:")) {
        const userData = data.split(":");

        setFlow(ctx, FLOWS.ADMIN_DM_WRITE, { dmTargetId: Number(userData[3]) });
        await show(
            `Nhập nội dung muốn gửi cho <b>${userData[4]}</b>:`,
            {
                parse_mode: 'HTML',
                reply_markup: new InlineKeyboard()
                    .text('‹ Quay lại', 'admin:users:dm')
                    .row()
                    .text('« Quản lý Users', ACTIONS.ADMIN_USERS),
            },
        );

        return true;
    }

    if (data === "admin:users:export") {
        await show('Đang xuất dữ liệu...');

        const userFile = await exportUsersWorkbook();

        const now = new Date();
        await ctx.replyWithDocument(new InputFile(
            userFile,
            `users_` +
            `${String(now.getDate()).padStart(2, "0")}_` +
            `${String(now.getMonth() + 1).padStart(2, "0")}_` +
            `${now.getFullYear()}.xlsx`,
        ));

        await show(
            "Xuất ra file Excel thành công.",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_USERS,
                    "‹ Quay lại",
                ),
            },
        );

        return true;
    }

    return false;
}

async function handleCodeAdminCallbacks(ctx, data, show) {
    if (data === ACTIONS.ADMIN_CODES) {
        const stats = await getCodeTotalStats();
        await show(
            "🏷️ <b>Quản lý Codes</b>\n\n" +
            `– Tổng: ${stats.total}\n– Đã nhận: ${stats.claimed}`,
            {
                parse_mode: 'HTML',
                reply_markup: new InlineKeyboard()
                    .text("Thêm code mới", "admin:codes:upload_text")
                    .row()
                    .text("Upload code qua file", "admin:codes:upload_file")
                    .row()
                    .text("Thống kê theo loại", "admin:codes:stats")
                    .row()
                    .text("Code đã nhận", "admin:codes:used")
                    .row()
                    .text("Xuất ra file Excel", "admin:codes:export")
                    .row()
                    .text("‹ Quay lại", ACTIONS.ADMIN_HOME),
            });

        return true;
    }

    if (data === "admin:codes:upload_text") {
        const codeTypes = await listCodeTypes();
        await show(
            "Chọn loại code muốn thêm mới:",
            {
                reply_markup: codeTypeInline(
                    "admin:codes:upload_text_type",
                    codeTypes,
                ),
            },
        );

        return true;
    }

    if (data.startsWith("admin:codes:upload_text_type:")) {
        const codeTypeKey = data.split(":").pop();
        setFlow(ctx, FLOWS.ADMIN_CODE_UPLOAD_TEXT, { codeTypeKey });

        await show(
            `<b>Thêm ${await getCodeLabelByType(codeTypeKey)} mới</b>\n\n` +
            "Định dạng: CODE|dd/mm/yyyy\n" +
            "Mỗi code một dòng.\n\n" +
            "Ví dụ:\n" +
            "ABC1D|01/01/2027\n" +
            "ABC2D|02/02/2028\n\n" +
            "Nhập code bạn muốn thêm:",
            {
                parse_mode: 'HTML',
                reply_markup: new InlineKeyboard()
                    .text('‹ Quay lại', 'admin:codes:upload_text')
                    .row()
                    .text('« Admin Panel', ACTIONS.ADMIN_HOME),
            },
        );

        return true;
    }

    if (data === "admin:codes:upload_file") {
        const codeTypes = await listCodeTypes();
        await show(
            "Chọn loại code muốn thêm mới:",
            {
                reply_markup: codeTypeInline(
                    "admin:codes:upload_file_type",
                    codeTypes,
                ),
            },
        );

        return true;
    }

    if (data.startsWith("admin:codes:upload_file_type:")) {
        const codeTypeKey = data.split(":").pop();

        setFlow(ctx, FLOWS.ADMIN_CODE_UPLOAD_FILE, { codeTypeKey });
        await show(
            `<b>Thêm ${await getCodeLabelByType(codeTypeKey)} mới</b>\n\n` +
            "Định dạng: CODE|dd/mm/yyyy\n" +
            "Mỗi code một dòng.\n\n" +
            "Ví dụ:\n" +
            "ABC1D|01/01/2027\n" +
            "ABC2D|02/02/2028\n\n" +
            "Gửi 01 file .txt HOẶC 01 file .zip chứa ít nhất 01 file .txt:",
            {
                parse_mode: 'HTML',
                reply_markup: new InlineKeyboard()
                    .text('‹ Quay lại', 'admin:codes:upload_file')
                    .row()
                    .text('« Admin Panel', ACTIONS.ADMIN_HOME),
            },
        );

        return true;
    }

    if (data === "admin:codes:stats") {
        const stats = await getCodeStats();
        const lines = Object.values(stats).map(
            (item) => `<b>${item.label}</b>\n` +
                `– Tổng: ${item.total}\n– Đã nhận: ${item.used}\n– Còn hiệu lực: ${item.valid}\n`,
        );

        const data = lines.length > 0 ? lines.join("\n") : "Chưa có code nào để hiển thị.";

        await show(
            "<b>Thống kê theo loại</b>\n\n" + data,
            {
                parse_mode: 'HTML',
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_CODES,
                    "‹ Quay lại",
                ),
            },
        );

        return true;
    }

    if (data === "admin:codes:used") {
        const rows = await getUsedCodes(100);

        if (rows.length === 0) {
            await show(
                "Chưa có ai nhận code.",
                {
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_CODES,
                        "‹ Quay lại",
                    ),
                },
            );
        } else {
            const lines = rows.map(
                (row) => `${row.code_types.label} | ` +
                    `${row.code} | ` +
                    `User ${row.claimed_by_telegram_id} | ` +
                    formatVN(row.claimed_at, config.TIMEZONE),
            );

            await show(
                lines.join("\n"),
                {
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_CODES,
                        "‹ Quay lại",
                    ),
                },
            );
        }
        return true;
    }

    if (data === "admin:codes:export") {
        await show("Đang xuất dữ liệu...");

        const codeFile = await exportCodesWorkbook();

        const now = new Date();
        await ctx.replyWithDocument(new InputFile(
            codeFile,
            `codes_` +
            `${String(now.getDate()).padStart(2, "0")}_` +
            `${String(now.getMonth() + 1).padStart(2, "0")}_` +
            `${now.getFullYear()}.xlsx`,
        ));

        await show(
            "Xuất ra file Excel thành công.",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_CODES,
                    "‹ Quay lại",
                ),
            },
        );

        return true;
    }

    return false;
}

async function handleBroadcastAdminCallbacks(ctx, data, show) {
    if (data === ACTIONS.ADMIN_BROADCAST) {
        await show(
            "📢 <b>Nhắn tin hàng loạt</b>\n\n" +
            "Chọn kiểu tin nhắn:",
            {
                parse_mode: 'HTML',
                reply_markup: new InlineKeyboard()
                    .text("Chỉ chữ", "admin:broadcast:text")
                    .text("Chỉ ảnh", "admin:broadcast:photo")
                    .row()
                    .text("Ảnh + Caption", "admin:broadcast:photo_text")
                    .text("Voice", "admin:broadcast:voice")
                    .row()
                    .text("Video", "admin:broadcast:video")
                    .text("GIF", "admin:broadcast:gif")
                    .row()
                    .text("MP4", "admin:broadcast:mp4")
                    .row()
                    .text("‹ Quay lại", ACTIONS.ADMIN_HOME),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:text") {
        setFlow(ctx, FLOWS.ADMIN_BROADCAST_CAPTURE, { broadcastMode: "text" });

        await show(
            "Nhập nội dung muốn gửi:",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_BROADCAST,
                    '‹ Quay lại',
                ),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:photo") {
        setFlow(ctx, FLOWS.ADMIN_BROADCAST_CAPTURE, { broadcastMode: "photo" });

        await show(
            "Hãy gửi 01 ảnh mong muốn",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_BROADCAST,
                    '‹ Quay lại',
                ),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:photo_text") {
        setFlow(ctx, FLOWS.ADMIN_BROADCAST_CAPTURE, { broadcastMode: "photo_text" });
        await show(
            "Hãy gửi 01 ảnh <b>kèm</b> caption mong muốn:",
            {
                parse_mode: 'HTML',
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_BROADCAST,
                    '‹ Quay lại',
                ),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:voice") {
        setFlow(ctx, FLOWS.ADMIN_BROADCAST_CAPTURE, { broadcastMode: "voice" });

        await show(
            "Hãy gửi 01 voice mong muốn:",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_BROADCAST,
                    '‹ Quay lại',
                ),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:video") {
        setFlow(ctx, FLOWS.ADMIN_BROADCAST_CAPTURE, { broadcastMode: "video" });

        await show(
            "Hãy gửi 01 video mong muốn:",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_BROADCAST,
                    '‹ Quay lại',
                ),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:gif") {
        setFlow(ctx, FLOWS.ADMIN_BROADCAST_CAPTURE, { broadcastMode: "gif" });

        await show(
            "Hãy gửi 01 GIF mong muốn:",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_BROADCAST,
                    '‹ Quay lại',
                ),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:mp4") {
        setFlow(ctx, FLOWS.ADMIN_BROADCAST_CAPTURE, { broadcastMode: "mp4" });

        await show(
            "Hãy gửi 01 file MP4 mong muốn:\n\n" +
            "Lưu ý: Phải gửi dưới dạng Document (<b>Tích chọn Send as a Document</b>).",
            {
                parse_mode: 'HTML',
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_BROADCAST,
                    '‹ Quay lại',
                ),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:add_caption:yes") {
        ctx.session.flow = FLOWS.ADMIN_BROADCAST_CAPTURE;
        ctx.session.data.broadcastMode = "photo_wait_caption";

        await show(
            "Nhập caption để gửi cùng ảnh:",
            {
                reply_markup: new InlineKeyboard()
                    .text('« 📢 Nhắn tin hàng loạt', ACTIONS.ADMIN_BROADCAST)
                    .row()
                    .text("« Admin Panel", ACTIONS.ADMIN_HOME),
            },
        );

        return true;
    }

    if (data === "admin:broadcast:add_caption:no") {
        const broadcast = await createBroadcast({
            adminTelegramId: ctx.from.id,
            messageType: "photo",
            photoFileId: ctx.session.data.photoFileId,
        });

        await show("Đang gửi...");
        const stats = await runBroadcast({ bot: ctx, broadcast });
        await ctx.reply(
            `Đã gửi tin nhắn cho ${stats.sent}/${stats.total} users.`,
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_BROADCAST,
                    "« 📢 Nhắn tin hàng loạt",
                ),
            },
        );

        resetFlow(ctx);
        return true;
    }

    return false;
}

async function handleScheduleAdminCallbacks(ctx, data, show) {
    if (data === ACTIONS.ADMIN_SCHEDULE) {
        const settings = await getScheduleSettings();
        const codeTypes = await listCodeTypes();
        const statuses = await Promise.all(
            codeTypes.map(async (type) => {
                const text = await getScheduleContentByTypeKey(type.key);

                return {
                    label: type.label,
                    configured: Boolean(String(text || "").trim()),
                };
            }),
        );

        const lines = statuses.map(
            (item) => `${item.label}: ${item.configured ? "✅ Đã cài" : "⚠️ Chưa cài"}`,
        );
        const nextToggleValue = settings.enabled ? 0 : 1;

        await show(
            "⏰ <b>Hẹn giờ nhắn tin</b>\n\n" +
            `– Trạng thái: ${settings.enabled ? "Bật" : "Tắt"}\n` +
            `– Giờ gửi: ${settings.times.length ? settings.times.join(", ") : "Chưa cài"}\n\n` +
            (lines.length ? lines.join("\n") : "Chưa có loại code nào."),
            {
                parse_mode: 'HTML',
                reply_markup: new InlineKeyboard()
                    .text(
                        settings.enabled ? "Tắt" : "Bật",
                        `admin:schedule:toggle:${nextToggleValue}`,
                    )
                    .row()
                    .text("Sửa khung giờ", "admin:schedule:times")
                    .row()
                    .text("Lịch gửi Group", "admin:gs:list")
                    .row()
                    .text("Sửa nội dung", "admin:schedule:content")
                    .row()
                    .text("Xem trước nội dung", "admin:schedule:content:view")
                    .row()
                    .text("‹ Quay lại", ACTIONS.ADMIN_HOME),
            },
        );

        return true;
    }

    if (data.startsWith("admin:schedule:toggle:")) {
        const nextRaw = data.split(":").pop();
        const next = Number(nextRaw) === 1;
        await setScheduleEnabled(next);

        await logAdminAction(ctx.from.id, "schedule_toggle_global", {
            enabled: next,
        });

        const settings = await getScheduleSettings();
        const codeTypes = await listCodeTypes();
        const statuses = await Promise.all(
            codeTypes.map(async (type) => {
                const text = await getScheduleContentByTypeKey(type.key);

                return {
                    label: type.label,
                    configured: Boolean(String(text || "").trim()),
                };
            }),
        );

        const lines = statuses.map(
            (item) => `${item.label}: ${item.configured ? "✅ Đã cài" : "⚠️ Chưa cài"}`,
        );
        const nextToggleValue = settings.enabled ? 0 : 1;

        await show(
            "⏰ <b>Hẹn giờ nhắn tin</b>\n\n" +
            `– Trạng thái: ${settings.enabled ? "Bật" : "Tắt"}\n` +
            `– Giờ gửi: ${settings.times.length ? settings.times.join(", ") : "Chưa cài"}\n\n` +
            (lines.length ? lines.join("\n") : "Chưa có loại code nào."),
            {
                parse_mode: 'HTML',
                reply_markup: new InlineKeyboard()
                    .text(
                        settings.enabled ? "Tắt" : "Bật",
                        `admin:schedule:toggle:${nextToggleValue}`,
                    )
                    .row()
                    .text("Sửa khung giờ", "admin:schedule:times")
                    .row()
                    .text("Lịch gửi Group", "admin:gs:list")
                    .row()
                    .text("Sửa nội dung", "admin:schedule:content")
                    .row()
                    .text("Xem trước nội dung", "admin:schedule:content:view")
                    .row()
                    .text("‹ Quay lại", ACTIONS.ADMIN_HOME),
            },
        );

        return true;
    }

    if (data === "admin:schedule:times") {
        setFlow(ctx, FLOWS.ADMIN_SCHEDULE_EDIT, { mode: "time_global" });

        const settings = await getScheduleSettings();
        await show(
            "<b>Sửa khung giờ</b>\n\n" +
            "Định dạng: HH:mm\n" +
            "Ngăn cách bằng dấu phẩy (<code>,</code>).\n" +
            "Ví dụ: 09:00 hoặc 09:00,13:00,18:00\n\n" +
            `Hiện tại: ${settings.times.length ? settings.times.join(", ") : "Chưa cài"}\n\n` +
            'Mời nhập khung giờ mới:',
            {
                parse_mode: "HTML",
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_SCHEDULE,
                    "‹ Quay lại",
                ),
            },
        );
        return true;
    }

    if (data === "admin:schedule:content") {
        const codeTypes = await listCodeTypes();
        await show(
            "<b>Sửa nội dung</b>\n\nChọn mục muốn chỉnh sửa:",
            {
                parse_mode: "HTML",
                reply_markup: codeTypeInline(
                    "admin:schedule:content:type",
                    codeTypes,
                    ACTIONS.ADMIN_SCHEDULE
                ),
            },
        );

        return true;
    }

    if (data.startsWith("admin:schedule:content:type:")) {
        const key = data.split(":").pop();
        const type = await getCodeTypeRowByKey(key);
        const existingText = await getScheduleContentByTypeKey(key);

        setFlow(ctx, FLOWS.ADMIN_SCHEDULE_EDIT, { codeTypeKey: key, mode: "content" });
        await show(
            `📝 <b>${type?.label || key}</b>\n\n` +
            `Nội dung hiện tại:\n${existingText || "Chưa có nội dung."}\n\n` +
            `Nhập nội dung mới:`,
            {
                parse_mode: "HTML",
                reply_markup: doneNavKeyboard(
                    "admin:schedule:content",
                    "‹ Quay lại",
                ),
            },
        );

        return true;
    }

    if (data === "admin:schedule:content:view") {
        const codeTypes = await listCodeTypes();
        await show(
            "<b>Xem nội dung hẹn giờ</b>\n\nChọn mục muốn xem:",
            {
                parse_mode: "HTML",
                reply_markup: codeTypeInline(
                    "admin:schedule:content:view:type",
                    codeTypes,
                    ACTIONS.ADMIN_SCHEDULE
                ),
            },
        );

        return true;
    }

    if (data.startsWith("admin:schedule:content:view:type:")) {
        const key = data.split(":").pop();
        const type = await getCodeTypeRowByKey(key);
        const existingText = await getScheduleContentByTypeKey(key);

        await show(
            `<b>Xem nội dung của ${type?.label || key}</b>\n\n` +
            `${existingText || "Chưa cấu hình nội dung."}`,
            {
                parse_mode: "HTML",
                reply_markup: doneNavKeyboard("admin:schedule:content:view"),
            },
        );

        return true;
    }

    if (data === "admin:gs:list") {
        const groups = await listActiveBotGroups();
        if (groups.length === 0) {
            await show(
                "Chưa có group nào khả dụng. Hãy thêm bot vào group trước.",
                {
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_SCHEDULE,
                        "‹ Quay lại",
                    ),
                },
            );

            return true;
        }

        const keyboard = new InlineKeyboard();
        groups.forEach((group) => {
            const title = String(group.title || `Group ${group.group_id}`).slice(0, 36);

            keyboard.text(title, `admin:gs:group:${group.group_id}`).row();
        });

        keyboard
            .text("‹ Quay lại", ACTIONS.ADMIN_SCHEDULE)
            .row()
            .text("« Admin Panel", ACTIONS.ADMIN_HOME);

        await show(
            "📣 <b>Lịch gửi Group</b>\n\n" +
            "Chọn group muốn cấu hình:",
            {
                parse_mode: "HTML",
                reply_markup: keyboard,
            },
        );

        return true;
    }

    if (data.startsWith("admin:gs:group:")) {
        const groupId = Number(data.split(":").pop());
        const group = await getBotGroupById(groupId);
        if (!group) {
            await show(
                "Group không tồn tại hoặc bot không còn trong group.",
                {
                    reply_markup: doneNavKeyboard("admin:gs:list", "‹ Quay lại"),
                },
            );

            return true;
        }

        const schedules = await listGroupSchedules(groupId);
        const lines = schedules.map((item) => {
            const when = item.schedule_kind === "daily"
                ? `Daily ${item.run_time}`
                : `One-time ${formatVN(item.run_at, config.TIMEZONE)}`;

            return `#${item.id} | ${item.message_type.toUpperCase()} | ${when} | ${item.is_enabled ? "Bật" : "Tắt"}`;
        });

        const keyboard = new InlineKeyboard()
            .text("Tạo Daily", `admin:gs:create:${groupId}:daily`)
            .row()
            .text("Tạo One-time", `admin:gs:create:${groupId}:one_time`)
            .row();

        schedules.slice(0, 10).forEach((item) => {
            keyboard
                .text(item.is_enabled ? `Tắt #${item.id}` : `Bật #${item.id}`, `admin:gs:toggle:${item.id}:${groupId}:${item.is_enabled ? 0 : 1}`)
                .text(`Xóa #${item.id}`, `admin:gs:delete:${item.id}:${groupId}`)
                .row();
        });

        keyboard
            .text("‹ Quay lại", "admin:gs:list")
            .row()
            .text("« Admin Panel", ACTIONS.ADMIN_HOME);

        await show(
            `<b>Group ${group.title || group.group_id}</b>\n\n` +
            `– ID: <code>${group.group_id}</code>\n\n` +
            `${lines.length ? `Lịch đang cài:\n\n${lines.join("\n")}` : "Chưa có lịch nào."}`,
            {
                parse_mode: "HTML",
                reply_markup: keyboard,
            },
        );

        return true;
    }

    if (data.startsWith("admin:gs:create:type:")) {
        const parts = data.split(":");
        const groupId = Number(parts[4]);
        const scheduleKind = parts[5];
        const messageType = parts[6];

        setFlow(ctx, FLOWS.ADMIN_GROUP_SCHEDULE_CREATE, {
            gsGroupId: groupId,
            gsScheduleKind: scheduleKind,
            gsMessageType: messageType,
            gsStep: "timing",
        });

        await show(
            scheduleKind === "daily"
                ? "Nhập giờ chạy mỗi ngày theo định dạng HH:mm (Ví dụ: 09:30):"
                : "Nhập ngày giờ chạy một lần theo định dạng DD/MM/YYYY HH:mm (Ví dụ: 26/03/2026 09:30):",
            {
                reply_markup: doneNavKeyboard(
                    `admin:gs:create:${groupId}:${scheduleKind}`,
                    "‹ Quay lại",
                ),
            },
        );

        return true;
    }

    if (data.startsWith("admin:gs:create:")) {
        const parts = data.split(":");
        const groupId = Number(parts[3]);
        const kind = parts[4];

        await show(
            "Chọn loại nội dung muốn gửi:",
            {
                reply_markup: new InlineKeyboard()
                    .text("Text", `admin:gs:create:type:${groupId}:${kind}:text`)
                    .text("Ảnh", `admin:gs:create:type:${groupId}:${kind}:photo`)
                    .row()
                    .text("Video", `admin:gs:create:type:${groupId}:${kind}:video`)
                    .row()
                    .text("‹ Quay lại", `admin:gs:group:${groupId}`)
                    .row()
                    .text("« Admin Panel", ACTIONS.ADMIN_HOME),
            },
        );

        return true;
    }

    if (data.startsWith("admin:gs:toggle:")) {
        const parts = data.split(":");
        const scheduleId = Number(parts[3]);
        const groupId = Number(parts[4]);
        const next = Number(parts[5]) === 1;

        await toggleGroupSchedule(scheduleId, next, config.TIMEZONE);

        await show(
            `Đã ${next ? "bật" : "tắt"} lịch #${scheduleId}.`,
            {
                reply_markup: doneNavKeyboard(`admin:gs:group:${groupId}`, "‹ Quay lại"),
            },
        );

        return true;
    }

    if (data.startsWith("admin:gs:delete:")) {
        const parts = data.split(":");
        const scheduleId = Number(parts[3]);
        const groupId = Number(parts[4]);

        await deleteGroupSchedule(scheduleId);

        await show(
            `Đã xóa lịch #${scheduleId}.`,
            {
                reply_markup: doneNavKeyboard(`admin:gs:group:${groupId}`, "‹ Quay lại"),
            },
        );

        return true;
    }

    return false;
}

async function handleContentAdminCallbacks(ctx, data, show) {
    if (data === ACTIONS.ADMIN_CONTENT) {
        await show(
            "✏️ <b>Quản lý nội dung</b>\n\nChọn mục muốn chỉnh sửa:",
            {
                parse_mode: "HTML",
                reply_markup: new InlineKeyboard()
                    .text("Welcome Text", "admin:content:welcome_text")
                    .text("Ảnh Welcome", "admin:content:welcome_photo")
                    .row()
                    .text("Thêm Welcome Button", "admin:content:inline_add")
                    .text("Xóa Welcome Button", "admin:content:inline_remove")
                    .row()
                    .text("Yêu cầu xác thực", "admin:content:verify_prompt")
                    .row()
                    .text("Text theo mục", "admin:content:reply_text")
                    .row()
                    .text("Tên nút nhận code", "admin:content:code_type_label")
                    .row()
                    .text("‹ Quay lại", ACTIONS.ADMIN_HOME),
            },
        );
        return true;
    }

    if (data === "admin:content:welcome_text") {
        setFlow(ctx, FLOWS.ADMIN_CONTENT_EDIT, { contentKey: "welcome_text" });
        await show(
            "Nhập welcome text mới:",
            {
                reply_markup: doneNavKeyboard(ACTIONS.ADMIN_CONTENT)
            }
        );

        return true;
    }

    if (data === "admin:content:welcome_photo") {
        setFlow(ctx, FLOWS.ADMIN_CONTENT_EDIT, { contentKey: "welcome_photo" });
        await show(
            "Gửi ảnh welcome mới:",
            {
                reply_markup: doneNavKeyboard(ACTIONS.ADMIN_CONTENT)
            }
        );
        return true;
    }

    if (data === "admin:content:verify_prompt") {
        setFlow(ctx, FLOWS.ADMIN_CONTENT_EDIT, { contentKey: "verify_prompt" });
        await show(
            "Nhập nội dung yêu cầu xác thực mới:",
            {
                reply_markup: doneNavKeyboard(ACTIONS.ADMIN_CONTENT)
            }
        );

        return true;
    }

    if (data === "admin:content:reply_text") {
        const codeTypes = await listCodeTypes();
        await show(
            "<b>Sửa text trả về theo mục code</b>\n\nChọn mục muốn chỉnh:",
            {
                parse_mode: "HTML",
                reply_markup: codeTypeInline(
                    "admin:content:reply_type",
                    codeTypes,
                    ACTIONS.ADMIN_CONTENT
                ),
            },
        );

        return true;
    }

    if (data.startsWith("admin:content:reply_type:")) {
        const codeTypeKey = data.split(":").pop();
        const codeType = await getCodeTypeRowByKey(codeTypeKey);

        setFlow(ctx, FLOWS.ADMIN_CONTENT_EDIT, { contentKey: "code_reply", codeTypeKey });
        await show(
            `Nhập text trả về khi user bấm <b>${codeType?.label || codeTypeKey}</b>:`,
            {
                parse_mode: "HTML",
                reply_markup: doneNavKeyboard("admin:content:reply_text")
            },
        );
        
        return true;
    }

    if (data === "admin:content:code_type_label") {
        const codeTypes = await listCodeTypes();
        await show(
            "<b>Sửa tên nút code</b>\n\nChọn nút muốn đổi tên:",
            {
                parse_mode: "HTML",
                reply_markup: codeTypeInline(
                    "admin:content:code_type_label:type",
                    codeTypes,
                    ACTIONS.ADMIN_CONTENT
                ),
            },
        );

        return true;
    }

    if (data.startsWith("admin:content:code_type_label:type:")) {
        const codeTypeKey = data.split(":").pop();
        const codeType = await getCodeTypeRowByKey(codeTypeKey);

        setFlow(ctx, FLOWS.ADMIN_CONTENT_EDIT, { contentKey: "code_type_label", codeTypeKey });
        await show(
            `Tên hiện tại: <b>${codeType.label}</b>\n\nNhập tên mới cho nút này:`,
            {
                parse_mode: "HTML",
                reply_markup: doneNavKeyboard("admin:content:reply_text")
            },
        );

        return true;
    }

    if (data === "admin:content:inline_add") {
        setFlow(ctx, FLOWS.ADMIN_CONTENT_EDIT, { contentKey: "inline_add" });
        await show(
            "Thêm welcome inline button\n\n" +
            "Định dạng: TEXT|URL\n" +
            "Ví dụ: Chơi ngay|https://example.com\n\n" +
            "Nhập 01 nút:",
            {
                reply_markup: doneNavKeyboard(ACTIONS.ADMIN_CONTENT)
            }
        );

        return true;
    }

    if (data === "admin:content:inline_remove") {
        const buttons = await listInlineButtonsForAdmin();
        if (buttons.length === 0) {
            await show(
                "Chưa có inline button nào để xóa.",
                {
                    reply_markup: doneNavKeyboard(ACTIONS.ADMIN_CONTENT),
                }
            );

            return true;
        }

        const keyboard = new InlineKeyboard();
        buttons.forEach((btn) => {
            keyboard.text(`${btn.id}. ${btn.text}`, `admin:content:inline_remove:${btn.id}`).row();
        });
        
        keyboard
            .text("‹ Quay lại", ACTIONS.ADMIN_CONTENT)
            .row()
            .text("« Admin Panel", ACTIONS.ADMIN_HOME);

        await show(
            "Chọn welcome inline button muốn xóa:",
            { reply_markup: keyboard }
        );

        return true;
    }

    if (data.startsWith("admin:content:inline_remove:")) {
        const id = Number(data.split(":").pop());
        await removeInlineButton(id);

        await show(
            "Xoá button thành công.",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_CONTENT,
                    "« ✏️ Sửa nội dung",
                ),
            }
        );

        return true;
    }

    return false;
}

async function handleSupportAdminCallbacks(ctx, data, show) {
    if (data === ACTIONS.ADMIN_SUPPORT) {
        const threads = await listRecentThreads(20);
        if (threads.length === 0) {
            await show(
                "Chưa có hội thoại hỗ trợ.",
                {
                    reply_markup: new InlineKeyboard()
                        .text("‹ Quay lại", ACTIONS.ADMIN_HOME),
                }
            );

            return true;
        }

        const keyboard = new InlineKeyboard();
        threads.forEach((thread) => {
            const displayName = thread.users?.name || `User ${thread.telegram_id}`;
            keyboard.text(displayName, `admin:support:thread:${thread.id}`).row();
        });

        keyboard.text("‹ Quay lại", ACTIONS.ADMIN_HOME);

        await show(
            "💬 <b>Yêu cầu hỗ trợ</b>\n\n" +
            "Chọn hội thoại:",
            {
                parse_mode: "HTML",
                reply_markup: keyboard
            }
        );

        return true;
    }

    if (data.startsWith("admin:support:thread:")) {
        const threadId = Number(data.split(":").pop());
        const threads = await listRecentThreads(50);
        const current = threads.find((t) => t.id === threadId);
        if (!current) {
            await show(
                "Không tìm thấy hội thoại.",
                {
                    reply_markup: doneNavKeyboard(ACTIONS.ADMIN_SUPPORT)
                }
            );

            return true;
        }

        const messages = await listThreadMessages(threadId, 15);
        const text = messages
            .map((m) => {
                const sender = m.sender_type === "admin" ? "Admin" : `User`;

                if (m.message_type === "photo") {
                    return `${sender}: [Ảnh] ${m.text_content || ""}`;
                }

                return `${sender}: ${m.text_content || ""}`;
            })
            .join("\n");

        setFlow(ctx, FLOWS.ADMIN_SUPPORT_REPLY, {
            supportThreadId: threadId,
            supportTargetUserId: current.telegram_id,
        });

        await show(
            `${text || "Không có tin nhắn."}\n\nNhập tin nhắn (text hoặc ảnh):`,
            {
                reply_markup: doneNavKeyboard(ACTIONS.ADMIN_SUPPORT),
            },
        );

        return true;
    }

    return false;
}

async function handleResetAdminCallbacks(ctx, data, show) {
    if (data === ACTIONS.ADMIN_RESET) {
        await show(
            "Bạn chắc chắn muốn reset database?\n\n" +
            "Hành động này sẽ xoá tất cả dữ liệu và <b>không thể hoàn tác</b>.",
            {
                parse_mode: "HTML",
                reply_markup: new InlineKeyboard()
                    .text("⚠️ Xác nhận", "admin:reset:confirm")
                    .text("Hủy", "admin:cancel"),
            }
        );
        return true;
    }

    if (data === "admin:reset:confirm") {
        await supabase.from("code_claims").delete().neq("id", 0);
        await supabase.from("codes").delete().neq("id", 0);
        await supabase.from("code_types").delete().neq("id", 0);
        await supabase.from("support_messages").delete().neq("id", 0);
        await supabase.from("support_threads").delete().neq("id", 0);
        await supabase.from("user_interactions").delete().neq("id", 0);
        await supabase.from("broadcasts").delete().neq("id", 0);
        await supabase.from("group_schedules").delete().neq("id", 0);
        await supabase.from("bot_groups").delete().neq("group_id", 0);
        await supabase.from("inline_buttons").delete().neq("id", 0);
        await supabase.from("users").delete().neq("telegram_id", 0);
        await bootstrapCodeTypes();

        await show(
            "Reset hoàn tất.",
            {
                reply_markup: new InlineKeyboard()
                    .text("« Admin Panel", ACTIONS.ADMIN_HOME),
            }
        );
        await logAdminAction(ctx.from.id, "reset_db", {});

        return true;
    }

    return false;
}

async function onCallbackQuery(ctx) {
    try {
        await ctx.answerCallbackQuery();
        await upsertUser(ctx.from);

        const show = (text, extra = {}) => renderInlineView(ctx, text, extra);
        const data = ctx.callbackQuery.data;

        if (!isAdmin(ctx) && data.startsWith("admin:")) {
            return;
        }

        if (await handleCommonAdminCallbacks(ctx, data, show)) {
            return;
        }

        if (await handleUserAdminCallbacks(ctx, data, show)) {
            return;
        }

        if (await handleCodeAdminCallbacks(ctx, data, show)) {
            return;
        }

        if (await handleBroadcastAdminCallbacks(ctx, data, show)) {
            return;
        }

        if (await handleScheduleAdminCallbacks(ctx, data, show)) {
            return;
        }

        if (await handleContentAdminCallbacks(ctx, data, show)) {
            return;
        }

        if (await handleSupportAdminCallbacks(ctx, data, show)) {
            return;
        }

        if (await handleResetAdminCallbacks(ctx, data, show)) {
            return;
        }
    } catch (error) {
        console.error("[Bot] Callback error", error);
        await renderInlineView(ctx, "Có lỗi xảy ra. Hãy thử lại.");
    }
}

module.exports = {
    onCallbackQuery,
};
