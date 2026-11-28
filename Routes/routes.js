const express = require("express");
const authMiddleware = require("../Middlewares/authMiddleware");
const ownerOnly = authMiddleware.ownerOnly;
const approvedOwnerOnly = authMiddleware.approvedOwnerOnly;
const ownerCanSubmitProperty = authMiddleware.ownerCanSubmitProperty;
const userOnly = authMiddleware.userOnly;
const upload = require("../Middlewares/multerMiddleware");
const userController = require("../controller/userController");
const propertyController = require("../controller/propertyController");
const enquiryController = require("../controller/enquiryController");
const adminController = require("../controller/adminController");
const adminOnly = authMiddleware.adminOnly;
const ownerVerificationController = require("../controller/ownerVerificationController");
const ownerCanSubmitVerification = authMiddleware.ownerCanSubmitVerification;
const { verificationUpload } = require("../Middlewares/verificationUploadMiddleware");

const router = express.Router();

router.get("/health", (_request, response) => response.json({ status: "ok", service: "FindMyStay API" }));
router.post("/users/register", userController.registerController);
router.post("/users/login", userController.loginController);
router.post("/users/google", userController.googleLoginController);
router.get("/users/me", authMiddleware, userController.getCurrentUserController);
router.patch("/users/me", authMiddleware, upload.single("profileImage"), userController.updateCurrentUserController);
router.get("/owner/verification", authMiddleware, ownerOnly, ownerVerificationController.getMyVerificationController);
router.post(
    "/owner/verification/document",
    authMiddleware,
    ownerCanSubmitVerification,
    verificationUpload.single("identityDocument"),
    ownerVerificationController.submitVerificationDocumentController,
);
router.get("/admin/dashboard", authMiddleware, adminOnly, adminController.getDashboardController);
router.get("/admin/owners", authMiddleware, adminOnly, adminController.listOwnersController);
router.get("/admin/owners/:userId", authMiddleware, adminOnly, adminController.getOwnerController);
router.get("/admin/owners/:userId/document", authMiddleware, adminOnly, adminController.getOwnerVerificationDocumentController);
router.patch("/admin/owners/:userId/status", authMiddleware, adminOnly, adminController.reviewOwnerController);
router.get("/admin/properties", authMiddleware, adminOnly, adminController.listPropertiesController);
router.get("/admin/properties/:propertyId", authMiddleware, adminOnly, adminController.getPropertyController);
router.patch("/admin/properties/:propertyId/status", authMiddleware, adminOnly, adminController.reviewPropertyController);
router.get("/properties", propertyController.listPropertiesController);
router.get("/properties/:id", propertyController.getPropertyController);
router.get("/owner/properties", authMiddleware, ownerOnly, propertyController.listOwnerPropertiesController);
router.post(
    "/properties",
    authMiddleware,
    ownerCanSubmitProperty,
    upload.array("images", 8),
    propertyController.createPropertyController,
);
router.patch(
    "/properties/:id",
    authMiddleware,
    ownerOnly,
    upload.array("images", 8),
    propertyController.updatePropertyController,
);
router.delete("/properties/:id", authMiddleware, ownerOnly, propertyController.deletePropertyController);

router.post("/properties/:propertyId/enquiries", authMiddleware, userOnly, enquiryController.createEnquiryController);
router.get("/enquiries/mine", authMiddleware, userOnly, enquiryController.listMyEnquiriesController);
router.get("/owner/enquiries", authMiddleware, approvedOwnerOnly, enquiryController.listOwnerEnquiriesController);
router.patch("/owner/enquiries/:id", authMiddleware, approvedOwnerOnly, enquiryController.updateEnquiryStatusController);

router.get("/wishlist", authMiddleware, userOnly, enquiryController.getWishlistController);
router.post("/wishlist/:propertyId", authMiddleware, userOnly, enquiryController.addToWishlistController);
router.delete("/wishlist/:propertyId", authMiddleware, userOnly, enquiryController.removeFromWishlistController);

module.exports = router;
