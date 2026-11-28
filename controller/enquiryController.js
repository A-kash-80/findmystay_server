const Enquiry = require("../Models/enquiryModel");
const Property = require("../Models/propertyModel");
const Wishlist = require("../Models/wishlistModel");

function isPublicProperty(property) {
    return (
        property?.isAvailable &&
        property.status === "approved" &&
        property.owner?.role === "owner" &&
        property.owner?.ownerStatus === "approved"
    );
}

function toPublicWishlistProperties(wishlist) {
    return (wishlist?.properties || []).filter(isPublicProperty).map((property) => {
        const result = property.toObject();
        delete result.houseNumber;
        delete result.wardNumber;
        if (result.owner) result.owner = { _id: result.owner._id, name: result.owner.name };
        return result;
    });
}

function populateWishlistProperties(query) {
    return query.populate({
        path: "properties",
        select: "-contactPhone",
        populate: { path: "owner", select: "name role ownerStatus" },
    });
}

async function createEnquiryController(request, response, next) {
    try {
        const property = await Property.findById(request.params.propertyId).populate({
            path: "owner",
            select: "role ownerStatus",
        });
        if (
            !property ||
            !property.isAvailable ||
            property.status !== "approved" ||
            property.owner?.role !== "owner" ||
            property.owner?.ownerStatus !== "approved"
        ) {
            return response.status(404).json({ message: "Property not found" });
        }

        const enquiry = await Enquiry.create({
            user: request.user.id,
            property: property.id,
            owner: property.owner._id,
            message: request.body.message,
        });
        return response.status(201).json({ enquiry });
    } catch (error) {
        return next(error);
    }
}

async function listMyEnquiriesController(request, response, next) {
    try {
        const enquiries = await Enquiry.find({ user: request.user.id })
            .populate("property", "title location")
            .populate("owner", "name email")
            .sort({ createdAt: -1 });

        const acceptedPropertyIds = [
            ...new Set(
                enquiries
                    .filter((enquiry) => enquiry.status === "responded" && enquiry.property)
                    .map((enquiry) => enquiry.property._id.toString()),
            ),
        ];
        const phoneByPropertyId = new Map();
        if (acceptedPropertyIds.length) {
            const properties = await Property.find({ _id: { $in: acceptedPropertyIds } }).select("contactPhone");
            properties.forEach((property) => phoneByPropertyId.set(property.id, property.contactPhone));
        }
        const enquiriesWithAcceptedPhones = enquiries.map((enquiry) => {
            const result = enquiry.toObject();
            if (result.status === "responded" && result.property) {
                result.property.contactPhone = phoneByPropertyId.get(result.property._id.toString()) || "";
            }
            return result;
        });
        return response.json({ enquiries: enquiriesWithAcceptedPhones });
    } catch (error) {
        return next(error);
    }
}

async function listOwnerEnquiriesController(request, response, next) {
    try {
        const enquiries = await Enquiry.find({ owner: request.user.id })
            .populate("property", "title location")
            .populate("user", "name email")
            .sort({ createdAt: -1 });
        return response.json({ enquiries });
    } catch (error) {
        return next(error);
    }
}

async function updateEnquiryStatusController(request, response, next) {
    try {
        const { status } = request.body;
        if (!["responded", "closed"].includes(status)) {
            return response.status(400).json({ message: "Status must be responded or closed" });
        }

        const enquiry = await Enquiry.findOneAndUpdate(
            { _id: request.params.id, owner: request.user.id },
            { status },
            { new: true },
        );
        if (!enquiry) return response.status(404).json({ message: "Enquiry not found" });
        return response.json({ enquiry });
    } catch (error) {
        return next(error);
    }
}

async function getWishlistController(request, response, next) {
    try {
        const wishlist = await populateWishlistProperties(Wishlist.findOne({ user: request.user.id }));
        return response.json({ properties: toPublicWishlistProperties(wishlist) });
    } catch (error) {
        return next(error);
    }
}

async function addToWishlistController(request, response, next) {
    try {
        const property = await Property.findById(request.params.propertyId).populate({
            path: "owner",
            select: "role ownerStatus",
        });
        if (!property || !isPublicProperty(property)) return response.status(404).json({ message: "Property not found" });

        const wishlist = await Wishlist.findOneAndUpdate(
            { user: request.user.id },
            { $addToSet: { properties: property.id } },
            { new: true, upsert: true },
        );
        const populatedWishlist = await populateWishlistProperties(Wishlist.findById(wishlist.id));
        return response.json({ properties: toPublicWishlistProperties(populatedWishlist) });
    } catch (error) {
        return next(error);
    }
}

async function removeFromWishlistController(request, response, next) {
    try {
        const wishlist = await Wishlist.findOneAndUpdate(
            { user: request.user.id },
            { $pull: { properties: request.params.propertyId } },
            { new: true },
        );
        const populatedWishlist = wishlist
            ? await populateWishlistProperties(Wishlist.findById(wishlist.id))
            : null;
        return response.json({ properties: toPublicWishlistProperties(populatedWishlist) });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    createEnquiryController,
    listMyEnquiriesController,
    listOwnerEnquiriesController,
    updateEnquiryStatusController,
    getWishlistController,
    addToWishlistController,
    removeFromWishlistController,
};
