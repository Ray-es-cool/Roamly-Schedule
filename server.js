import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import {
    inferTripContext,
    buildFollowUpQuestion,
    assignActivityToDay,
    rankPlaces
} from "./scheduler-logic.js";

dotenv.config({ override: true });

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const tripsFile = path.join(dataDir, "roamly-trips.json");
const usageFile = path.join(dataDir, "roamly-usage.json");
const DAILY_MESSAGE_LIMIT = 25;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

function readTripStore() {
    try {
        const raw = fs.readFileSync(tripsFile, "utf8");
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
        return {};
    }
}

function writeTripStore(store) {
    fs.writeFileSync(tripsFile, JSON.stringify(store, null, 2));
}

function getUserTrips(userId) {
    if (!userId) return [];

    const store = readTripStore();
    const userTrips = Array.isArray(store[String(userId)]) ? store[String(userId)] : [];

    return userTrips.filter(trip => trip && typeof trip === "object");
}

function setUserTrips(userId, trips) {
    if (!userId) return;

    const store = readTripStore();
    const safeTrips = Array.isArray(trips) ? trips.filter(trip => trip && typeof trip === "object") : [];

    store[String(userId)] = safeTrips.map(trip => ({
        ...trip,
        id: String(trip.id || crypto.randomUUID())
    }));

    writeTripStore(store);
}

function readUsageStore() {
    try {
        const raw = fs.readFileSync(usageFile, "utf8");
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
        return {};
    }
}

function writeUsageStore(store) {
    fs.writeFileSync(usageFile, JSON.stringify(store, null, 2));
}

function normalizeEmail(email = "") {
    return String(email || "").trim().toLowerCase();
}

function getCurrentUsageDayKey() {
    return new Date().toISOString().slice(0, 10);
}

function getUserDailyMessageCount(userEmail) {
    const email = normalizeEmail(userEmail);
    if (!email) return 0;

    const store = readUsageStore();
    const dayKey = getCurrentUsageDayKey();
    const userEntries = store[email] && typeof store[email] === "object" ? store[email] : {};
    return Number(userEntries[dayKey] || 0);
}

function incrementUserDailyMessageCount(userEmail) {
    const email = normalizeEmail(userEmail);
    if (!email) return 0;

    const store = readUsageStore();
    const dayKey = getCurrentUsageDayKey();
    const userEntries = store[email] && typeof store[email] === "object" ? store[email] : {};
    const nextCount = Number(userEntries[dayKey] || 0) + 1;
    store[email] = { ...userEntries, [dayKey]: nextCount };
    writeUsageStore(store);
    return nextCount;
}

const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
const foursquareApiKey = process.env.FOURSQUARE_API_KEY?.trim();
const geminiModel = process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash";
const ai = geminiApiKey
    ? new GoogleGenAI({ apiKey: geminiApiKey })
    : null;

async function searchFoursquarePlaces(query, location = "", coordinates = null) {
    if (!foursquareApiKey) {
        return [];
    }

    const queryText = [query, location].filter(Boolean).join(" in ");

    try {
        const params = new URLSearchParams({
            query: query || "popular places",
            limit: "3"
        });

        if (coordinates && Number.isFinite(coordinates.lat) && Number.isFinite(coordinates.lng)) {
            params.set("ll", `${coordinates.lat},${coordinates.lng}`);
        } else {
            params.set("near", location || "nearby");
        }

        const response = await fetch(`https://places-api.foursquare.com/places/search?${params.toString()}`, {
            headers: {
                Accept: "application/json",
                Authorization: `Bearer ${foursquareApiKey}`,
                "X-Places-Api-Version": "2025-06-17"
            }
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error("Foursquare Places lookup failed:", response.status, errorText);
            return [];
        }

        const payload = await response.json();
        const places = Array.isArray(payload.results) ? payload.results : [];
        const enriched = [];

        for (const place of places) {
            const placeId = place.fsq_place_id || place.fsq_id;
            let tipsText = "";

            if (placeId) {
                try {
                    const tipsResponse = await fetch(`https://places-api.foursquare.com/places/${placeId}/tips?limit=2`, {
                        headers: {
                            Accept: "application/json",
                            Authorization: `Bearer ${foursquareApiKey}`,
                            "X-Places-Api-Version": "2025-06-17"
                        }
                    });

                    if (tipsResponse.ok) {
                        const tipsPayload = await tipsResponse.json();
                        const tipTexts = Array.isArray(tipsPayload.results)
                            ? tipsPayload.results
                                .map(item => item.text || item?.snippet?.text)
                                .filter(Boolean)
                                .slice(0, 2)
                            : [];

                        if (tipTexts.length) {
                            tipsText = tipTexts.join(" ");
                        }
                    }
                } catch (tipsError) {
                    console.error("Foursquare tips lookup failed:", tipsError);
                }
            }

            const placeName = place.name || "Destination";
            const address = place.location?.formatted_address || place.location?.address || location || "local area";
            const category = place.categories?.[0]?.name || "place";
            const rating = typeof place.rating === "number" ? place.rating : null;
            const ratingText = rating !== null
                ? `Rated ${rating.toFixed(1)} by travelers.`
                : "Popular local option.";
            const summary = [ratingText, tipsText, `This ${placeName} is well suited for ${queryText}.`].filter(Boolean).join(" ").trim();

            enriched.push({
                name: placeName,
                location: address,
                category,
                summary: summary || `This place is a strong fit for your trip around ${address}.`,
                why_it_matches: `This option matches your ${queryText} goals and fits the travel style you described.`
            });
        }

        return enriched;
    } catch (error) {
        console.error("Foursquare Places API error:", error);
        return [];
    }
}

async function researchPlacesForTrip(message, tripContext = {}, scheduleData = {}) {
    const userText = String(message || "").toLowerCase();
    const goals = tripContext.activityGoals || scheduleData.activityGoals || [];
    const location = tripContext.stayLocation || scheduleData.country || "";
    const userLocation = scheduleData.userLocation || scheduleData.currentLocation || tripContext.userLocation || null;
    const coordinates = userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)
        ? { lat: userLocation.lat, lng: userLocation.lng }
        : null;

    const searchableGoals = goals.length
        ? goals
        : [
            userText.includes("beach") ? "beach" : null,
            userText.includes("food") ? "food" : null,
            userText.includes("museum") ? "museum" : null,
            userText.includes("nature") ? "nature" : null,
            userText.includes("activity") ? "activity" : null,
            userText.includes("mall") || userText.includes("shopping") || userText.includes("store") ? "shopping" : null
        ].filter(Boolean);

    const queries = [];

    if (!searchableGoals.length) {
        if (userText.includes("beach")) queries.push("best beaches");
        if (userText.includes("food")) queries.push("best food spots");
        if (userText.includes("activity")) queries.push("popular activities");
        if (userText.includes("nature")) queries.push("nature trails");
        if (userText.includes("mall") || userText.includes("shopping") || userText.includes("store")) queries.push("nearby shopping mall");
    }

    searchableGoals.forEach(goal => {
        if (goal === "beach" || goal === "relaxing") queries.push("best beach and relaxed spots");
        if (goal === "food" ) queries.push("top restaurants and local food");
        if (goal === "activity") queries.push("popular activities and tours");
        if (goal === "nature") queries.push("nature parks and trails");
        if (goal === "culture") queries.push("culture and museum attractions");
        if (goal === "shopping") queries.push("shopping mall and retail spots");
    });

    const dedupedQueries = [...new Set(queries)].slice(0, 3);

    if (!dedupedQueries.length && !location && !coordinates) {
        return [];
    }

    const results = [];

    for (const query of dedupedQueries.length ? dedupedQueries : ["top attractions"]) {
        const matches = await searchFoursquarePlaces(query, location, coordinates);

        for (const place of matches) {
            results.push({
                name: place.name,
                location: place.location,
                category: place.category,
                summary: place.summary,
                why_it_matches: place.why_it_matches
            });
        }
    }

    return results.slice(0, 3);
}

function buildLocalRoamlyReply(message, scheduleData = {}) {
    const text = String(message || '').trim();
    const lower = text.toLowerCase();
    const tripContext = inferTripContext(text);
    const activityGoals = tripContext.activityGoals?.length
        ? tripContext.activityGoals
        : (Array.isArray(scheduleData.activityGoals) ? scheduleData.activityGoals : []);

    const stayText = tripContext.stayLocation || scheduleData.country || scheduleData.homePoint?.country || '';
    const hotelText = tripContext.hotel || scheduleData.hotel || scheduleData.homePoint?.hotel || '';
    const lengthText = tripContext.stayLengthDays ?? scheduleData.stayLengthDays;
    const actions = [];

    if (tripContext.hotel || tripContext.stayLocation) {
        actions.push({
            type: 'SET_HOTEL',
            hotel: tripContext.hotel || hotelText || 'Your hotel',
            country: tripContext.stayLocation || stayText || 'Your destination'
        });
    }

    const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const requestedDay = dayNames.find(day => lower.includes(day.toLowerCase())) || tripContext.day;

    const clearWhole = /clear\s+(the\s+)?(whole\s+)?schedule|delete\s+(the\s+)?(whole\s+)?schedule/.test(lower);
    const clearDayMatch = lower.match(/clear\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/);
    const moveMatch = lower.match(/move\s+(.+?)\s+from\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+to\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/);
    const removeMatch = lower.match(/remove\s+(.+?)(?:\s+from\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday))?$/);

    if (clearWhole) {
        actions.push({ type: 'CLEAR_SCHEDULE' });
        return { reply: 'I cleared the entire schedule. You can add destinations again whenever you are ready.', actions };
    }

    if (clearDayMatch) {
        const day = clearDayMatch[1][0].toUpperCase() + clearDayMatch[1].slice(1);
        actions.push({ type: 'CLEAR_DAY', day });
        return { reply: `I cleared ${day}. The other schedule days are unchanged.`, actions };
    }

    if (moveMatch) {
        const titleCase = value => value.trim().replace(/\b\w/g, letter => letter.toUpperCase());
        const name = titleCase(moveMatch[1]);
        const fromDay = moveMatch[2][0].toUpperCase() + moveMatch[2].slice(1);
        const toDay = moveMatch[3][0].toUpperCase() + moveMatch[3].slice(1);
        actions.push({ type: 'MOVE_DESTINATION', fromDay, toDay, name });
        return { reply: `I moved ${name} from ${fromDay} to ${toDay}.`, actions };
    }

    if (removeMatch) {
        const name = removeMatch[1].trim();
        const day = removeMatch[2];
        if (day) {
            const safeDay = day[0].toUpperCase() + day.slice(1);
            actions.push({ type: 'REMOVE_FROM_DAY', day: safeDay, name });
            return { reply: `I removed ${name} from ${safeDay}.`, actions };
        }
        actions.push({ type: 'REMOVE_DESTINATION', name });
        return { reply: `I removed ${name} from the trip destinations.`, actions };
    }

    if (/remember|recall|what.*trip|trip.*status|tell me about.*trip/.test(lower)) {
        const hotel = hotelText || 'hotel not set';
        const destination = stayText || 'destination not set';
        const dates = scheduleData.startDate && scheduleData.endDate
            ? ` from ${scheduleData.startDate} to ${scheduleData.endDate}`
            : (lengthText ? ` for ${lengthText} days` : '');
        const destinationCount = Array.isArray(scheduleData.destinations) ? scheduleData.destinations.length : 0;
        return {
            reply: `Your trip memory is ${hotel} in ${destination}${dates}, with ${destinationCount} destination${destinationCount === 1 ? '' : 's'} planned.`,
            actions
        };
    }

    if (/smart plan|build.*itinerary|plan.*trip|organize.*schedule/.test(lower)) {
        return {
            reply: 'I can build a smart plan when your trip dates and destinations are set. Open the Smart Plan button to organize the destinations across your trip window.',
            actions
        };
    }

    if (/beach|relax|food|restaurant|nature|museum|culture|shopping|activity|adventure/.test(lower)) {
        const goalNameMap = {
            beach: 'Beach stop', relaxing: 'Relaxing day', food: 'Food stop', restaurant: 'Food stop',
            nature: 'Nature stop', museum: 'Museum visit', culture: 'Culture stop', shopping: 'Shopping stop',
            activity: 'Activity stop', adventure: 'Adventure stop'
        };
        let goal = 'activity';
        for (const candidate of ['beach', 'relaxing', 'food', 'restaurant', 'nature', 'museum', 'culture', 'shopping', 'activity', 'adventure']) {
            if (lower.includes(candidate)) { goal = candidate === 'restaurant' ? 'food' : candidate === 'museum' ? 'culture' : candidate; break; }
        }
        const chosenName = goalNameMap[goal] || 'Planned stop';
        const category = ['museum', 'culture'].includes(goal) ? 'culture' : goal;

        actions.push({
            type: 'ADD_DESTINATION',
            destination: { name: chosenName, location: stayText || 'Your destination', category }
        });

        const targetDay = requestedDay || 'Monday';
        actions.push({ type: 'ADD_TO_DAY', day: targetDay, name: chosenName });

        return {
            reply: `I added a ${chosenName.toLowerCase()} to ${targetDay}${stayText ? ` for your stay in ${stayText}` : ''}. It is ready in your destinations and schedule.`,
            actions
        };
    }

    if (/show|find|search|nearest|nearby|local/.test(lower)) {
        const topic = lower.includes('mall') || lower.includes('shopping') ? 'shopping areas'
            : lower.includes('food') || lower.includes('restaurant') ? 'local food spots'
            : lower.includes('beach') ? 'beaches'
            : lower.includes('museum') || lower.includes('culture') ? 'cultural attractions'
            : 'nearby attractions';
        return {
            reply: `I am checking for ${topic}${stayText ? ` near ${stayText}` : ' near your trip location'}. Add the destinations you like to your schedule, or tell me a specific day for each stop.`,
            actions
        };
    }

    if (/help|what can you do|how does/.test(lower)) {
        return {
            reply: 'I can update your hotel and trip dates, add or remove destinations, place plans on specific weekdays, move stops, clear a day or the whole schedule, and open Google Maps. Tell me the destination and what you want to do.',
            actions
        };
    }

    const contextDetails = [
        stayText ? `Destination: ${stayText}` : null,
        hotelText ? `Home base: ${hotelText}` : null,
        lengthText ? `Length: ${lengthText} days` : null
    ].filter(Boolean);

    return {
        reply: contextDetails.length
            ? `Your current trip context is saved — ${contextDetails.join('; ')}. What should I change or add next?`
            : 'Tell me where you are staying, how many days you will be there, and the kind of trip you want.',
        actions
    };
}

const ROAMLY_JR_INSTRUCTIONS = `
You are Roamly Jr., the AI travel assistant inside Roamly Schedule.

You control a user's travel plan through structured actions.

You can set the hotel and country, store trip dates, add or remove destinations, add or remove destinations from schedule days, move destinations between days, clear a day or the full schedule, and help build a smart itinerary.

Keep the current trip as persistent memory. Ask for missing stay location, stay length, and trip goals before adding broad destinations. Never claim a live distance or rating unless it came from live research.

Reply conversationally and return ONLY valid JSON with this shape:
{"reply":"Your message","actions":[],"research":[],"suggestions":[]}

Supported actions:
SET_HOTEL {"type":"SET_HOTEL","hotel":"Name","country":"Location"}
ADD_DESTINATION {"type":"ADD_DESTINATION","destination":{"name":"Place","location":"Location","category":"place"}}
REMOVE_DESTINATION {"type":"REMOVE_DESTINATION","name":"Place"}
ADD_TO_DAY {"type":"ADD_TO_DAY","day":"Tuesday","name":"Place"}
REMOVE_FROM_DAY {"type":"REMOVE_FROM_DAY","day":"Tuesday","name":"Place"}
MOVE_DESTINATION {"type":"MOVE_DESTINATION","fromDay":"Monday","toDay":"Tuesday","name":"Place"}
CLEAR_DAY {"type":"CLEAR_DAY","day":"Friday"}
CLEAR_SCHEDULE {"type":"CLEAR_SCHEDULE"}
`;


// ==========================================
// GEMINI REQUEST WITH RETRIES
// ==========================================

async function askGemini(prompt) {
    if (!ai) {
        return {
            text: JSON.stringify(buildLocalRoamlyReply(prompt, {}), null, 2)
        };
    }

    const MAX_ATTEMPTS = 3;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
            console.log(
                `Roamly Jr. → Gemini request (${attempt}/${MAX_ATTEMPTS})`
            );

            const response = await ai.models.generateContent({
                model: geminiModel,
                contents: prompt
            });

            return response;

        } catch (error) {
            console.error(
                `Gemini attempt ${attempt} failed:`,
                error.message || error
            );

            const status = error.status || error.code;

            const retryable =
                status === 429 ||
                status === 500 ||
                status === 502 ||
                status === 503 ||
                status === 504;

            if (!retryable || attempt === MAX_ATTEMPTS) {
                throw error;
            }

            const waitTime = attempt * 2000;

            console.log(
                `Retrying Gemini in ${waitTime / 1000} seconds...`
            );

            await new Promise(resolve =>
                setTimeout(resolve, waitTime)
            );
        }
    }
}


// ==========================================
// WEBSITE
// ==========================================

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/api/auth/config", (req, res) => {
    res.json({
        success: true,
        googleClientId: process.env.GOOGLE_CLIENT_ID || null
    });
});

app.get("/api/trips", (req, res) => {
    const userId = String(req.query.userId || "").trim();

    if (!userId) {
        return res.status(400).json({ success: false, error: "Missing userId" });
    }

    res.json({ success: true, trips: getUserTrips(userId) });
});

app.post("/api/trips", (req, res) => {
    const userId = String(req.body?.userId || "").trim();
    const trips = Array.isArray(req.body?.trips) ? req.body.trips : [];

    if (!userId) {
        return res.status(400).json({ success: false, error: "Missing userId" });
    }

    setUserTrips(userId, trips);
    res.json({ success: true, trips: getUserTrips(userId) });
});

app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        service: "Roamly Schedule",
        geminiConfigured: Boolean(geminiApiKey),
        foursquareConfigured: Boolean(foursquareApiKey),
        googleAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID?.trim())
    });
});


// ==========================================
// ROAMLY JR.
// ==========================================

app.post("/api/roamly-jr", async (req, res) => {
    try {
        const { message, scheduleData, userEmail } = req.body;
        const normalizedEmail = normalizeEmail(userEmail);

        if (!normalizedEmail) {
            return res.status(401).json({
                success: false,
                error: "To use Roamly Schedule, you need to log in first."
            });
        }

        const currentUsage = getUserDailyMessageCount(normalizedEmail);
        if (currentUsage >= DAILY_MESSAGE_LIMIT) {
            return res.status(429).json({
                success: false,
                error: `You have reached your daily message limit of ${DAILY_MESSAGE_LIMIT} messages. Please try again tomorrow.`
            });
        }

        if (!message || !message.trim()) {
            return res.status(400).json({
                success: false,
                error: "Please enter a message."
            });
        }

        const tripContext = inferTripContext(message);
        const followUp = buildFollowUpQuestion({
            hotel: scheduleData?.hotel || tripContext.hotel,
            stayLocation: scheduleData?.country || tripContext.stayLocation,
            stayLengthDays: scheduleData?.stayLengthDays || tripContext.stayLengthDays,
            activityGoals: tripContext.activityGoals
        });

        const prompt = `
${ROAMLY_JR_INSTRUCTIONS}

CURRENT COMPLETE TRIP DATA:
${JSON.stringify(scheduleData || {}, null, 2)}

TRIP CONTEXT FOUND IN THE MESSAGE:
${JSON.stringify(tripContext, null, 2)}

FOLLOW-UP NEEDED IF MISSING INFO:
${followUp}

USER REQUEST:
${message}
`;

        const liveResearch = await researchPlacesForTrip(message, tripContext, scheduleData || {});

        let result;

        if (!ai) {
            result = buildLocalRoamlyReply(message, scheduleData || {});
        } else {
            try {
                const response = await askGemini(prompt);
                let rawText = (response?.text || "").trim();

                rawText = rawText
                    .replace(/^```json\s*/i, "")
                    .replace(/^```\s*/i, "")
                    .replace(/\s*```$/i, "")
                    .trim();

                result = JSON.parse(rawText);

                if (!result.reply) {
                    result.reply = "I'm ready to help with your trip.";
                }

                if (!Array.isArray(result.actions)) {
                    result.actions = [];
                }
            } catch (geminiError) {
                console.error("Gemini unavailable; using local Roamly fallback:", geminiError.message || geminiError);
                result = buildLocalRoamlyReply(message, scheduleData || {});
            }
        }

        const research = Array.isArray(result.research) && result.research.length
            ? result.research
            : liveResearch;

        incrementUserDailyMessageCount(normalizedEmail);

        res.json({
            success: true,
            reply: result.reply,
            actions: Array.isArray(result.actions) ? result.actions : [],
            research,
            remainingMessages: Math.max(0, DAILY_MESSAGE_LIMIT - getUserDailyMessageCount(normalizedEmail)),
            dailyLimit: DAILY_MESSAGE_LIMIT
        });

    } catch (error) {
        console.error("\n========== ROAMLY JR ERROR ==========");
        console.error(error);
        console.error("=====================================\n");

        const status = error.status || error.code;

        if (status === 503 || status === 502 || status === 504) {
            return res.status(503).json({
                success: false,
                error: "Gemini is temporarily busy. Please try again in a moment."
            });
        }

        if (status === 429) {
            return res.status(429).json({
                success: false,
                error: "Roamly Jr. is temporarily unavailable. Please try again in a moment."
            });
        }

        if (status === 401 || status === 403) {
            return res.status(500).json({
                success: false,
                error: "Roamly Jr. could not authenticate with Gemini."
            });
        }

        if (status === 404) {
            return res.status(500).json({
                success: false,
                error: "The configured Gemini model is unavailable."
            });
        }

        res.status(500).json({
            success: false,
            error: "Roamly Jr. encountered an unexpected error."
        });
    }
});


// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, "0.0.0.0", () => {
    console.log("");
    console.log("======================================");
    console.log("       ROAMLY SCHEDULE");
    console.log("       Roamly Jr. AI READY");
    console.log("======================================");
    console.log(`Website: http://localhost:${PORT}`);
    console.log("======================================");
    console.log("");
});