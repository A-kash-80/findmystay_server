function errorHandler(error, _request, response, _next) {
    console.error(error);
    if (error.name === "ValidationError") return response.status(400).json({ message: error.message });
    if (error.name === "CastError") return response.status(400).json({ message: "Invalid resource ID" });
    if (error.code === 11000) return response.status(409).json({ message: "That value is already in use" });
    if (error.name === "MulterError") return response.status(400).json({ message: error.message });
    response.status(error.status || 500).json({ message: error.status ? error.message : "Internal server error" });
}

module.exports = errorHandler;
