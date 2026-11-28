require("dotenv").config();
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const User = require("../Models/userModel");
const Property = require("../Models/propertyModel");

async function createAdmin() {
    const connectionString = process.env.DBconnectionString;
    const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!connectionString) throw new Error("Set DBconnectionString in server/.env first.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Set a valid ADMIN_EMAIL in server/.env.");
    if (typeof password !== "string" || password.length < 8) {
        throw new Error("Set ADMIN_PASSWORD to a password with at least 8 characters.");
    }

    try {
        require("../config/db");
        await mongoose.connection.asPromise();
        const admins = await User.find({ role: "admin" }).select("email");
        if (admins.length > 1 || (admins.length === 1 && admins[0].email !== email)) {
            throw new Error("A different admin account already exists. Only one admin is allowed.");
        }
        await User.init();

        const passwordHash = await bcrypt.hash(password, 12);
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            existingUser.role = "admin";
            existingUser.ownerStatus = undefined;
            existingUser.password = passwordHash;
            await existingUser.save();
            console.log(`Admin account ready for ${email}.`);
        } else {
            await User.create({
                name: process.env.ADMIN_NAME || "FindMyStay Admin",
                email,
                password: passwordHash,
                role: "admin",
            });
            console.log(`Created the single admin account for ${email}.`);
        }
        await User.updateMany(
            { role: "owner", ownerStatus: { $exists: false } },
            { $set: { ownerStatus: "approved" } },
        );
        await Property.updateMany(
            { status: { $exists: false } },
            { $set: { status: "approved" } },
        );
    } finally {
        await mongoose.disconnect();
    }
}

createAdmin().catch((error) => {
    console.error(`Unable to create admin: ${error.message}`);
    process.exitCode = 1;
});
