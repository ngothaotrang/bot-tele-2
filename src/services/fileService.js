const AdmZip = require("adm-zip");

// --------------------------------------------------------------------------------

function parseTextCodes(rawText) {
    return String(rawText || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
}

function parseZipCodes(buffer) {
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries();
    const allLines = [];

    entries.forEach((entry) => {
        if (entry.isDirectory) {
            return;
        }

        const entryName = String(entry.entryName || "");
        const normalized = entryName.replace(/\\/g, "/").toLowerCase();
        const filename = normalized.split("/").pop() || "";

        if (!normalized.endsWith(".txt")) {
            return;
        }

        if (normalized.startsWith("__macosx/") || filename.startsWith("._")) {
            return;
        }

        const content = entry.getData().toString("utf8");
        const lines = parseTextCodes(content);
        allLines.push(...lines);
    });

    return allLines;
}

module.exports = {
    parseTextCodes,
    parseZipCodes,
};
