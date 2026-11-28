const mongoose = require("mongoose");

const enquirySchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        property: { type: mongoose.Schema.Types.ObjectId, ref: "Property", required: true },
        owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        message: { type: String, required: true, trim: true, maxlength: 3000 },
        status: { type: String, enum: ["new", "responded", "closed"], default: "new" },
    },
    { timestamps: true },
);

module.exports = mongoose.model("Enquiry", enquirySchema);
