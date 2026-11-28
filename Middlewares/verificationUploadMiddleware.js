const multer = require("multer");
const { randomUUID } = require("node:crypto");
const { mkdirSync } = require("node:fs");
const path = require("node:path");

const verificationDirectory = path.join(__dirname, "../private-verification-documents");
mkdirSync(verificationDirectory, { recursive: true });

const extensionsByType = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
};

const verificationUpload = multer({
    storage: multer.diskStorage({
        destination: (_request, _file, callback) => callback(null, verificationDirectory),
        filename: (_request, file, callback) => callback(null, `${randomUUID()}${extensionsByType[file.mimetype] || ""}`),
    }),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_request, file, callback) => {
        if (extensionsByType[file.mimetype]) return callback(null, true);
        const error = new Error("Identity documents must be JPEG, PNG, or WebP images (maximum 5 MB)");
        error.status = 400;
        callback(error);
    },
});

module.exports = { verificationUpload, verificationDirectory };
