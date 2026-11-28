const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { randomBytes } = require("node:crypto");
const User = require("../Models/userModel");

function isValidDateOfBirth(value) {
    if (!value) return true;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && date <= new Date();
}

async function registerController(request, response, next) {
    try {
        const { name, email, password } = request.body;
        const requestedRole = request.body.role || "user";
        if (!name || !email || typeof password !== "string") {
            return response.status(400).json({ message: "Name, email, and password are required" });
        }
        if (!["user", "owner"].includes(requestedRole)) {
            return response.status(400).json({ message: "Account role must be user or owner" });
        }
        if (password.length < 8) {
            return response.status(400).json({ message: "Password must be at least 8 characters" });
        }
        const dateOfBirth = String(request.body.dateOfBirth || "").trim();
        if (requestedRole === "owner" && !isValidDateOfBirth(dateOfBirth)) {
            return response.status(400).json({ message: "Date of birth must be a valid date that is not in the future" });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const existingUser = await User.findOne({ email: normalizedEmail });

        if (existingUser) {
            return response.status(409).json({ message: "An account with this email already exists" });
        }

        const encryptedPassword = await bcrypt.hash(password, 10);
        const newUser = await User.create({
            name,
            email: normalizedEmail,
            password: encryptedPassword,
            role: requestedRole,
            ...(requestedRole === "owner" ? { ownerStatus: "pending", ...(dateOfBirth ? { dateOfBirth } : {}) } : {}),
        });
        const token = jwt.sign({ sub: newUser.id }, process.env.JWT_SECRET, { expiresIn: "7d" });

        return response.status(201).json({
            user: {
                id: newUser.id,
                name: newUser.name,
                email: newUser.email,
                role: newUser.role,
                ownerStatus: newUser.ownerStatus,
                profileImage: newUser.profileImage,
            },
            token,
        });
    } catch (error) {
        return next(error);
    }
}

async function loginController(request, response, next) {
    try {
        const email = String(request.body.email || "")
            .trim()
            .toLowerCase();
        const password = request.body.password;
        const existingUser = await User.findOne({ email }).select("+password");

        if (!existingUser || typeof password !== "string" || !(await bcrypt.compare(password, existingUser.password))) {
            return response.status(401).json({ message: "Email or password is incorrect" });
        }

        const token = jwt.sign({ sub: existingUser.id }, process.env.JWT_SECRET, { expiresIn: "7d" });
        return response.json({
            user: {
                id: existingUser.id,
                name: existingUser.name,
                email: existingUser.email,
                role: existingUser.role,
                ownerStatus: existingUser.ownerStatus,
                profileImage: existingUser.profileImage,
            },
            token,
        });
    } catch (error) {
        return next(error);
    }
}

async function googleLoginController(request, response, next) {
    try {
        const clientId = process.env.GOOGLE_CLIENT_ID;
        const credential = request.body.credential;
        if (!clientId) return response.status(503).json({ message: "Google sign in is not configured" });
        if (typeof credential !== "string" || !credential) {
            return response.status(400).json({ message: "Google credential is required" });
        }

        const verification = await fetch(
            `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
        );
        if (!verification.ok) return response.status(401).json({ message: "Google credential is invalid or expired" });
        const googleUser = await verification.json();
        if (googleUser.aud !== clientId || googleUser.email_verified !== "true" || !googleUser.email) {
            return response.status(401).json({ message: "Google account could not be verified" });
        }

        const email = String(googleUser.email).trim().toLowerCase();
        let user = await User.findOne({ email });
        if (!user) {
            const password = await bcrypt.hash(randomBytes(32).toString("hex"), 10);
            user = await User.create({
                name: googleUser.name || email.split("@")[0],
                email,
                password,
                profileImage: googleUser.picture || "",
                role: "user",
            });
        } else if (!user.profileImage && googleUser.picture) {
            user.profileImage = googleUser.picture;
            await user.save();
        }

        const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: "7d" });
        return response.json({
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
                ownerStatus: user.ownerStatus,
                profileImage: user.profileImage,
            },
            token,
        });
    } catch (error) {
        return next(error);
    }
}

function getCurrentUserController(request, response) {
    const { id, name, email, role, profileImage, ownerStatus } = request.user;
    return response.json({ user: { id, name, email, role, ownerStatus, profileImage } });
}

async function updateCurrentUserController(request, response, next) {
    try {
        const name = String(request.body.name || "").trim();
        const email = String(request.body.email || "")
            .trim()
            .toLowerCase();
        if (!name || !email) return response.status(400).json({ message: "Name and email are required" });
        if (name.length > 100) return response.status(400).json({ message: "Name must be 100 characters or fewer" });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            return response.status(400).json({ message: "Enter a valid email address" });

        const updates = { name, email };
        if (request.file) updates.profileImage = `/uploads/${request.file.filename}`;
        const user = await User.findByIdAndUpdate(request.user.id, updates, { new: true, runValidators: true });
        return response.json({
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
                ownerStatus: user.ownerStatus,
                profileImage: user.profileImage,
            },
        });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    registerController,
    loginController,
    googleLoginController,
    getCurrentUserController,
    updateCurrentUserController,
};
