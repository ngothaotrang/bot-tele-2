const { RATE_LIMITS } = require("../constants");

// --------------------------------------------------------------------------------

const cache = new Map();

function checkAndTrack(telegramId) {
    const now = Date.now();
    const existing = cache.get(telegramId) || {
        strikeCount: 0,
        lastActionAt: 0,
        cooldownUntil: 0,
        mutedUntil: 0,
    };

    if (existing.mutedUntil > now) {
        return {
            allowed: false,
            reason: `Bạn bị tạm khoá tương tác đến ${new Date(existing.mutedUntil).toLocaleTimeString("vi-VN")}.`,
        };
    }

    if (existing.cooldownUntil > now) {
        return {
            allowed: false,
            reason: "Bạn thao tác quá nhanh. Vui lòng thử lại sau.",
        };
    }

    const diff = now - existing.lastActionAt;
    if (existing.lastActionAt > 0 && diff < RATE_LIMITS.ACTION_MS) {
        existing.strikeCount += 1;

        if (existing.strikeCount >= 5) {
            existing.mutedUntil = now + RATE_LIMITS.TEMP_MUTE_MS;
            existing.cooldownUntil = 0;
        } else {
            existing.cooldownUntil = now + RATE_LIMITS.COOLDOWN_MS;
        }

        existing.lastActionAt = now;
        cache.set(telegramId, existing);

        return {
            allowed: false,
            reason: "Bạn thao tác quá nhanh. Vui lòng đợi một chút rồi thử lại.",
        };
    }

    if (now - existing.lastActionAt > RATE_LIMITS.STRIKE_WINDOW_MS) {
        existing.strikeCount = 0;
    }

    existing.lastActionAt = now;
    cache.set(telegramId, existing);

    return { allowed: true };
}

module.exports = {
    checkAndTrack,
};
