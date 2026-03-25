function toError(value, fallbackMessage = "Lỗi không xác định") {
    if (value instanceof Error) {
        return value;
    }

    if (typeof value === "string") {
        return new Error(value);
    }

    if (value && typeof value === "object") {
        const message = value.message || value.error_description || value.details || fallbackMessage;
        const err = new Error(String(message));
        err.original = value;

        return err;
    }

    return new Error(fallbackMessage);
}

module.exports = {
    toError,
};
