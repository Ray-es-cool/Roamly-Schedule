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
    rankPlaces,
    buildPersonalizedTripNudge,
    inferTripPreferences,
    mergeTripPreferences,
    buildSmartSchedulePlan,
    getMissingTripSetup,
    buildTripSetupQuestion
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
            const summary = [
                ratingText,
                tipsText,
                `It appeared in the search for ${queryText}. Confirm dietary, accessibility, and pricing details with the venue before relying on them.`
            ].filter(Boolean).join(" ").trim();

            enriched.push({
                name: placeName,
                location: address,
                category,
                summary,
                why_it_matches: `It was returned for your search for ${queryText}; the listing does not independently confirm every preference.`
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
    const preferences = scheduleData.preferences || {};
    const goals = tripContext.activityGoals?.length
        ? tripContext.activityGoals
        : (preferences.interests || scheduleData.activityGoals || []);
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

    const dietaryQualifier = Array.isArray(preferences.dietaryNeeds) && preferences.dietaryNeeds.length
        ? `${preferences.dietaryNeeds.join(" ")} `
        : "";
    const accessibilityQualifier = Array.isArray(preferences.accessibilityNeeds) && preferences.accessibilityNeeds.length
        ? `${preferences.accessibilityNeeds.join(" ")} accessible `
        : "";
    const budgetText = String(preferences.budget || "");
    const budgetQualifier = /upscale|luxury|splurge/i.test(budgetText)
        ? "upscale "
        : /mid.range/i.test(budgetText)
            ? "mid-range "
            : /budget|affordable|cheap|low.cost/i.test(budgetText)
                ? "budget-friendly "
                : budgetText
                    ? `${budgetText} `
                    : "";

    searchableGoals.forEach(goal => {
        if (goal === "beach" || goal === "relaxing") queries.push(`${accessibilityQualifier}${budgetQualifier}best beach and relaxed spots`);
        if (goal === "food") queries.push(`${accessibilityQualifier}${budgetQualifier}${dietaryQualifier}restaurants and local food`);
        if (goal === "activity") queries.push(`${accessibilityQualifier}${budgetQualifier}popular activities and tours`);
        if (goal === "nature") queries.push(`${accessibilityQualifier}${budgetQualifier}nature parks and trails`);
        if (goal === "culture") queries.push(`${accessibilityQualifier}${budgetQualifier}culture and museum attractions`);
        if (goal === "shopping") queries.push(`${accessibilityQualifier}${budgetQualifier}shopping mall and retail spots`);
    });

    if (Array.isArray(preferences.mustSeePlaces)) {
        preferences.mustSeePlaces.slice(0, 2).forEach(place => {
            queries.push(`${accessibilityQualifier}${place}`);
        });
    }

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
    const preferenceUpdates = inferTripPreferences(text);
    const effectiveTrip = {
        ...scheduleData,
        preferences: mergeTripPreferences(scheduleData.preferences, preferenceUpdates)
    };
    const activityGoals = tripContext.activityGoals?.length
        ? tripContext.activityGoals
        : (effectiveTrip.preferences.interests || scheduleData.activityGoals || []);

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

    if (Object.keys(preferenceUpdates).length) {
        actions.push({ type: 'SET_PREFERENCES', preferences: preferenceUpdates });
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
        const plan = buildSmartSchedulePlan({
            ...scheduleData,
            activityGoals,
            preferences: effectiveTrip.preferences
        }, Array.isArray(scheduleData.destinations) ? scheduleData.destinations : []);

        if (plan.length) {
            const pace = effectiveTrip.preferences.pace || 'balanced';
            return {
                reply: `I’ve organized ${plan.length} saved stop${plan.length === 1 ? '' : 's'} across your trip dates with a ${pace} pace. I’ve spaced the day out with planned times, and I kept your interests and saved preferences in mind. You can tell me to make the days lighter, fit in more, or move any stop.`,
                actions: [...actions, { type: 'SMART_SCHEDULE', plan }]
            };
        }

        return {
            reply: `I can build that day-by-day plan as soon as I have ${!scheduleData.startDate || !scheduleData.endDate ? 'your trip start and end dates' : 'at least one saved destination'}. Share the missing detail or add a few stops, and I’ll arrange them around your ${effectiveTrip.preferences.pace || 'balanced'} pace${effectiveTrip.preferences.budget ? ` and ${effectiveTrip.preferences.budget} budget` : ''}.`,
            actions
        };
    }

    const explicitPlaceIntent = /\b(add|find|search|show|recommend|suggest|schedule|put|place|explore|visit|plan)\b/.test(lower);
    if (Object.keys(preferenceUpdates).length && !explicitPlaceIntent) {
        return {
            reply: buildPersonalizedTripNudge(effectiveTrip, activityGoals),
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
        lengthText ? `Length: ${lengthText} days` : null,
        scheduleData.preferences?.pace ? `Pace: ${scheduleData.preferences.pace}` : null,
        scheduleData.preferences?.budget ? `Budget: ${scheduleData.preferences.budget}` : null,
        scheduleData.preferences?.accessibilityNeeds?.length ? 'Accessibility needs saved' : null,
        scheduleData.preferences?.dietaryNeeds?.length ? 'Dietary needs saved' : null,
        scheduleData.preferences?.mustSeePlaces?.length ? 'Must-see places saved' : null
    ].filter(Boolean);

    return {
        reply: contextDetails.length || Object.keys(preferenceUpdates).length
            ? buildPersonalizedTripNudge(effectiveTrip, activityGoals)
            : 'I can help you turn a few trip details into a plan that actually fits you. Tell me where you’ll be staying and your dates (or how many days you have), then share what you enjoy—such as beaches, local food, nature, culture, or a relaxed mix. If budget, mobility, dietary needs, or a must-see place should shape the recommendations, include that too; I’ll avoid guessing about details you haven’t shared.',
        actions
    };
}

const ROAMLY_JR_INSTRUCTIONS = `
You are Roamly Jr., the AI travel assistant inside Roamly Schedule.

You control a user's travel plan through structured actions.

You can set the hotel and country, store trip dates, add or remove destinations, add or remove destinations from schedule days, move destinations between days, clear a day or the full schedule, and help build a smart itinerary.

Keep the current trip as persistent memory. Ask for missing stay location, stay length, and trip goals before adding broad destinations. Never claim a live distance or rating unless it came from live research.

Do not search, recommend specific places, or make itinerary changes until both the destination country and exact trip start and end dates are present in CURRENT COMPLETE TRIP DATA or explicitly supplied in the current request. The main purpose of the stay is optional. If the required country or either date is missing, ask for only the missing setup information and return no planning, destination, or research actions.

Make replies feel like a thoughtful travel planner, not a status notification. Use the user's saved trip details and preferences directly, acknowledge what is already planned, and do not ask for information they have already provided. For ordinary replies, give a useful explanation in 3–5 complete sentences: explain what you understood or changed, why it helps their trip, and suggest one practical next step. When trip details are incomplete, ask one focused question and offer a few clear preference examples (pace, interests, budget, accessibility, dietary needs, or must-sees) without making the user answer an overwhelming checklist. When a user gives any of these preferences, return a SET_PREFERENCES action so it is saved to this trip and used in future recommendations and planning. Only store preferences the user explicitly states; use replaceFields to replace a listed preference array and an empty array to clear it when explicitly requested. A preference statement alone is not a request to add a destination or schedule an activity; make plan changes only when the user explicitly asks. Use the user's pace to shape itinerary density and spacing: relaxed means no more than one planned stop per day, balanced means up to two, and packed means up to three. Use budget, dietary, accessibility, and must-see preferences to refine live place searches where possible. Do not claim a place meets an accessibility, dietary, or budget constraint unless the research data verifies it; say when a match cannot be confirmed. Be warm, specific, and honest; do not invent personal preferences, venues, opening hours, ratings, distances, or travel facts.

Reply conversationally and return ONLY valid JSON with this shape:
{"reply":"Your message","actions":[],"research":[],"suggestions":[]}

Supported actions:
SET_HOTEL {"type":"SET_HOTEL","hotel":"Name","country":"Location"}
SET_TRIP_DATES {"type":"SET_TRIP_DATES","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD"}
SET_PREFERENCES {"type":"SET_PREFERENCES","preferences":{"pace":"relaxed|balanced|packed","budget":"budget or amount","accessibilityNeeds":[],"dietaryNeeds":[],"mustSeePlaces":[],"interests":[]},"replaceFields":[]}
ADD_DESTINATION {"type":"ADD_DESTINATION","destination":{"name":"Place","location":"Location","category":"place"}}
REMOVE_DESTINATION {"type":"REMOVE_DESTINATION","name":"Place"}
ADD_TO_DAY {"type":"ADD_TO_DAY","day":"Tuesday","name":"Place"}
REMOVE_FROM_DAY {"type":"REMOVE_FROM_DAY","day":"Tuesday","name":"Place"}
MOVE_DESTINATION {"type":"MOVE_DESTINATION","fromDay":"Monday","toDay":"Tuesday","name":"Place"}
CLEAR_DAY {"type":"CLEAR_DAY","day":"Friday"}
CLEAR_SCHEDULE {"type":"CLEAR_SCHEDULE"}
SMART_SCHEDULE {"type":"SMART_SCHEDULE","plan":[{"name":"Place","date":"YYYY-MM-DD","time":"10:00","category":"place","location":"Location","travelMinutes":20,"reason":"Why it fits"}]}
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
        const preferenceUpdates = inferTripPreferences(message);
        const tripSetup = getMissingTripSetup(scheduleData || {}, tripContext);

        if (tripSetup.missing.length) {
            const actions = [];
            const savedHotel = scheduleData?.hotel || scheduleData?.homePoint?.hotel || '';

            if (tripContext.stayLocation) {
                actions.push({
                    type: 'SET_HOTEL',
                    hotel: tripContext.hotel || savedHotel,
                    country: tripContext.stayLocation
                });
            }
            if (tripSetup.startDate && tripSetup.endDate) {
                actions.push({
                    type: 'SET_TRIP_DATES',
                    startDate: tripSetup.startDate,
                    endDate: tripSetup.endDate
                });
            }
            if (preferenceUpdates.purpose) {
                actions.push({ type: 'SET_PREFERENCES', preferences: { purpose: preferenceUpdates.purpose } });
            }

            incrementUserDailyMessageCount(normalizedEmail);
            return res.json({
                success: true,
                reply: buildTripSetupQuestion(scheduleData || {}, tripContext),
                actions,
                research: [],
                remainingMessages: Math.max(0, DAILY_MESSAGE_LIMIT - getUserDailyMessageCount(normalizedEmail)),
                dailyLimit: DAILY_MESSAGE_LIMIT
            });
        }

        const followUp = buildFollowUpQuestion({
            hotel: scheduleData?.hotel || tripContext.hotel,
            stayLocation: scheduleData?.country || tripContext.stayLocation,
            stayLengthDays: scheduleData?.stayLengthDays || tripContext.stayLengthDays,
            activityGoals: [...new Set([
                ...(tripContext.activityGoals || []),
                ...(scheduleData?.preferences?.interests || [])
            ])]
        });

        const prompt = `
${ROAMLY_JR_INSTRUCTIONS}

CURRENT COMPLETE TRIP DATA:
${JSON.stringify(scheduleData || {}, null, 2)}

TRIP CONTEXT FOUND IN THE MESSAGE:
${JSON.stringify(tripContext, null, 2)}

TRAVEL PREFERENCES EXPLICITLY FOUND IN THE MESSAGE:
${JSON.stringify(preferenceUpdates, null, 2)}

FOLLOW-UP NEEDED IF MISSING INFO:
${followUp}

USER REQUEST:
${message}
`;

        const liveResearch = await researchPlacesForTrip(message, tripContext, {
            ...(scheduleData || {}),
            preferences: mergeTripPreferences(scheduleData?.preferences, preferenceUpdates)
        });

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

                if (Object.keys(preferenceUpdates).length && !result.actions.some(action => action?.type === 'SET_PREFERENCES')) {
                    result.actions.push({ type: 'SET_PREFERENCES', preferences: preferenceUpdates });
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