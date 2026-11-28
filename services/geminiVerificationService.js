const identityFields = ["fullName", "dateOfBirth", "address", "documentType", "documentNumber", "expiryDate"];

const identitySchema = {
    type: "object",
    properties: {
        fullName: { type: "string", description: "Clearly visible full name, or an empty string." },
        dateOfBirth: { type: "string", description: "Clearly visible date of birth, or an empty string." },
        address: { type: "string", description: "Clearly visible address, or an empty string." },
        documentType: { type: "string", description: "Visible document type, or an empty string." },
        documentNumber: { type: "string", description: "Clearly visible document number, or an empty string." },
        expiryDate: { type: "string", description: "Clearly visible expiry date, or an empty string." },
    },
    required: identityFields,
    additionalProperties: false,
};

const extractionPrompt = [
    "Read the attached identity document image and extract only information that is clearly visible.",
    "Do not guess, infer, complete, or correct any value.",
    "Return an empty string for a field that is missing, uncertain, obscured, or unreadable.",
    "Preserve date values in the format printed on the document.",
    "Return only the requested JSON object. Do not assess whether the document is genuine or make a verification decision.",
].join(" ");

const maxFieldLengths = {
    fullName: 150,
    dateOfBirth: 40,
    address: 1000,
    documentType: 100,
    documentNumber: 100,
    expiryDate: 40,
};
const retryableHttpStatuses = new Set([500, 502, 503, 504]);
const maxAttempts = 3;
const retryDelaysMs = [2000, 5000];
const maxRetryAfterMs = 10000;
const attemptTimeoutMs = 10000;
const requestTimeoutMs = 38000;

function waitFor(milliseconds, signal) {
    return new Promise((resolve, reject) => {
        if (signal.aborted) return reject(new DOMException("Request timed out", "AbortError"));
        const onAbort = () => {
            clearTimeout(timer);
            signal.removeEventListener("abort", onAbort);
            reject(new DOMException("Request timed out", "AbortError"));
        };
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", onAbort);
            resolve();
        }, milliseconds);
        signal.addEventListener("abort", onAbort, { once: true });
    });
}

function parseStructuredResponse(responseText) {
    if (typeof responseText !== "string" || !responseText.trim()) {
        throw new Error("Gemini returned no text content");
    }

    let jsonText = responseText.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const objectStart = jsonText.indexOf("{");
    const objectEnd = jsonText.lastIndexOf("}");
    if (objectStart >= 0 && objectEnd > objectStart) jsonText = jsonText.slice(objectStart, objectEnd + 1);

    let parsed;
    try {
        parsed = JSON.parse(jsonText);
    } catch {
        throw new Error("Gemini returned invalid structured JSON");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Gemini response must be a JSON object");
    }

    return Object.fromEntries(identityFields.map((field) => {
        const value = parsed[field];
        if (value === undefined || value === null) return [field, ""];
        if (typeof value !== "string") throw new Error(`Gemini returned an invalid value for ${field}`);
        return [field, value.trim().slice(0, maxFieldLengths[field])];
    }));
}

function safeApiErrorMessage(message, apiKey) {
    return String(message || "No error details returned")
        .replaceAll(apiKey, "[REDACTED]")
        .replace(/[\r\n\t]+/g, " ")
        .slice(0, 500);
}

function getGeminiConfig() {
    const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
        console.error("[Gemini] Request could not start: GEMINI_API_KEY is not configured in the server environment.");
        throw new Error("Gemini API key is not configured");
    }
    const model = String(process.env.GEMINI_MODEL || "gemini-3.8-flash").trim();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    return { apiKey, model, endpoint };
}

function getRetryDelay(response, attempt) {
    const retryAfter = response.headers.get("retry-after");
    if (retryAfter) {
        const seconds = Number(retryAfter);
        const retryAt = Date.parse(retryAfter);
        const retryAfterMs = Number.isFinite(seconds) && seconds >= 0
            ? seconds * 1000
            : Number.isFinite(retryAt)
              ? Math.max(0, retryAt - Date.now())
              : 0;
        if (retryAfterMs > 0) return retryAfterMs;
    }
    return retryDelaysMs[attempt - 1] || retryDelaysMs[retryDelaysMs.length - 1];
}

async function sendGenerateContent({ apiKey, endpoint, requestBody, operation }) {
    const overallController = new AbortController();
    const overallTimeout = setTimeout(() => overallController.abort(), requestTimeoutMs);
    let result;
    let payload;
    let saw503 = false;

    try {
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            console.info(`[Gemini] ${operation} attempt: ${attempt}/${maxAttempts}.`);
            result = null;
            payload = null;
            const attemptController = new AbortController();
            const abortAttemptForOverallTimeout = () => attemptController.abort();
            overallController.signal.addEventListener("abort", abortAttemptForOverallTimeout, { once: true });
            const attemptTimeout = setTimeout(() => attemptController.abort(), attemptTimeoutMs);

            try {
                result = await fetch(endpoint, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "x-goog-api-key": apiKey,
                    },
                    body: requestBody,
                    signal: attemptController.signal,
                });
                console.info(`[Gemini] HTTP: ${result.status}; attempt: ${attempt}/${maxAttempts}.`);
                try {
                    payload = await result.json();
                } catch (error) {
                    if (attemptController.signal.aborted) throw error;
                    payload = null;
                }
            } catch (error) {
                if (overallController.signal.aborted) throw error;
                if (attemptController.signal.aborted && error.name === "AbortError") {
                    console.warn(`[Gemini] ${operation} attempt ${attempt}/${maxAttempts} timed out after ${attemptTimeoutMs / 1000} seconds.`);
                    result = null;
                } else {
                    throw error;
                }
            } finally {
                clearTimeout(attemptTimeout);
                overallController.signal.removeEventListener("abort", abortAttemptForOverallTimeout);
            }

            if (!result) {
                if (attempt === maxAttempts) break;
                const delay = retryDelaysMs[attempt - 1];
                console.warn(`[Gemini] Retrying ${operation.toLowerCase()} after attempt timeout in ${delay} ms.`);
                await waitFor(delay, overallController.signal);
                continue;
            }

            if (result.status === 503) saw503 = true;
            if (result.ok || !retryableHttpStatuses.has(result.status) || attempt === maxAttempts) break;

            const delay = getRetryDelay(result, attempt);
            if (delay > maxRetryAfterMs) {
                console.warn(`[Gemini] Retry-After exceeds the ${maxRetryAfterMs} ms retry limit; stopping retries for this response.`);
                break;
            }
            console.warn(`[Gemini] Retrying ${operation.toLowerCase()} after HTTP ${result.status} in ${delay} ms.`);
            await waitFor(delay, overallController.signal);
        }

        if (!result) {
            if (saw503) {
                console.error(`[Gemini] ${operation} unavailable after retries. HTTP: 503 was received; the final attempt timed out.`);
                const error = new Error("Gemini is temporarily unavailable");
                error.name = "GeminiUnavailableError";
                error.status = 503;
                throw error;
            }
            console.error(`[Gemini] ${operation} failed after ${maxAttempts} timed-out attempts.`);
            const error = new Error("Gemini request timed out");
            error.name = "GeminiTimeoutError";
            throw error;
        }

        if (!result.ok) {
            const apiStatus = payload?.error?.status || "UNKNOWN";
            const apiMessage = safeApiErrorMessage(payload?.error?.message, apiKey);
            if (result.status === 503) {
                console.error(`[Gemini] ${operation} unavailable after retries. HTTP: 503; status: ${apiStatus}; error: ${apiMessage}`);
                const error = new Error("Gemini is temporarily unavailable");
                error.name = "GeminiUnavailableError";
                error.status = 503;
                throw error;
            }
            console.error(`[Gemini] ${operation} failed. HTTP: ${result.status}; status: ${apiStatus}; error: ${apiMessage}`);
            const error = new Error(`Gemini request failed with HTTP ${result.status} (${apiStatus})`);
            error.name = "GeminiApiError";
            error.status = result.status;
            throw error;
        }

        return payload;
    } catch (error) {
        if (error.name === "AbortError") {
            if (saw503) {
                console.error(`[Gemini] ${operation} unavailable after retries. HTTP: 503 was received before the ${requestTimeoutMs / 1000}-second overall deadline.`);
                const unavailableError = new Error("Gemini is temporarily unavailable");
                unavailableError.name = "GeminiUnavailableError";
                unavailableError.status = 503;
                throw unavailableError;
            }
            console.error(`[Gemini] ${operation} failed: overall request timed out after ${requestTimeoutMs / 1000} seconds.`);
            const timeoutError = new Error("Gemini request timed out");
            timeoutError.name = "GeminiTimeoutError";
            throw timeoutError;
        }
        throw error;
    } finally {
        clearTimeout(overallTimeout);
    }
}

function readResponseText(payload, operation) {
    const responseText = payload?.candidates?.[0]?.content?.parts
        ?.find((part) => typeof part.text === "string")?.text;
    if (!responseText) {
        const finishReason = payload?.candidates?.[0]?.finishReason || "no candidate text";
        console.error(`[Gemini] ${operation} returned no text content (${finishReason}).`);
        throw new Error("Gemini returned no text content");
    }
    return responseText.trim();
}

async function extractIdentityDetails(imageBuffer, mimeType) {
    const { apiKey, model, endpoint } = getGeminiConfig();
    if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) throw new Error("Identity document image is empty");
    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        throw new Error(`Unsupported Gemini image MIME type: ${mimeType || "missing"}`);
    }

    console.info(`[Gemini] Extraction started. Model: ${model}; MIME: ${mimeType}; size: ${imageBuffer.length} bytes.`);

    try {
        const requestBody = JSON.stringify({
                contents: [{
                    role: "user",
                    parts: [
                        { text: extractionPrompt },
                        { inline_data: { mime_type: mimeType, data: imageBuffer.toString("base64") } },
                    ],
                }],
                generationConfig: {
                    responseMimeType: "application/json",
                    responseJsonSchema: identitySchema,
                    thinkingConfig: { thinkingLevel: "low" },
                },
            });
        const payload = await sendGenerateContent({ apiKey, endpoint, requestBody, operation: "Extraction" });
        const responseText = readResponseText(payload, "Extraction");

        let details;
        try {
            details = parseStructuredResponse(responseText);
        } catch (error) {
            console.error(`[Gemini] Extraction failed while validating response: ${error.message}`);
            throw error;
        }
        console.info("[Gemini] Extraction completed with validated fields.");
        return details;
    } catch (error) {
        if (!new Set(["GeminiApiError", "GeminiUnavailableError", "GeminiTimeoutError"]).has(error.name)
            && !String(error.message).startsWith("Gemini returned")) {
            const causeCode = error.cause?.code || error.cause?.name;
            console.error(`[Gemini] Extraction failed${causeCode ? ` (${causeCode})` : ""}: ${error.message}`);
        }
        throw error;
    }
}

async function testGeminiText() {
    const { apiKey, model, endpoint } = getGeminiConfig();
    console.info(`[Gemini] Text-only test started. Model: ${model}.`);
    const requestBody = JSON.stringify({
        contents: [{ role: "user", parts: [{ text: "Respond with exactly: OK" }] }],
        generationConfig: { thinkingConfig: { thinkingLevel: "low" } },
    });
    const payload = await sendGenerateContent({ apiKey, endpoint, requestBody, operation: "Text-only test" });
    const responseText = readResponseText(payload, "Text-only test");
    if (responseText !== "OK") throw new Error("Gemini text-only test returned an unexpected response");
    console.info("[Gemini] Text-only test completed successfully.");
    return responseText;
}

module.exports = { extractIdentityDetails, parseStructuredResponse, testGeminiText };
