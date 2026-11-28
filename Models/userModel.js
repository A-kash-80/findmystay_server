const mongoose = require("mongoose");

const verificationDetailsSchema = new mongoose.Schema(
    {
        documentType: { type: String, default: null, maxlength: 100 },
        fullName: { type: String, default: null, maxlength: 150 },
        dateOfBirth: { type: String, default: null, maxlength: 40 },
        address: { type: String, default: null, maxlength: 1000 },
        documentNumber: { type: String, default: null, maxlength: 100 },
        expiryDate: { type: String, default: null, maxlength: 40 },
    },
    { _id: false },
);

const verificationDocumentSchema = new mongoose.Schema(
    {
        filename: { type: String, required: true },
        mimeType: { type: String, enum: ["image/jpeg", "image/png", "image/webp"], required: true },
        uploadedAt: { type: Date, default: Date.now },
    },
    { _id: false },
);

const userSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, maxlength: 100 },
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        profileImage: { type: String, default: "" },
        dateOfBirth: { type: String, default: null, select: false },
        password: { type: String, required: true, select: false },
        role: { type: String, enum: ["user", "owner", "admin"], default: "user" },
        ownerStatus: {
            type: String,
            enum: ["pending", "approved", "rejected", "correction_required"],
            default: function defaultOwnerStatus() {
                return this.role === "owner" ? "pending" : undefined;
            },
        },
        correctionReason: { type: String, trim: true, maxlength: 1000, default: "", select: false },
        verificationDocument: { type: verificationDocumentSchema, default: undefined, select: false },
        verificationDetails: { type: verificationDetailsSchema, default: undefined, select: false },
        verificationAiStatus: {
            type: String,
            enum: ["not_submitted", "processing", "completed", "failed", "unavailable"],
            default: "not_submitted",
            select: false,
        },
    },
    { timestamps: true },
);

userSchema.index({ role: 1 }, { unique: true, partialFilterExpression: { role: "admin" } });

module.exports = mongoose.model("User", userSchema);
