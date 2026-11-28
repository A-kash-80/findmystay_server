const jwt = require("jsonwebtoken");
const User = require("../Models/userModel");

async function authMiddleware(request, response, next) {
    try {
        const token = request.headers.authorization?.replace(/^Bearer\s+/i, "");
        if (!token) return response.status(401).json({ message: "Authentication required" });
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(payload.sub).select("name email role profileImage ownerStatus");
        if (!user) return response.status(401).json({ message: "Invalid authentication" });
        request.user = user;
        next();
    } catch {
        response.status(401).json({ message: "Invalid or expired token" });
    }
}

function ownerOnly(request, response, next) {
    if (request.user?.role !== "owner") {
        return response.status(403).json({ message: "Owner access required" });
    }
    next();
}

function approvedOwnerOnly(request, response, next) {
    if (request.user?.role !== "owner") {
        return response.status(403).json({ message: "Owner access required" });
    }
    if (request.user.ownerStatus !== "approved") {
        return response.status(403).json({ message: "Your owner account must be approved to manage enquiries." });
    }
    next();
}

function ownerCanSubmitProperty(request, response, next) {
    if (request.user?.role !== "owner") {
        return response.status(403).json({ message: "Owner access required" });
    }
    if (request.user.ownerStatus !== "approved") {
        return response.status(403).json({ message: "Your owner verification must be approved before you can add a property." });
    }
    next();
}

function ownerCanSubmitVerification(request, response, next) {
    if (request.user?.role !== "owner") {
        return response.status(403).json({ message: "Owner access required" });
    }
    if (!["pending", "correction_required"].includes(request.user.ownerStatus)) {
        return response.status(403).json({ message: "Owner verification documents can only be submitted while review or correction is pending" });
    }
    next();
}

function userOnly(request, response, next) {
    if (request.user?.role !== "user") return response.status(403).json({ message: "User access required" });
    next();
}

function adminOnly(request, response, next) {
    if (request.user?.role !== "admin") {
        return response.status(403).json({ message: "Admin access required" });
    }
    next();
}

module.exports = authMiddleware;
module.exports.ownerOnly = ownerOnly;
module.exports.approvedOwnerOnly = approvedOwnerOnly;
module.exports.ownerCanSubmitProperty = ownerCanSubmitProperty;
module.exports.ownerCanSubmitVerification = ownerCanSubmitVerification;
module.exports.userOnly = userOnly;
module.exports.adminOnly = adminOnly;
