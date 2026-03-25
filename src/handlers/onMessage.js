const { upsertUser, verifyUserPhone, getUserById } = require("../services/userService");
const { checkAndTrack } = require("../utils/antiSpam");
const {
    listCodeTypes, addCodes, getCodeTypeRowByKey, updateCodeTypeLabelByKey,
    getCodeTypeByLabel,
    recordUserInteraction,
    claimCode,
} = require("../services/codeService");
const { mainReplyKeyboard, adminBackKeyboard } = require("../utils/keyboards");
const { FLOWS, ACTIONS } = require("../constants");
const { isAdmin, resetFlow, getFullName, doneNavKeyboard } = require("../helpers");
const { getOrCreateThread, addSupportMessage } = require("../services/supportService");
const { InlineKeyboard, Keyboard } = require("grammy");
const config = require("../config");
const { createBroadcast, runBroadcast } = require("../services/broadcastService");
const {
    getConfig,
    upsertConfig,
    upsertScheduleContentByTypeKey,
    addInlineButton,
} = require("../services/contentService");
const { parseTextCodes, parseZipCodes } = require("../services/fileService");
const { logAdminAction } = require("../services/dbService");
const { setScheduleTimes } = require("../services/scheduleService");
const {
    isGroupChat,
    upsertBotGroup,
    parseOneTimeInput,
    createGroupSchedule,
} = require("../services/groupScheduleService");
const { formatVN } = require("../utils/date");

// --------------------------------------------------------------------------------

function escapeHtml(text) {
    return String(text || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function convertTelegramEntitiesToHtml(text, entities) {
    const source = String(text || "");
    const list = Array.isArray(entities) ? entities : [];

    if (list.length === 0) {
        return source;
    }

    const opensAt = new Map();
    const closesAt = new Map();

    const pushOpen = (index, item) => {
        const bucket = opensAt.get(index) || [];
        bucket.push(item);
        opensAt.set(index, bucket);
    };

    const pushClose = (index, item) => {
        const bucket = closesAt.get(index) || [];
        bucket.push(item);
        closesAt.set(index, bucket);
    };

    const toTags = (entity) => {
        switch (entity.type) {
            case "bold":
                return { open: "<b>", close: "</b>" };
            case "italic":
                return { open: "<i>", close: "</i>" };
            case "underline":
                return { open: "<u>", close: "</u>" };
            case "strikethrough":
                return { open: "<s>", close: "</s>" };
            case "spoiler":
                return { open: "<tg-spoiler>", close: "</tg-spoiler>" };
            case "code":
                return { open: "<code>", close: "</code>" };
            case "pre":
                return { open: "<pre>", close: "</pre>" };
            case "text_link":
                return {
                    open: `<a href=\"${escapeHtml(entity.url || "")}\">`,
                    close: "</a>",
                };
            default:
                return null;
        }
    };

    for (const entity of list) {
        const offset = Number(entity?.offset);
        const length = Number(entity?.length);
        if (!Number.isInteger(offset) || !Number.isInteger(length) || length <= 0) {
            continue;
        }

        const start = Math.max(0, offset);
        const end = Math.min(source.length, offset + length);
        if (end <= start) {
            continue;
        }

        const tags = toTags(entity);
        if (!tags) {
            continue;
        }

        pushOpen(start, { tag: tags.open, start, length: end - start });
        pushClose(end, { tag: tags.close, start, length: end - start });
    }

    let html = "";

    for (let i = 0; i <= source.length; i += 1) {
        const closers = closesAt.get(i);
        if (closers?.length) {
            closers
                .sort((a, b) => b.start - a.start)
                .forEach((item) => {
                    html += item.tag;
                });
        }

        const openers = opensAt.get(i);
        if (openers?.length) {
            openers
                .sort((a, b) => b.length - a.length)
                .forEach((item) => {
                    html += item.tag;
                });
        }

        if (i < source.length) {
            html += escapeHtml(source[i]);
        }
    }

    return html;
}

function isValidHhmm(input) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(input || "").trim());
}

async function onMessage(ctx, next) {
    try {
        if (isGroupChat(ctx.chat)) {
            await upsertBotGroup(ctx.chat);
            return;
        }

        await upsertUser(ctx.from);

        const antiSpam = checkAndTrack(ctx.from.id);
        if (!antiSpam.allowed) {
            await ctx.reply(antiSpam.reason);
            return;
        }

        if (ctx.message?.contact) {
            const contact = ctx.message.contact;
            if (contact.user_id !== ctx.from.id) {
                await ctx.reply("Thông tin xác thực không chính xác");
                return;
            }

            await verifyUserPhone(ctx.from.id, contact.phone_number);

            const codeTypes = await listCodeTypes();
            await ctx.reply(
                "Xin chúc mừng! Xác thực thành công.",
                { reply_markup: mainReplyKeyboard(codeTypes) },
            );

            return;
        }

        if (ctx.message?.text === "💬 Liên Hệ Hỗ Trợ") {
            ctx.session.flow = FLOWS.USER_SUPPORT_MESSAGE;
            ctx.session.data = {};
            await ctx.reply(
                "Đã kết nối với Admin!\n" +
                "Mọi tin nhắn của bạn sẽ được phản hồi trực tiếp tại đây.\n\n" +
                "Để kết thúc hỗ trợ, hãy gửi /dung",
            );

            return;
        }

        if (ctx.session.flow === FLOWS.USER_SUPPORT_MESSAGE && !isAdmin(ctx)) {
            const raw = (ctx.message?.text || "").trim().toLowerCase();
            if (raw === "/dung") {
                resetFlow(ctx);
                await ctx.reply("Đã kết thúc hỗ trợ. Cảm ơn bạn đã liên hệ!");

                return;
            }

            await handleSupportUserMessage(ctx);

            return;
        }

        if (isAdmin(ctx)) {
            if (await handleAdminPhotoFlow(ctx)) {
                return;
            }

            if (await handleAdminVoiceFlow(ctx)) {
                return;
            }

            if (await handleAdminVideoFlow(ctx)) {
                return;
            }

            if (await handleAdminAnimationFlow(ctx)) {
                return;
            }

            if (await handleAdminDocumentFlow(ctx)) {
                return;
            }

            if (ctx.message?.text && (await handleAdminTextFlow(ctx))) {
                return;
            }
        }

        if (ctx.message?.text) {
            const claimed = await handleCodeClaimByText(ctx, ctx.message.text);
            if (claimed) {
                return;
            }
        }

        await next();
    } catch (error) {
        console.error("[Bot] (Message Handler Error)", error);
        await ctx.reply("Có lỗi xảy ra. Hãy thử lại sau.");
    }
}

async function handleSupportUserMessage(ctx) {
    const thread = await getOrCreateThread(ctx.from.id);

    const text = ctx.message?.text || "";
    const photo = ctx.message?.photo?.[ctx.message.photo.length - 1];

    if (!text && !photo) {
        await ctx.reply("Vui lòng gửi tin nhắn văn bản hoặc hình ảnh để hỗ trợ.");
        return;
    }

    await addSupportMessage({
        threadId: thread.id,
        senderType: "user",
        senderTelegramId: ctx.from.id,
        messageType: photo ? "photo" : "text",
        textContent: text || null,
        photoFileId: photo?.file_id || null,
    });

    if (photo) {
        await ctx.api.sendPhoto(
            config.ADMIN_ID,
            photo.file_id,
            {
                caption: `[${getFullName(ctx.from)}]\n${text ? `\n${text}` : ""}`,
                reply_markup: new InlineKeyboard().text("Reply", `admin:support:thread:${thread.id}`),
            },
        );
    } else {
        await ctx.api.sendMessage(
            config.ADMIN_ID,
            `[${getFullName(ctx.from)}]\n${text}`,
            {
                reply_markup: new InlineKeyboard().text("Reply", `admin:support:thread:${thread.id}`),
            },
        );
    }
}

async function handleAdminPhotoFlow(ctx) {
    const photo = ctx.message?.photo?.[ctx.message.photo.length - 1];
    if (!photo) {
        return false;
    }

    if (
        ctx.session.flow === FLOWS.ADMIN_GROUP_SCHEDULE_CREATE
        && ctx.session.data.gsStep === "content_media"
        && ctx.session.data.gsMessageType === "photo"
    ) {
        const created = await createGroupSchedule({
            groupId: ctx.session.data.gsGroupId,
            scheduleKind: ctx.session.data.gsScheduleKind,
            runTime: ctx.session.data.gsRunTime,
            runAt: ctx.session.data.gsRunAt,
            messageType: "photo",
            textContent: ctx.message?.caption || "",
            mediaFileId: photo.file_id,
            timezoneName: config.TIMEZONE,
        });

        await ctx.reply(
            `Tạo lịch #${created.id} thành công.`,
            {
                reply_markup: doneNavKeyboard(
                    `admin:gs:group:${ctx.session.data.gsGroupId}`,
                    "‹ Quay lại",
                ),
            },
        );

        resetFlow(ctx);
        return true;
    }

    if (ctx.session.flow === FLOWS.ADMIN_BROADCAST_CAPTURE) {
        const mode = ctx.session.data.broadcastMode;

        if (mode === "photo") {
            ctx.session.flow = FLOWS.ADMIN_BROADCAST_WAIT_CAPTION;
            ctx.session.data.photoFileId = photo.file_id;

            await ctx.reply(
                "Bạn có muốn gửi kèm caption không?",
                {
                    reply_markup: new InlineKeyboard()
                        .text("Có", "admin:broadcast:add_caption:yes")
                        .text("Không", "admin:broadcast:add_caption:no")
                        .row()
                        .text('‹ Quay lại', "admin:broadcast:photo")
                        .row()
                        .text("« Admin Panel", ACTIONS.ADMIN_HOME),
                },
            );

            return true;
        }

        if (mode === "photo_text") {
            const caption = ctx.message?.caption || "";
            const broadcast = await createBroadcast({
                adminTelegramId: ctx.from.id,
                messageType: "photo_text",
                textContent: caption,
                photoFileId: photo.file_id,
            });

            await ctx.reply("Đang gửi...");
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
    }

    if (
        ctx.session.flow === FLOWS.ADMIN_CONTENT_EDIT
        && ctx.session.data.contentKey === "welcome_photo"
    ) {
        const existing = await getConfig("welcome", { text: "", photo_file_id: null });
        await upsertConfig("welcome", {
            text: existing.text || "",
            photo_file_id: photo.file_id,
        });

        await ctx.reply(
            "Thay đổi ảnh welcome thành công.",
            {
                reply_markup: doneNavKeyboard(
                    ACTIONS.ADMIN_CONTENT,
                    "« ✏️ Sửa nội dung"
                ), 
            },
        );
        resetFlow(ctx);

        return true;
    }

    if (ctx.session.flow === FLOWS.ADMIN_SUPPORT_REPLY) {
        const threadId = ctx.session.data.supportThreadId;
        const targetUserId = ctx.session.data.supportTargetUserId;
        const caption = ctx.message?.caption || "";

        await addSupportMessage({
            threadId,
            senderType: "admin",
            senderTelegramId: ctx.from.id,
            messageType: "photo",
            textContent: caption,
            photoFileId: photo.file_id,
        });

        await ctx.api.sendPhoto(
            targetUserId,
            photo.file_id,
            { caption: caption ? `[Admin] ${caption}` : "[Admin]" },
        );

        return true;
    }

    return false;
}

async function handleAdminVoiceFlow(ctx) {
    const voice = ctx.message?.voice;
    if (!voice) {
        return false;
    }

    if (ctx.session.flow === FLOWS.ADMIN_BROADCAST_CAPTURE && ctx.session.data.broadcastMode === "voice") {
        const broadcast = await createBroadcast({
            adminTelegramId: ctx.from.id,
            messageType: "voice",
            photoFileId: voice.file_id,
        });

        await ctx.reply("Đang gửi...");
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

        await logAdminAction(ctx.from.id, "broadcast_voice", stats);
        resetFlow(ctx);

        return true;
    }

    return false;
}

async function handleAdminVideoFlow(ctx) {
    const video = ctx.message?.video;
    if (!video) {
        return false;
    }

    if (
        ctx.session.flow === FLOWS.ADMIN_GROUP_SCHEDULE_CREATE
        && ctx.session.data.gsStep === "content_media"
        && ctx.session.data.gsMessageType === "video"
    ) {
        const created = await createGroupSchedule({
            groupId: ctx.session.data.gsGroupId,
            scheduleKind: ctx.session.data.gsScheduleKind,
            runTime: ctx.session.data.gsRunTime,
            runAt: ctx.session.data.gsRunAt,
            messageType: "video",
            textContent: ctx.message?.caption || "",
            mediaFileId: video.file_id,
            timezoneName: config.TIMEZONE,
        });

        await ctx.reply(
            `Tạo lịch #${created.id} thành công.`,
            {
                reply_markup: doneNavKeyboard(
                    `admin:gs:group:${ctx.session.data.gsGroupId}`,
                    "‹ Quay lại",
                ),
            },
        );

        resetFlow(ctx);
        return true;
    }

    if (ctx.session.flow === FLOWS.ADMIN_BROADCAST_CAPTURE && ctx.session.data.broadcastMode === "video") {
        const broadcast = await createBroadcast({
            adminTelegramId: ctx.from.id,
            messageType: "video",
            photoFileId: video.file_id,
        });

        await ctx.reply("Đang gửi...");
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

        await logAdminAction(ctx.from.id, "broadcast_video", stats);
        resetFlow(ctx);

        return true;
    }

    return false;
}

async function handleAdminAnimationFlow(ctx) {
    const animation = ctx.message?.animation;
    if (!animation) {
        return false;
    }

    if (ctx.session.flow === FLOWS.ADMIN_BROADCAST_CAPTURE && ctx.session.data.broadcastMode === "gif") {
        const broadcast = await createBroadcast({
            adminTelegramId: ctx.from.id,
            messageType: "gif",
            photoFileId: animation.file_id,
        });

        await ctx.reply("Đang gửi...");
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

        await logAdminAction(ctx.from.id, "broadcast_gif", stats);
        resetFlow(ctx);

        return true;
    }

    return false;
}

async function handleAdminDocumentFlow(ctx) {
    const doc = ctx.message?.document;
    if (!doc) {
        return false;
    }

    if (ctx.session.flow === FLOWS.ADMIN_BROADCAST_CAPTURE && ctx.session.data.broadcastMode === "mp4") {
        const isMp4 = (doc.mime_type || "") === "video/mp4"
            || (doc.file_name || "").toLowerCase().endsWith(".mp4");

        if (!isMp4) {
            await ctx.reply("Vui lòng gửi đúng file .mp4");
            return true;
        }

        const broadcast = await createBroadcast({
            adminTelegramId: ctx.from.id,
            messageType: "mp4",
            photoFileId: doc.file_id,
        });

        await ctx.reply("Đang gửi...");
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

        await logAdminAction(ctx.from.id, "broadcast_mp4", stats);
        resetFlow(ctx);

        return true;
    }

    if (ctx.session.flow !== FLOWS.ADMIN_CODE_UPLOAD_FILE) {
        return false;
    }

    await ctx.reply('Đang xử lý...');

    const codeTypeKey = ctx.session.data.codeTypeKey;
    const fileBuffer = await parseTelegramFile(ctx, doc.file_id);
    if (!fileBuffer.ok) {
        await ctx.reply(fileBuffer.reason);
        return;
    }

    const filename = (doc.file_name || "").toLowerCase();
    let lines = [];

    if (filename.endsWith(".txt")) {
        lines = parseTextCodes(fileBuffer.data.toString());
    } else if (filename.endsWith(".zip")) {
        lines = parseZipCodes(fileBuffer.data);
    } else {
        await ctx.reply("Định dạng file không hợp lệ. Vui lòng gửi 01 file .txt HOẶC 01 file .zip chứa ít nhất 01 file .txt");
        return true;
    }

    const result = await addCodes(ctx, codeTypeKey, lines, config.TIMEZONE);
    await ctx.reply(
        `Xử lý thành công ${result.inserted}/${lines.length} code.`,
        {
            reply_markup: doneNavKeyboard(
                "admin:codes:upload_file",
                "‹ Upload file khác",
            ),
        },
    );

    await logAdminAction(ctx.from.id, "code_upload_file", {
        codeTypeKey,
        lines: lines.length,
        inserted: result.inserted,
    });
    resetFlow(ctx);

    return true;
}

async function parseTelegramFile(ctx, fileId) {
    const file = await ctx.api.getFile(fileId);

    const response = await fetch(`https://api.telegram.org/file/bot${config.BOT_TOKEN}/${file.file_path}`);
    if (!response.ok) {
        return {
            ok: false,
            reason: "Không thể xử lý file từ Telegram. Hãy thử lại.",
        };
    }

    const arrayBuffer = await response.arrayBuffer();

    return {
        ok: true,
        data: Buffer.from(arrayBuffer),
    };
}

async function handleAdminTextFlow(ctx) {
    const messageText = (ctx.message?.text || "").trim();

    if (messageText.toLowerCase() === "/huy") {
        resetFlow(ctx);
        await ctx.reply(
            "Đã huỷ thao tác hiện tại.",
            { reply_markup: adminBackKeyboard() },
        );

        return true;
    }

    if (ctx.session.flow === FLOWS.ADMIN_CODE_UPLOAD_TEXT) {
        const codeTypeKey = ctx.session.data.codeTypeKey;
        const lines = parseTextCodes(messageText);
        const inserted = await addCodes(ctx, codeTypeKey, lines, config.TIMEZONE);

        await ctx.reply(
            `Xử lý thành công ${inserted.inserted}/${lines.length} code.`,
            {
                reply_markup: doneNavKeyboard(
                    "admin:codes:upload_text",
                    "‹ Thêm code khác",
                ),
            },
        );

        await logAdminAction(ctx.from.id, "code_upload_text", {
            codeTypeKey,
            lines: lines.length,
            inserted: inserted.inserted,
        });
        resetFlow(ctx);

        return true;
    }

    if (ctx.session.flow === FLOWS.ADMIN_GROUP_SCHEDULE_CREATE) {
        const step = ctx.session.data.gsStep;
        const kind = ctx.session.data.gsScheduleKind;
        const messageType = ctx.session.data.gsMessageType;

        if (step === "timing") {
            if (kind === "daily") {
                if (!isValidHhmm(messageText)) {
                    await ctx.reply("Sai định dạng giờ. Vui lòng nhập theo HH:mm (Ví dụ: 09:30)");
                    return true;
                }

                ctx.session.data.gsRunTime = messageText;
            } else {
                const runAt = parseOneTimeInput(messageText, config.TIMEZONE);
                if (!runAt) {
                    await ctx.reply("Sai định dạng. Vui lòng nhập theo DD/MM/YYYY HH:mm (Ví dụ: 26/03/2026 09:30)");
                    return true;
                }

                if (new Date(runAt).getTime() <= Date.now()) {
                    await ctx.reply("Thời gian gửi phải trong tương lai.");
                    return true;
                }

                ctx.session.data.gsRunAt = runAt;
            }

            if (messageType === "text") {
                ctx.session.data.gsStep = "content_text";
                await ctx.reply(
                    "Nhập nội dung text muốn gửi:",
                    {
                        reply_markup: doneNavKeyboard(
                            `admin:gs:group:${ctx.session.data.gsGroupId}`,
                            "‹ Quay lại",
                        ),
                    },
                );

                return true;
            }

            ctx.session.data.gsStep = "content_media";
            await ctx.reply(
                messageType === "photo"
                    ? "Gửi ảnh muốn lên lịch (có thể kèm caption)."
                    : "Gửi video muốn lên lịch (có thể kèm caption).",
                {
                    reply_markup: doneNavKeyboard(
                        `admin:gs:group:${ctx.session.data.gsGroupId}`,
                        "‹ Quay lại",
                    ),
                },
            );

            return true;
        }

        if (step === "content_text") {
            const created = await createGroupSchedule({
                groupId: ctx.session.data.gsGroupId,
                scheduleKind: ctx.session.data.gsScheduleKind,
                runTime: ctx.session.data.gsRunTime,
                runAt: ctx.session.data.gsRunAt,
                messageType: "text",
                textContent: messageText,
                mediaFileId: null,
                timezoneName: config.TIMEZONE,
            });

            await ctx.reply(
                `Tạo lịch #${created.id} thành công.`,
                {
                    reply_markup: doneNavKeyboard(
                        `admin:gs:group:${ctx.session.data.gsGroupId}`,
                        "‹ Quay lại",
                    ),
                },
            );

            resetFlow(ctx);
            return true;
        }
    }

    if (ctx.session.flow === FLOWS.ADMIN_BROADCAST_CAPTURE) {
        const mode = ctx.session.data.broadcastMode;

        if (mode === "text") {
            const broadcast = await createBroadcast({
                adminTelegramId: ctx.from.id,
                messageType: "text",
                textContent: messageText,
            });

            await ctx.reply("Đang gửi...");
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

            await logAdminAction(ctx.from.id, "broadcast_text", stats);
            resetFlow(ctx);

            return true;
        }

        if (mode === "photo_wait_caption") {
            const broadcast = await createBroadcast({
                adminTelegramId: ctx.from.id,
                messageType: "photo_text",
                textContent: messageText,
                photoFileId: ctx.session.data.photoFileId,
            });

            await ctx.reply("Đang gửi...");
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

            await logAdminAction(ctx.from.id, "broadcast_photo_text", stats);
            resetFlow(ctx);

            return true;
        }
    }

    if (ctx.session.flow === FLOWS.ADMIN_DM_WRITE) {
        const targetId = ctx.session.data.dmTargetId;
        try {
            await ctx.api.sendMessage(targetId, messageText);
            await ctx.reply(
                "Đã gửi tin nhắn cho user.",
                {
                    reply_markup: new InlineKeyboard()
                        .text('« Quản lý Users', ACTIONS.ADMIN_USERS),
                },
            );

            await logAdminAction(ctx.from.id, "admin_dm", { targetId });
        } catch (_error) {
            await ctx.reply(
                "Gửi tin nhắn thất bại. <b>Có thể</b> user đã block bot.",
                {
                    parse_mode: 'HTML',
                    reply_markup: new InlineKeyboard()
                        .text('« Quản lý Users', ACTIONS.ADMIN_USERS),
                },
            );
        }

        return true;
    }

    if (ctx.session.flow === FLOWS.ADMIN_SUPPORT_REPLY) {
        const threadId = ctx.session.data.supportThreadId;
        const targetUserId = ctx.session.data.supportTargetUserId;

        await addSupportMessage({
            threadId,
            senderType: "admin",
            senderTelegramId: ctx.from.id,
            messageType: "text",
            textContent: messageText,
        });

        await ctx.api.sendMessage(targetUserId, `[Admin]\n${messageText}`);

        return true;
    }

    if (ctx.session.flow === FLOWS.ADMIN_SCHEDULE_EDIT) {
        const mode = ctx.session.data.mode;

        if (mode === "content") {
            const codeTypeKey = ctx.session.data.codeTypeKey;
            const codeType = await getCodeTypeRowByKey(codeTypeKey);
            const formattedContent = convertTelegramEntitiesToHtml(
                messageText,
                ctx.message?.entities,
            );

            await upsertScheduleContentByTypeKey(codeTypeKey, formattedContent);
            await ctx.reply(
                `Đã lưu nội dung cho <b>${codeType.label}</b>.`,
                {
                    parse_mode: 'HTML',
                    reply_markup: doneNavKeyboard(ACTIONS.ADMIN_SCHEDULE),
                },
            );

            await logAdminAction(
                ctx.from.id,
                "schedule_content_upsert",
                { codeTypeKey },
            );
            resetFlow(ctx);

            return true;
        }

        if (mode === "time_global") {
            const times = messageText
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean);

            if (times.length === 0 || times.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) {
                await ctx.reply(
                    "Không hợp lệ!\n\n" +
                    "Định dạng: HH:mm\n" +
                    "Ngăn cách bằng dấu phẩy (<code>,</code>).\n" +
                    "Ví dụ: 09:00 hoặc 09:00,13:00,18:00\n" +
                    "Mời nhập lại:",
                    {
                        parse_mode: 'HTML',
                        reply_markup: doneNavKeyboard(ACTIONS.ADMIN_SCHEDULE)
                    }
                );

                return true;
            }

            await setScheduleTimes(times);

            await ctx.reply(
                `Đã cập nhật: ${times.join(", ")}.`,
                {
                    reply_markup: doneNavKeyboard(ACTIONS.ADMIN_SCHEDULE),
                },
            );

            await logAdminAction(
                ctx.from.id,
                "schedule_times_update",
                { times },
            );
            resetFlow(ctx);

            return true;
        }

        return true;
    }

    if (ctx.session.flow === FLOWS.ADMIN_CONTENT_EDIT) {
        const contentKey = ctx.session.data.contentKey;
        const formattedContent = convertTelegramEntitiesToHtml(
            messageText,
            ctx.message?.entities,
        );

        if (contentKey === "welcome_text") {
            const existing = await getConfig("welcome", { text: "", photo_file_id: null });

            await upsertConfig("welcome", {
                text: formattedContent,
                photo_file_id: existing.photo_file_id || null,
            });

            await ctx.reply(
                "Thay đổi welcome text thành công",
                {
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_CONTENT,
                        "« ✏️ Sửa nội dung",
                    ),
                },
            );
            resetFlow(ctx);

            return true;
        }

        if (contentKey === "verify_prompt") {
            await upsertConfig("verify_prompt", { text: formattedContent });

            await ctx.reply(
                "Đã cập nhật nội dung yêu cầu xác thực.",
                {
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_CONTENT,
                        "« ✏️ Sửa nội dung",
                    ),
                },
            );
            resetFlow(ctx);

            return true;
        }

        if (contentKey === "code_reply") {
            const codeTypeKey = ctx.session.data.codeTypeKey;

            await upsertConfig(`code_reply_${codeTypeKey}`, { text: formattedContent });

            await ctx.reply(
                "Đã cập nhật nội dung trả về khi nhận code.",
                {
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_CONTENT,
                        "« ✏️ Sửa nội dung",
                    ),
                },
            );
            resetFlow(ctx);

            return true;
        }

        if (contentKey === "code_type_label") {
            const codeTypeKey = ctx.session.data.codeTypeKey;
            const updated = await updateCodeTypeLabelByKey(codeTypeKey, messageText);

            await ctx.reply(
                `Đã cập nhật tên nút thành: ${updated.label}`,
                {
                    reply_markup: doneNavKeyboard(
                        ACTIONS.ADMIN_CONTENT,
                        "« ✏️ Sửa nội dung",
                    ),
                },
            );

            await logAdminAction(
                ctx.from.id,
                "code_type_label_update",
                {
                    codeTypeKey,
                    newLabel: updated.label,
                },
            );
            resetFlow(ctx);

            return true;
        }

        if (contentKey === "inline_add") {
            const [btnText, btnUrl] = messageText
                .split("|")
                .map((x) => String(x || "").trim());

            if (!btnText || !btnUrl) {
                await ctx.reply(
                    "Định dạng không hợp lệ.\n" +
                    "Định dạng chuẩn: TEXT|URL\n" +
                    "Ví dụ: Chơi trên Web|https://example.com\n\n" +
                    "Mời nhập lại:",
                    {
                        reply_markup: doneNavKeyboard(ACTIONS.ADMIN_CONTENT),
                    },
                );

                return true;
            }

            await addInlineButton(btnText, btnUrl);

            await ctx.reply(
                "Đã thêm inline button ở welcome thành công.",
                {
                    reply_markup: doneNavKeyboard(ACTIONS.ADMIN_CONTENT),
                },
            );
            resetFlow(ctx);

            return true;
        }
    }

    return false;
}

async function handleCodeClaimByText(ctx, text) {
    const type = await getCodeTypeByLabel(text);
    if (!type) {
        return false;
    }

    const user = await getUserById(ctx.from.id);
    await recordUserInteraction(ctx.from.id, type.key);

    if (!user?.phone_verified) {
        const verifyPrompt = await getConfig("verify_prompt");

        await ctx.reply(
            verifyPrompt.text,
            {
                parse_mode: 'HTML',
                reply_markup: new Keyboard()
                    .requestContact("📱 Xác thực tài khoản")
                    .resized(),
            },
        );

        return true;
    }

    const result = await claimCode(ctx.from.id, type.key);
    if (!result.ok) {
        await ctx.reply(result.reason);
        return true;
    }

    const typeReplyConfig = await getConfig(`code_reply_${type.key}`, { text: "" });
    if (typeReplyConfig.text) {
        await ctx.reply(typeReplyConfig.text, { parse_mode: 'HTML' });
    }

    await ctx.reply(`Code: ${result.code}\nHết hạn: ${formatVN(result.expiresAt, config.TIMEZONE)}`);
    return true;
}

module.exports = {
    onMessage,
};
