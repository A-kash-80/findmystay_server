const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const { testGeminiText } = require("../services/geminiVerificationService");

testGeminiText()
    .then(() => {
        console.log("Text-only Gemini test passed.");
    })
    .catch((error) => {
        if (error.name === "GeminiUnavailableError") {
            console.error("Text-only Gemini test: the configured model is temporarily unavailable (HTTP 503). Run it again later.");
        } else if (error.name === "GeminiTimeoutError") {
            console.error("Text-only Gemini test: the configured model did not respond before the 38-second overall timeout.");
        } else {
            console.error(`Text-only Gemini test failed: ${error.message}`);
        }
        process.exitCode = 1;
    });
