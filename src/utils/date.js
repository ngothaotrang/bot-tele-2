const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const timezone = require("dayjs/plugin/timezone");
const customParseFormat = require("dayjs/plugin/customParseFormat");

// --------------------------------------------------------------------------------

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

function parseExpireDateVN(input, timezoneName = "Asia/Ho_Chi_Minh") {
    const parsed = dayjs.tz(input, "DD/MM/YYYY", timezoneName);
    if (!parsed.isValid()) {
        return null;
    }

    return parsed.endOf("day").toISOString();
}

function formatVN(date, timezoneName = "Asia/Ho_Chi_Minh") {
    return dayjs(date).tz(timezoneName).format("HH:mm DD/MM/YYYY");
}

function hhmmNow(timezoneName = "Asia/Ho_Chi_Minh") {
    return dayjs().tz(timezoneName).format("HH:mm");
}

module.exports = {
    parseExpireDateVN,
    formatVN,
    hhmmNow,
};
