const mongoose = require("mongoose");

const propertySchema = new mongoose.Schema(
    {
        owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        title: { type: String, required: true, trim: true, maxlength: 120 },
        houseNumber: { type: String, trim: true, required: function requireForNewProperties() { return this.isNew; } },
        wardNumber: { type: String, trim: true, required: function requireForNewProperties() { return this.isNew; } },
        description: { type: String, required: true, trim: true, maxlength: 5000 },
        location: { type: String, required: true, trim: true },
        mapUrl: { type: String, trim: true, default: "" },
        type: { type: String, enum: ["PG", "Hostel", "Co-living"], default: "PG" },
        bhk: { type: Number, required: true, min: 1, max: 10, validate: Number.isInteger },
        capacity: { type: Number, required: true, min: 1, max: 50, validate: Number.isInteger },
        contactPhone: { type: String, trim: true, default: "" },
        price: { type: Number, required: true, min: 0 },
        availableFrom: { type: Date, default: null },
        images: [{ type: String }],
        amenities: [{ type: String, trim: true }],
        isAvailable: { type: Boolean, default: true },
        status: {
            type: String,
            enum: ["pending", "approved", "rejected"],
            default: "pending",
        },
        rejectionReason: { type: String, trim: true, maxlength: 1000, default: "" },
        reviewedAt: { type: Date, default: null },
    },
    { timestamps: true },
);

module.exports = mongoose.model("Property", propertySchema);
