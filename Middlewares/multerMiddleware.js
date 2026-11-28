const multer = require("multer");
const { randomUUID } = require("node:crypto");
const { mkdirSync } = require("node:fs");
const path = require("node:path");

const uploadsDirectory = path.join(__dirname, "../uploads");
mkdirSync(uploadsDirectory, { recursive: true });

const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const storage = multer.diskStorage({
    destination: (_request, _file, callback) => callback(null, uploadsDirectory),
    filename: (_request, file, callback) => callback(null, `${randomUUID()}-${path.basename(file.originalname)}`),
});

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 8 },
    fileFilter: (_request, file, callback) => {
        if (allowedTypes.has(file.mimetype)) return callback(null, true);
        const error = new Error("Only JPEG, PNG, and WebP images are allowed");
        error.status = 400;
        callback(error);
    },
});

module.exports = upload;
