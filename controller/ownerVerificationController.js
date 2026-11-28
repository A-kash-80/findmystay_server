const { readFile, unlink } = require("node:fs/promises");
const path = require("node:path");
const User = require("../Models/userModel");
const { verificationDirectory } = require("../Middlewares/verificationUploadMiddleware");
const { extractIdentityDetails } = require("../services/geminiVerificationService");

const imageSignatures = {
    "image/jpeg": (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
    "image/png": (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "image/webp": (buffer) => buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP",
};

async function removeUploadedFile(filename) {
    if (!filename || path.basename(filename) !== filename) return;
    await unlink(path.join(verificationDirectory, filename)).catch(() => {});
}

async function getMyVerificationController(request, response, next) {
    try {
        const owner = await User.findById(request.user.id)
            .select("ownerStatus +correctionReason +verificationDocument +verificationAiStatus");
        if (!owner) return response.status(404).json({ message: "Owner not found" });
        return response.json({
            ownerStatus: owner.ownerStatus,
            correctionReason: owner.correctionReason || "",
            documentSubmitted: Boolean(owner.verificationDocument?.filename),
            documentUploadedAt: owner.verificationDocument?.uploadedAt || null,
            aiStatus: owner.verificationAiStatus || "not_submitted",
        });
    } catch (error) {
        return next(error);
    }
}

async function submitVerificationDocumentController(request, response, next) {
    if (!request.file) return response.status(400).json({ message: "Choose an identity document image to upload" });

    let documentSaved = false;
    try {
        const image = await readFile(request.file.path);
        if (!imageSignatures[request.file.mimetype]?.(image)) {
            await removeUploadedFile(request.file.filename);
            return response.status(400).json({ message: "The uploaded file does not match its image type" });
        }

        const owner = await User.findOne({ _id: request.user.id, role: "owner" })
            .select("ownerStatus +correctionReason +verificationDocument +verificationDetails +verificationAiStatus");
        if (!owner) {
            await removeUploadedFile(request.file.filename);
            return response.status(404).json({ message: "Owner not found" });
        }
        if (!["pending", "correction_required"].includes(owner.ownerStatus)) {
            await removeUploadedFile(request.file.filename);
            return response.status(409).json({ message: "Identity documents can only be submitted for an owner awaiting review or correction" });
        }

        const previousFilename = owner.verificationDocument?.filename;
        owner.verificationDocument = {
            filename: request.file.filename,
            mimeType: request.file.mimetype,
            uploadedAt: new Date(),
        };
        owner.verificationDetails = undefined;
        owner.verificationAiStatus = "processing";
        owner.ownerStatus = "pending";
        owner.correctionReason = "";
        await owner.save();
        documentSaved = true;
        await removeUploadedFile(previousFilename);

        let details = null;
        let aiStatus = "completed";
        try {
            details = await extractIdentityDetails(image, request.file.mimetype);
        } catch (error) {
            aiStatus = error.name === "GeminiUnavailableError" ? "unavailable" : "failed";
        }

        // A later resubmission may have replaced this document while Gemini was processing.
        const currentOwner = await User.findById(owner.id)
            .select("ownerStatus +correctionReason +verificationDocument +verificationDetails +verificationAiStatus");
        if (currentOwner?.verificationDocument?.filename === request.file.filename) {
            currentOwner.verificationDetails = details || undefined;
            currentOwner.verificationAiStatus = aiStatus;
            await currentOwner.save().catch(() => {});
        }

        return response.status(201).json({
            message: "Identity document uploaded. An administrator will make the final verification decision.",
            ownerStatus: currentOwner?.ownerStatus || "pending",
            aiStatus: currentOwner?.verificationDocument?.filename === request.file.filename ? aiStatus : currentOwner?.verificationAiStatus || "processing",
        });
    } catch (error) {
        if (!documentSaved) await removeUploadedFile(request.file.filename);
        return next(error);
    }
}

module.exports = { getMyVerificationController, submitVerificationDocumentController };
