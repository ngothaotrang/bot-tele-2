const ExcelJS = require("exceljs");
const { listAllUsers } = require("./userService");
const { listAllCodes } = require("./codeService");
const { formatVN } = require("../utils/date");
const config = require('../config');

// --------------------------------------------------------------------------------

function buildSheetColumnsFromRow(firstRow = {}) {
    return Object
        .keys(firstRow)
        .map((key) => ({
            header: key,
            key,
            width: Math.max(14, String(key).length + 4),
        }));
}

async function makeWorkbook(rows, sheetName) {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet(sheetName);

    if (rows.length > 0) {
        worksheet.columns = buildSheetColumnsFromRow(rows[0]);
        rows.forEach((row) => worksheet.addRow(row));
    }

    const buffer = await workbook.xlsx.writeBuffer();

    return Buffer.from(buffer);
}

async function exportUsersWorkbook() {
    const users = await listAllUsers();
    const rows = users.map((u) => ({
        "Telegram ID": u.telegram_id,
        "Username": u.username,
        "Tên": u.name,
        "Số điện thoại": u.phone,
        "Đã xác thực?": u.phone_verified,
        "Hoạt động lần cuối": formatVN(u.last_active_at, config.TIMEZONE),
        "Lần đầu tương tác": formatVN(u.created_at, config.TIMEZONE),
    }));

    return makeWorkbook(rows, "users");
}

async function exportCodesWorkbook() {
    const codes = await listAllCodes();
    const rows = codes.map((c) => ({
        "Loại": c.code_types?.label,
        "Code": c.code,
        "Hết hạn lúc": c.expires_at,
        "Nhận lúc": c.claimed_at,
        "Nhận bởi": c.claimed_by_telegram_id,
    }));

    return makeWorkbook(rows, "codes");
}

module.exports = {
    exportUsersWorkbook,
    exportCodesWorkbook,
};
