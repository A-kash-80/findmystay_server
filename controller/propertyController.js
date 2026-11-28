const Property = require("../Models/propertyModel");

function isValidMapUrl(value) {
    if (!value) return true;
    try {
        const url = new URL(value);
        const host = url.hostname.toLowerCase();
        return (
            url.protocol === "https:" &&
            (host === "google.com" || host.endsWith(".google.com") || host === "maps.app.goo.gl" || host === "goo.gl")
        );
    } catch {
        return false;
    }
}

function isValidStaySize(bhk, capacity) {
    return (
        Number.isInteger(Number(bhk)) &&
        Number(bhk) >= 1 &&
        Number(bhk) <= 10 &&
        Number.isInteger(Number(capacity)) &&
        Number(capacity) >= 1 &&
        Number(capacity) <= 50
    );
}

function isValidContactPhone(value) {
    const phone = String(value || "").trim();
    const digits = phone.replace(/\D/g, "");
    return /^[+\d().\s-]+$/.test(phone) && digits.length >= 7 && digits.length <= 15;
}

function isOwnerProperty(property) {
    return property.owner?.role === "owner" && property.owner?.ownerStatus === "approved";
}

function toPublicProperty(property) {
    const result = property.toObject();
    delete result.houseNumber;
    delete result.wardNumber;
    if (result.owner) result.owner = { _id: result.owner._id, name: result.owner.name };
    return result;
}

async function listPropertiesController(request, response, next) {
    try {
        const filter = { isAvailable: true, status: "approved" };
        if (request.query.location) {
            filter.location = { $regex: request.query.location, $options: "i" };
        }
        if (request.query.maxPrice) filter.price = { $lte: Number(request.query.maxPrice) };
        if (request.query.type) filter.type = request.query.type;
        if (request.query.bhk !== undefined) {
            const bhk = Number(request.query.bhk);
            if (!Number.isInteger(bhk) || bhk < 1 || bhk > 10)
                return response.status(400).json({ message: "BHK must be a whole number from 1 to 10" });
            filter.bhk = bhk;
        }
        if (request.query.minCapacity !== undefined) {
            const minCapacity = Number(request.query.minCapacity);
            if (!Number.isInteger(minCapacity) || minCapacity < 1 || minCapacity > 50)
                return response.status(400).json({ message: "Guest count must be a whole number from 1 to 50" });
            filter.capacity = { $gte: minCapacity };
        }
        if (request.query.moveInDate) {
            const moveInDate = new Date(request.query.moveInDate);
            if (Number.isNaN(moveInDate.getTime())) return response.status(400).json({ message: "Invalid move-in date" });
            filter.$or = [
                { availableFrom: null },
                { availableFrom: { $exists: false } },
                { availableFrom: { $lte: moveInDate } },
            ];
        }

        const properties = await Property.find(filter)
            .select("-contactPhone")
            .populate({ path: "owner", select: "name role ownerStatus" })
            .sort({ createdAt: -1 });
        return response.json({ properties: properties.filter(isOwnerProperty).map(toPublicProperty) });
    } catch (error) {
        return next(error);
    }
}

async function getPropertyController(request, response, next) {
    try {
        const property = await Property.findById(request.params.id)
            .select("-contactPhone")
            .populate({ path: "owner", select: "name role ownerStatus" });
        if (!property || property.status !== "approved" || !isOwnerProperty(property)) {
            return response.status(404).json({ message: "Property not found" });
        }
        return response.json({ property: toPublicProperty(property) });
    } catch (error) {
        return next(error);
    }
}

async function listOwnerPropertiesController(request, response, next) {
    try {
        const properties = await Property.find({ owner: request.user.id }).sort({ createdAt: -1 });
        return response.json({ properties });
    } catch (error) {
        return next(error);
    }
}

async function createPropertyController(request, response, next) {
    try {
        const {
            title,
            description,
            location,
            houseNumber,
            wardNumber,
            mapUrl,
            price,
            amenities,
            type,
            availableFrom,
            bhk,
            capacity,
            contactPhone,
        } = request.body;
        if (typeof houseNumber !== "string" || !houseNumber.trim()) {
            return response.status(400).json({ message: "House / Villa Number is required" });
        }
        if (typeof wardNumber !== "string" || !wardNumber.trim()) {
            return response.status(400).json({ message: "Ward Number is required" });
        }
        if (!isValidMapUrl(mapUrl)) return response.status(400).json({ message: "Enter a valid Google Maps link" });
        if (!isValidStaySize(bhk, capacity))
            return response.status(400).json({ message: "Enter a BHK count from 1 to 10 and guest capacity from 1 to 50" });
        if (!isValidContactPhone(contactPhone))
            return response.status(400).json({ message: "Enter a valid contact phone number with 7 to 15 digits" });
        const property = await Property.create({
            owner: request.user.id,
            title,
            houseNumber: houseNumber.trim(),
            wardNumber: wardNumber.trim(),
            description,
            location,
            mapUrl: mapUrl || "",
            type,
            bhk: Number(bhk),
            capacity: Number(capacity),
            contactPhone: String(contactPhone).trim(),
            price,
            availableFrom: availableFrom || null,
            amenities: Array.isArray(amenities) ? amenities : amenities ? JSON.parse(amenities) : [],
            images: (request.files || []).map((file) => `/uploads/${file.filename}`),
            status: "pending",
        });
        return response.status(201).json({ property });
    } catch (error) {
        return next(error);
    }
}

async function updatePropertyController(request, response, next) {
    try {
        const property = await Property.findOne({ _id: request.params.id, owner: request.user.id });
        if (!property) return response.status(404).json({ message: "Property not found" });

        const {
            title,
            description,
            location,
            houseNumber,
            wardNumber,
            mapUrl,
            price,
            amenities,
            type,
            isAvailable,
            availableFrom,
            bhk,
            capacity,
            contactPhone,
        } = request.body;
        if (mapUrl !== undefined && !isValidMapUrl(mapUrl))
            return response.status(400).json({ message: "Enter a valid Google Maps link" });
        if (
            (bhk !== undefined || capacity !== undefined) &&
            !isValidStaySize(bhk ?? property.bhk, capacity ?? property.capacity)
        ) {
            return response.status(400).json({ message: "Enter a BHK count from 1 to 10 and guest capacity from 1 to 50" });
        }
        if (contactPhone !== undefined && !isValidContactPhone(contactPhone))
            return response.status(400).json({ message: "Enter a valid contact phone number with 7 to 15 digits" });
        if (title !== undefined) property.title = title;
        if (description !== undefined) property.description = description;
        if (location !== undefined) property.location = location;
        if (houseNumber !== undefined) {
            if (typeof houseNumber !== "string" || !houseNumber.trim()) {
                return response.status(400).json({ message: "House / Villa Number cannot be empty" });
            }
            property.houseNumber = houseNumber.trim();
        }
        if (wardNumber !== undefined) {
            if (typeof wardNumber !== "string" || !wardNumber.trim()) {
                return response.status(400).json({ message: "Ward Number cannot be empty" });
            }
            property.wardNumber = wardNumber.trim();
        }
        if (mapUrl !== undefined) property.mapUrl = mapUrl;
        if (type !== undefined) property.type = type;
        if (bhk !== undefined) property.bhk = Number(bhk);
        if (capacity !== undefined) property.capacity = Number(capacity);
        if (contactPhone !== undefined) property.contactPhone = String(contactPhone).trim();
        if (price !== undefined) property.price = price;
        if (isAvailable !== undefined) property.isAvailable = isAvailable;
        if (availableFrom !== undefined) property.availableFrom = availableFrom || null;
        if (amenities !== undefined) {
            property.amenities = Array.isArray(amenities) ? amenities : JSON.parse(amenities);
        }
        if (request.body.removeImages !== undefined) {
            const imagesToRemove = Array.isArray(request.body.removeImages)
                ? request.body.removeImages
                : JSON.parse(request.body.removeImages);
            if (!Array.isArray(imagesToRemove))
                return response.status(400).json({ message: "Invalid image removal request" });
            property.images = property.images.filter((image) => !imagesToRemove.includes(image));
        }
        if (property.images.length + (request.files || []).length > 8) {
            return response.status(400).json({ message: "A property can have up to 8 photos" });
        }
        if (request.files?.length) {
            property.images.push(...request.files.map((file) => `/uploads/${file.filename}`));
        }

        const contentWasChanged =
            title !== undefined ||
            description !== undefined ||
            location !== undefined ||
            houseNumber !== undefined ||
            wardNumber !== undefined ||
            mapUrl !== undefined ||
            price !== undefined ||
            amenities !== undefined ||
            type !== undefined ||
            availableFrom !== undefined ||
            bhk !== undefined ||
            capacity !== undefined ||
            contactPhone !== undefined ||
            request.body.removeImages !== undefined ||
            Boolean(request.files?.length);
        if (contentWasChanged) {
            property.status = "pending";
            property.rejectionReason = "";
            property.reviewedAt = null;
        }

        await property.save();
        return response.json({ property });
    } catch (error) {
        return next(error);
    }
}

async function deletePropertyController(request, response, next) {
    try {
        const property = await Property.findOneAndDelete({ _id: request.params.id, owner: request.user.id });
        if (!property) return response.status(404).json({ message: "Property not found" });
        return response.json({ message: "Property deleted" });
    } catch (error) {
        return next(error);
    }
}

module.exports = {
    listPropertiesController,
    getPropertyController,
    listOwnerPropertiesController,
    createPropertyController,
    updatePropertyController,
    deletePropertyController,
};
