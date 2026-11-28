const User = require("../Models/userModel");
const Property = require("../Models/propertyModel");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { verificationDirectory } = require("../Middlewares/verificationUploadMiddleware");

const ownerStatuses = ["pending", "approved", "rejected", "correction_required"];
const propertyStatuses = ["pending", "approved", "rejected"];

function normalizeName(value) {
    return String(value || "")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, "");
}

function normalizeDateOfBirth(value) {
    const input = String(value || "").trim();
    if (!input) return "";

    const iso = input.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const dayFirst = input.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
    const year = iso ? Number(iso[1]) : dayFirst ? Number(dayFirst[3]) : 0;
    const month = iso ? Number(iso[2]) : dayFirst ? Number(dayFirst[2]) : 0;
    const day = iso ? Number(iso[3]) : dayFirst ? Number(dayFirst[1]) : 0;
    if (!year || !month || !day) return input.replace(/\s/g, "").toLowerCase();

    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
        return input.replace(/\s/g, "").toLowerCase();
    }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function compareOwnerInformation(owner, details) {
    const registeredName = owner.name || null;
    const extractedName = details?.fullName || null;
    const registeredDob = owner.dateOfBirth || null;
    const extractedDob = details?.dateOfBirth || null;
    const normalizedRegisteredName = normalizeName(registeredName);
    const normalizedExtractedName = normalizeName(extractedName);
    const nameMatch = normalizedRegisteredName && normalizedExtractedName
        ? normalizedRegisteredName === normalizedExtractedName
        : null;
    const dateOfBirthMatch = registeredDob && extractedDob
        ? normalizeDateOfBirth(registeredDob) === normalizeDateOfBirth(extractedDob)
        : null;
    const comparisons = [nameMatch, dateOfBirthMatch].filter((match) => match !== null);

    return {
        name: { registered: registeredName, extracted: extractedName, match: nameMatch },
        dateOfBirth: { registered: registeredDob, extracted: extractedDob, match: dateOfBirthMatch },
        isConsistent: comparisons.length ? comparisons.every(Boolean) : null,
        summary: comparisons.length
            ? comparisons.every(Boolean) ? "Consistent" : "Differences found"
            : "No comparable information available",
    };
}

function maskDocumentNumber(value) {
    if (!value) return null;
    const compact = String(value).replace(/\s/g, "");
    if (compact.length <= 4) return "•".repeat(compact.length);
    return `${"•".repeat(Math.min(compact.length - 4, 12))}${compact.slice(-4)}`;
}

function getStatus(request, response, allowedStatuses) {
    const status = request.query.status || "pending";
    if (!allowedStatuses.includes(status)) {
        response.status(400).json({ message: `Status must be ${allowedStatuses.join(", ")}` });
        return null;
    }
    return status;
}

function approvedPropertyFilter() {
    return { status: "approved" };
}

async function getDashboardController(_request, response, next) {
    try {
        const [pendingOwners, approvedOwners, pendingProperties, approvedProperties] = await Promise.all([
            User.countDocuments({ role: "owner", ownerStatus: "pending" }),
            User.countDocuments({ role: "owner", ownerStatus: "approved" }),
            Property.countDocuments({ status: "pending" }),
            Property.countDocuments(approvedPropertyFilter()),
        ]);
        return response.json({
            counts: { pendingOwners, approvedOwners, pendingProperties, approvedProperties },
        });
    } catch (error) {
        return next(error);
    }
}

async function listOwnersController(request, response, next) {
    try {
        const status = getStatus(request, response, ownerStatuses);
        if (!status) return undefined;
        const owners = await User.find({ role: "owner", ownerStatus: status })
            .select("name email role ownerStatus profileImage createdAt")
            .sort({ createdAt: -1 });
        return response.json({ owners });
    } catch (error) {
        return next(error);
    }
}

async function getOwnerController(request, response, next) {
    try {
        const owner = await User.findOne({ _id: request.params.userId, role: "owner" })
            .select("name email role ownerStatus profileImage createdAt updatedAt +dateOfBirth +correctionReason +verificationDetails +verificationAiStatus +verificationDocument");
        if (!owner) return response.status(404).json({ message: "Owner not found" });

        const details = owner.verificationDetails?.toObject() || null;
        if (details) details.documentNumber = maskDocumentNumber(details.documentNumber);
        return response.json({
            owner: {
                _id: owner._id,
                name: owner.name,
                email: owner.email,
                role: owner.role,
                ownerStatus: owner.ownerStatus,
                profileImage: owner.profileImage,
                createdAt: owner.createdAt,
                updatedAt: owner.updatedAt,
                dateOfBirth: owner.dateOfBirth || null,
                correctionReason: owner.correctionReason || "",
                verificationDetails: details,
                verificationAiStatus: owner.verificationAiStatus || "not_submitted",
                verificationDocument: owner.verificationDocument?.filename
                    ? { mimeType: owner.verificationDocument.mimeType, uploadedAt: owner.verificationDocument.uploadedAt }
                    : null,
                verificationComparison: compareOwnerInformation(owner, owner.verificationDetails),
            },
        });
    } catch (error) {
        return next(error);
    }
}

async function getOwnerVerificationDocumentController(request, response, next) {
    try {
        const owner = await User.findOne({ _id: request.params.userId, role: "owner" })
            .select("+verificationDocument");
        const filename = owner?.verificationDocument?.filename;
        if (!filename || path.basename(filename) !== filename) {
            return response.status(404).json({ message: "Verification document not found" });
        }

        const document = await readFile(path.join(verificationDirectory, filename));
        response.set({
            "Cache-Control": "private, no-store",
            "Content-Disposition": 'inline; filename="identity-document"',
            "X-Content-Type-Options": "nosniff",
        });
        return response.type(owner.verificationDocument.mimeType).send(document);
    } catch (error) {
        if (error.code === "ENOENT") return response.status(404).json({ message: "Verification document not found" });
        return next(error);
    }
}

async function reviewOwnerController(request, response, next) {
    try {
        const { status } = request.body;
        if (!["approved", "rejected", "correction_required"].includes(status)) {
            return response.status(400).json({ message: "Status must be approved, rejected, or correction_required" });
        }
        const correctionReason = typeof request.body.correctionReason === "string"
            ? request.body.correctionReason.trim()
            : "";
        if (status === "correction_required" && !correctionReason) {
            return response.status(400).json({ message: "A correction reason is required" });
        }
        if (correctionReason.length > 1000) {
            return response.status(400).json({ message: "Correction reason must be 1000 characters or fewer" });
        }
        const owner = await User.findOneAndUpdate(
            { _id: request.params.userId, role: "owner" },
            {
                ownerStatus: status,
                correctionReason: status === "correction_required" ? correctionReason : "",
            },
            { new: true, runValidators: true },
        ).select("name email role ownerStatus profileImage createdAt");
        if (!owner) return response.status(404).json({ message: "Owner not found" });
        return response.json({ owner });
    } catch (error) {
        return next(error);
    }
}

async function listPropertiesController(request, response, next) {
    try {
        const status = getStatus(request, response, propertyStatuses);
        if (!status) return undefined;
        const filter = status === "approved" ? approvedPropertyFilter() : { status };
        const properties = await Property.find(filter)
            .populate({ path: "owner", select: "name email role ownerStatus" })
            .sort({ createdAt: -1 });
        return response.json({ properties });
    } catch (error) {
        return next(error);
    }
}

async function getPropertyController(request, response, next) {
    try {
        const property = await Property.findById(request.params.propertyId)
            .populate({ path: "owner", select: "name email role ownerStatus" });
        if (!property) return response.status(404).json({ message: "Property not found" });
        return response.json({ property });
    } catch (error) {
        return next(error);
    }
}

async function reviewPropertyController(request, response, next) {
    try {
        const { status } = request.body;
        if (!["approved", "rejected"].includes(status)) {
            return response.status(400).json({ message: "Status must be approved or rejected" });
        }
        const rejectionReason = typeof request.body.rejectionReason === "string"
            ? request.body.rejectionReason.trim()
            : "";
        if (status === "rejected" && !rejectionReason) {
            return response.status(400).json({ message: "A rejection reason is required" });
        }
        if (status === "rejected" && rejectionReason.length > 1000) {
            return response.status(400).json({ message: "Rejection reason must be 1000 characters or fewer" });
        }
        const property = await Property.findById(request.params.propertyId);
        if (!property) return response.status(404).json({ message: "Property not found" });
        if (status === "approved") {
            const owner = await User.findById(property.owner).select("role ownerStatus");
            if (owner?.role !== "owner" || owner.ownerStatus !== "approved") {
                return response.status(409).json({ message: "Approve the property owner before approving this property" });
            }
        }
        property.status = status;
        property.rejectionReason = status === "rejected" ? rejectionReason : "";
        property.reviewedAt = new Date();
        await property.save();
        await property.populate({ path: "owner", select: "name email role ownerStatus" });
        return response.json({ property });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    getDashboardController,
    listOwnersController,
    getOwnerController,
    getOwnerVerificationDocumentController,
    reviewOwnerController,
    listPropertiesController,
    getPropertyController,
    reviewPropertyController,
};
