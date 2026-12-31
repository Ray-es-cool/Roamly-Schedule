import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import {
    inferTripContext,
    inferTripContextFromHistory,
    buildFollowUpQuestion,
    assignActivityToDay,
    rankPlaces,
    buildPersonalizedTripNudge,
    inferTripPreferences,
    mergeTripPreferences,
    buildSmartSchedulePlan,
    buildRequestedTripPlan,
    getMissingTripSetup,
    buildTripSetupQuestion,
    normalizeAssistantActions,
    getMatchingDatesForDayName,
    isPlaceDiscoveryRequest,
    buildPlaceSearchQueries,
    isTripPlanningRequest,
    inferUpcomingNewYearDates,
    filterAlreadySavedPlaces,
    buildPlaceDiscoveryReply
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
            limit: "5"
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
    const hotel = tripContext.hotel || scheduleData.hotel || scheduleData.homePoint?.hotel || "";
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

    const queries = buildPlaceSearchQueries(message, {
        goals: searchableGoals,
        location,
        hotel,
        preferences
    });

    if (!queries.length && !searchableGoals.length) {
        if (userText.includes("beach")) queries.push("best beaches");
        if (userText.includes("food")) queries.push("best food spots");
        if (userText.includes("restaurant") || userText.includes("dining") || userText.includes("eat")) queries.push("restaurants and local cuisine");
        if (userText.includes("activity")) queries.push("popular activities");
        if (userText.includes("nature")) queries.push("nature trails");
        if (userText.includes("mall") || userText.includes("shopping") || userText.includes("store")) queries.push("nearby shopping mall");
    }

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

    const dedupedQueries = [...new Set(queries)].slice(0, 5);

    if (!dedupedQueries.length && !location && !coordinates) {
        return [];
    }

    const results = [];
    const previouslySuggested = new Set([
        ...(Array.isArray(scheduleData.destinations) ? scheduleData.destinations : []).map(place => place?.name),
        ...(Array.isArray(scheduleData.chatHistory) ? scheduleData.chatHistory : [])
            .flatMap(entry => Array.isArray(entry?.research) ? entry.research.map(place => place?.name) : [])
    ].map(name => String(name || '').trim().toLocaleLowerCase()).filter(Boolean));

    for (const query of dedupedQueries.length ? dedupedQueries : ["top attractions"]) {
        const matches = await searchFoursquarePlaces(query, location, coordinates);

        for (const place of matches) {
            const normalizedName = String(place.name || '').trim().toLocaleLowerCase();
            if (!normalizedName || previouslySuggested.has(normalizedName)) continue;
            previouslySuggested.add(normalizedName);
            results.push({
                name: place.name,
                location: place.location,
                category: place.category,
                summary: place.summary,
                why_it_matches: place.why_it_matches
            });
        }
    }

    return results.slice(0, 8);
}
function buildLocalRoamlyReply(message, scheduleData = {}) {
    const text = String(message || '').trim();
    const lower = text.toLowerCase();
    const previousReplies = (Array.isArray(scheduleData.chatHistory) ? scheduleData.chatHistory : [])
        .filter(entry => entry?.type === 'ai')
        .map(entry => entry.text);
    const tripContext = inferTripContext(text);
    const historyContext = inferTripContextFromHistory(scheduleData.chatHistory);
    tripContext.hotel ||= historyContext.hotel;
    tripContext.stayLocation ||= historyContext.stayLocation;
    tripContext.stayLengthDays ||= historyContext.stayLengthDays;
    tripContext.activityGoals = tripContext.activityGoals.length
        ? tripContext.activityGoals
        : historyContext.activityGoals;
    tripContext.tripDates ||= historyContext.tripDates;
    const upcomingNewYearDates = inferUpcomingNewYearDates({ ...scheduleData, ...historyContext }, text);
    if (upcomingNewYearDates) {
        tripContext.tripDates = upcomingNewYearDates;
    }
    const preferenceUpdates = inferTripPreferences(text);
    const effectiveTrip = {
        ...scheduleData,
        country: tripContext.stayLocation || scheduleData.country || scheduleData.homePoint?.country || '',
        startDate: tripContext.tripDates?.startDate || scheduleData.startDate || '',
        endDate: tripContext.tripDates?.endDate || scheduleData.endDate || '',
        stayLengthDays: tripContext.stayLengthDays || scheduleData.stayLengthDays,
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

    if (tripContext.tripDates?.startDate && tripContext.tripDates?.endDate) {
        actions.push({
            type: 'SET_TRIP_DATES',
            startDate: tripContext.tripDates.startDate,
            endDate: tripContext.tripDates.endDate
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

    if (isTripPlanningRequest(text)) {
        const plan = buildRequestedTripPlan(text, {
            ...effectiveTrip,
            activityGoals,
            preferences: effectiveTrip.preferences
        }, Array.isArray(scheduleData.destinations) ? scheduleData.destinations : []);

        if (plan.length) {
            const pace = effectiveTrip.preferences.pace || 'balanced';
            return {
                reply: `Your ${plan.length} saved stop${plan.length === 1 ? '' : 's'} are now arranged across the trip at a ${pace} pace. I’ve added them to the schedule; you can ask me to move a stop or make a day lighter.`,
                actions: [...actions, { type: 'SMART_SCHEDULE', plan }]
            };
        }

        const missingSetup = getMissingTripSetup(effectiveTrip).missing;
        if (missingSetup.length) {
            return { reply: buildTripSetupQuestion(effectiveTrip), actions };
        }

        return {
            reply: 'Your dates are set, but there are no saved stops to place yet. Ask me to find food, culture, or outdoor options, and I can add the best matches to your schedule.',
            actions
        };
    }

    const addSpecificPlaceMatch = text.match(/\b(?:add|put|schedule)\s+(?:the\s+)?(.+?)\s+(?:to|on)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})\b/i);
    if (addSpecificPlaceMatch) {
        const placeName = addSpecificPlaceMatch[1].trim().replace(/^(?:a|an)\s+/i, '');
        const requestedDay = addSpecificPlaceMatch[2];
        const matchingDates = /^\d{4}-/.test(requestedDay)
            ? [requestedDay]
            : getMatchingDatesForDayName(requestedDay, scheduleData);

        if (matchingDates.length > 1) {
            return {
                reply: `That weekday comes up more than once during your trip. Which date should I use for ${placeName}?`,
                actions
            };
        }

        if (!matchingDates.length || matchingDates[0] < scheduleData.startDate || matchingDates[0] > scheduleData.endDate) {
            return {
                reply: `I couldn’t match that to a date inside your trip. Your trip runs ${scheduleData.startDate} to ${scheduleData.endDate}; which date in that range should I use?`,
                actions
            };
        }

        const date = matchingDates[0];
        const existing = (Array.isArray(scheduleData.destinations) ? scheduleData.destinations : [])
            .find(destination => destination.name.toLowerCase() === placeName.toLowerCase());
        if (!existing) {
            actions.push({
                type: 'ADD_DESTINATION',
                destination: { name: placeName, location: stayText, category: 'place' }
            });
        }
        actions.push({ type: 'ADD_TO_DAY', date, name: existing?.name || placeName });
        return {
            reply: `Done — I’ve ${existing ? 'added' : 'saved'} ${placeName} for ${date}. It’s now on your trip, and you can give me a time or reminder whenever you’re ready.`,
            actions
        };
    }

    if (/\b(find|search|recommend|suggest|show|nearby|where can i|places to|look up)\b/.test(lower)) {
        return {
            reply: `You’re looking for more than the ${Array.isArray(scheduleData.destinations) ? scheduleData.destinations.length : 0} stop${Array.isArray(scheduleData.destinations) && scheduleData.destinations.length === 1 ? '' : 's'} already saved. I’ll look for additional options in ${stayText || 'your destination'}${activityGoals.length ? ` that fit your interest in ${activityGoals.join(' and ')}` : ''}; I won’t repeat places already on your list.`,
            actions
        };
    }

    const explicitPlaceIntent = /\b(add|find|search|show|recommend|suggest|schedule|put|place|explore|visit|plan)\b/.test(lower);
    if (Object.keys(preferenceUpdates).length && !explicitPlaceIntent) {
        return {
            reply: buildPersonalizedTripNudge(effectiveTrip, activityGoals, previousReplies),
            actions
        };
    }

    if (/\b(?:add|schedule|put)\b/.test(lower) && /\b(?:beach|relax|food|restaurant|nature|museum|culture|shopping|activity|adventure)\b/.test(lower)) {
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
            ? buildPersonalizedTripNudge(effectiveTrip, activityGoals, previousReplies)
            : 'Sure—where are you going, when, and what would you enjoy doing?',
        actions
    };
}

const ROAMLY_JR_INSTRUCTIONS = `
You are Roamly Jr., the AI travel assistant inside Roamly Schedule.

You control a user's travel plan through structured actions.

You can set the hotel and country, store trip dates, add or remove destinations, add or remove destinations from schedule days, move destinations between days, clear a day or the full schedule, and help build a smart itinerary.

Keep the current trip as persistent memory. Ask for missing stay location, stay length, and trip goals before adding broad destinations. Never claim a live distance or rating unless it came from live research.

Do not search, recommend new places, add new destinations, or schedule new activities until both the destination country and exact trip start and end dates are present in CURRENT COMPLETE TRIP DATA or explicitly supplied in the current request. Editing or removing existing trip items, answering questions, and saving preferences are allowed before planning starts. The main purpose of the stay is optional. If required setup is missing for a new plan, ask for only the missing setup information and return no planning, destination-add, or research actions.

Sound like a helpful, natural conversational assistant: answer the latest message directly, be warm and matter-of-fact, and avoid canned greetings, repetitive acknowledgements (especially “Got it”), recapping unchanged trip facts, filler, and generic menus. Vary sentence openings and phrasing across turns; check RECENT CONVERSATION and do not reuse a recent reply template. Usually use 1–2 short sentences. When helpful, proactively suggest one concrete next step tailored to the traveler’s interests (for example, offer to shortlist food spots near their hotel and organize favorites by day); don’t just ask what they want to do. Ask at most one focused question, and never ask for details already provided. For recommendations, return 2–4 distinct candidates in the research array, prioritize saved interests and destination, and exclude places already in CURRENT COMPLETE TRIP DATA. Do not answer a direct request with a generic menu. Treat model-knowledge candidates as unverified; do not invent current venues, hours, ratings, prices, distances, or claim live lookup. Prefer live research when present. If no reliable candidates are available, say so briefly and propose a useful narrower search. When a user gives preferences, return a SET_PREFERENCES action; do not infer unstated facts. A preference statement alone is not a request to add a destination or schedule an activity. Use pace to shape itinerary density: relaxed means at most one stop daily, balanced up to two, packed up to three. For any request to organize, arrange, build, or plan the trip/schedule/itinerary, return a SMART_SCHEDULE action covering the traveler’s saved destinations using exact dates inside the trip window; do not merely say that you will organize it. If the user also asks to find places, include verified researched places in the schedule when possible. Never claim a schedule was updated unless you return the action. If no stops are available, say so and offer to search; do not invent stops. Read RECENT CONVERSATION to resolve follow-ups and recover trip facts, but do not repeat the conversation back to the user. If ambiguous, clarify rather than guess. Manage only the current trip through supported actions; never claim to modify account settings, external bookings, or browser/device controls. Apply budget, dietary, accessibility, and must-see preferences when researching, but do not claim a place meets a constraint unless research verifies it. Be accurate, concise, and honest.

Reply conversationally and return ONLY valid JSON with this shape:
{"reply":"Your message","actions":[],"research":[],"suggestions":[]}

Supported actions:
SET_HOTEL {"type":"SET_HOTEL","hotel":"Name","country":"Location"}
SET_TRIP_DATES {"type":"SET_TRIP_DATES","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD"}
SET_TRIP_NAME {"type":"SET_TRIP_NAME","name":"Trip name"}
SET_PREFERENCES {"type":"SET_PREFERENCES","preferences":{"purpose":"optional reason for stay","pace":"relaxed|balanced|packed","budget":"budget or amount","accessibilityNeeds":[],"dietaryNeeds":[],"mustSeePlaces":[],"interests":[]},"replaceFields":[]}
SET_SCHEDULE_TIME {"type":"SET_SCHEDULE_TIME","date":"YYYY-MM-DD","name":"Place","time":"15:30","reminderMinutes":30,"reason":"Why it fits"}
ADD_DESTINATION {"type":"ADD_DESTINATION","destination":{"name":"Place","location":"Location","category":"place"}}
REMOVE_DESTINATION {"type":"REMOVE_DESTINATION","name":"Place"}
ADD_TO_DAY {"type":"ADD_TO_DAY","date":"YYYY-MM-DD","name":"Place","time":"10:00","reminderMinutes":30,"reason":"Why it fits"}
REMOVE_FROM_DAY {"type":"REMOVE_FROM_DAY","date":"YYYY-MM-DD","name":"Place"}
MOVE_DESTINATION {"type":"MOVE_DESTINATION","fromDate":"YYYY-MM-DD","toDate":"YYYY-MM-DD","name":"Place"}
CLEAR_DAY {"type":"CLEAR_DAY","date":"YYYY-MM-DD"}
CLEAR_SCHEDULE {"type":"CLEAR_SCHEDULE"}
SMART_SCHEDULE {"type":"SMART_SCHEDULE","plan":[{"name":"Place","date":"YYYY-MM-DD","time":"10:00","category":"place","location":"Location","travelMinutes":20,"reason":"Why it fits"}]}

For schedule actions, use an exact ISO date inside the saved trip window. If the traveler only says a weekday and that weekday occurs more than once in the trip, ask which date rather than guessing. Remove a destination from the full trip only when they ask to remove it from the trip; use REMOVE_FROM_DAY to remove one scheduled occurrence.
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
        const historyContext = inferTripContextFromHistory(scheduleData?.chatHistory);
        tripContext.hotel ||= historyContext.hotel;
        tripContext.stayLocation ||= historyContext.stayLocation;
        tripContext.stayLengthDays ||= historyContext.stayLengthDays;
        tripContext.activityGoals = tripContext.activityGoals.length
            ? tripContext.activityGoals
            : historyContext.activityGoals;
        tripContext.tripDates ||= historyContext.tripDates;
        const upcomingNewYearDates = inferUpcomingNewYearDates({ ...(scheduleData || {}), ...historyContext }, message);
        if (upcomingNewYearDates) {
            tripContext.tripDates = upcomingNewYearDates;
        }
        const preferenceUpdates = inferTripPreferences(message);
        if (!Object.keys(preferenceUpdates).length && historyContext.activityGoals.length) {
            preferenceUpdates.interests = historyContext.activityGoals;
        }
        const tripSetup = getMissingTripSetup(scheduleData || {}, tripContext);
        const needsTripSetupForPlanning = isTripPlanningRequest(message)
            || /\b(add|find|search|show|recommend|suggest|schedule|itinerary|nearby|must[- ]see)\b/i.test(message);

        if (tripSetup.missing.length && needsTripSetupForPlanning) {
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

        const { chatHistory = [], ...tripDataForPrompt } = scheduleData || {};
        const prompt = `
${ROAMLY_JR_INSTRUCTIONS}

CURRENT COMPLETE TRIP DATA:
${JSON.stringify(tripDataForPrompt, null, 2)}

RECENT CONVERSATION (oldest to newest):
${JSON.stringify((Array.isArray(chatHistory) ? chatHistory : []).slice(-8).map(entry => ({
    role: entry.type === 'ai' ? 'assistant' : 'user',
    text: String(entry.text || '').slice(0, 700),
    recommendedPlaces: Array.isArray(entry.research)
        ? entry.research.slice(0, 4).map(place => String(place.name || '').slice(0, 100))
        : []
})), null, 2)}

TRIP CONTEXT FOUND IN THE MESSAGE:
${JSON.stringify(tripContext, null, 2)}

TRAVEL PREFERENCES EXPLICITLY FOUND IN THE MESSAGE:
${JSON.stringify(preferenceUpdates, null, 2)}

FOLLOW-UP NEEDED IF MISSING INFO:
${followUp}

USER REQUEST:
${message}
`;

        const isDiscoveryRequest = isPlaceDiscoveryRequest(message);
        const needsStopsForPlan = isTripPlanningRequest(message)
            && !(Array.isArray(scheduleData?.destinations) && scheduleData.destinations.length);
        const liveResearch = isDiscoveryRequest || needsStopsForPlan
            ? await researchPlacesForTrip(message, tripContext, {
                ...(scheduleData || {}),
                preferences: mergeTripPreferences(scheduleData?.preferences, preferenceUpdates)
            })
            : [];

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

        const existingDestinations = Array.isArray(scheduleData?.destinations) ? scheduleData.destinations : [];
        const research = liveResearch.length
            ? filterAlreadySavedPlaces(liveResearch, existingDestinations)
            : filterAlreadySavedPlaces(Array.isArray(result.research) ? result.research.slice(0, 4).map(place => ({
                ...place,
                summary: `${place.summary || 'Suggested based on your trip details.'} ${place.source ? '' : 'AI suggestion — please verify current details before you go.'}`.trim(),
                source: place.source || 'assistant_suggestion'
            })) : [], existingDestinations);

        if (isDiscoveryRequest) {
            result.reply = buildPlaceDiscoveryReply(research, {
                country: tripContext.stayLocation || scheduleData?.country,
                interests: tripContext.activityGoals?.length
                    ? tripContext.activityGoals
                    : scheduleData?.preferences?.interests || [],
                query: message,
                searchConfigured: Boolean(foursquareApiKey),
                previousReplies: (Array.isArray(scheduleData?.chatHistory) ? scheduleData.chatHistory : [])
                    .filter(entry => entry?.type === 'ai')
                    .map(entry => entry.text)
            });
        }

        const planningTrip = {
            ...(scheduleData || {}),
            country: tripSetup.country,
            startDate: tripSetup.startDate,
            endDate: tripSetup.endDate,
            preferences: mergeTripPreferences(scheduleData?.preferences, preferenceUpdates)
        };
        const requestedPlan = isTripPlanningRequest(message)
            ? buildRequestedTripPlan(message, planningTrip, needsStopsForPlan ? liveResearch : [])
            : [];

        if (tripContext.tripDates?.startDate && tripContext.tripDates?.endDate
            && (tripContext.tripDates.startDate !== scheduleData?.startDate
                || tripContext.tripDates.endDate !== scheduleData?.endDate)) {
            result.actions = result.actions.filter(action => action?.type !== 'SET_TRIP_DATES');
            result.actions.unshift({
                type: 'SET_TRIP_DATES',
                startDate: tripContext.tripDates.startDate,
                endDate: tripContext.tripDates.endDate
            });
        }

        if (tripContext.stayLocation && tripContext.stayLocation !== (scheduleData?.country || scheduleData?.homePoint?.country)) {
            result.actions = result.actions.filter(action => action?.type !== 'SET_HOTEL');
            result.actions.unshift({
                type: 'SET_HOTEL',
                hotel: tripContext.hotel || scheduleData?.hotel || scheduleData?.homePoint?.hotel || '',
                country: tripContext.stayLocation
            });
        }

        if (isTripPlanningRequest(message)) {
            result.actions = result.actions.filter(action => action?.type !== 'SMART_SCHEDULE');
            if (requestedPlan.length) {
                result.actions.push({ type: 'SMART_SCHEDULE', plan: requestedPlan });
                const planMessage = `I’ve placed ${requestedPlan.length} stop${requestedPlan.length === 1 ? '' : 's'} into your ${planningTrip.startDate} to ${planningTrip.endDate} schedule.`;
                result.reply = needsStopsForPlan && liveResearch.length
                    ? `I found and scheduled ${requestedPlan.length} verified stop${requestedPlan.length === 1 ? '' : 's'} for your trip. ${planMessage}`
                    : `${planMessage} You can ask me to move a stop, change its time, or adjust the pace.`;
            } else if (!isDiscoveryRequest || !research.length) {
                result.reply = 'I can organize the trip, but there are no saved or verified stops to schedule yet. Ask me to find places that match your interests first.';
            }
        }

        const tripDates = {
            startDate: tripSetup.startDate || scheduleData?.startDate || '',
            endDate: tripSetup.endDate || scheduleData?.endDate || ''
        };
        const isTripDate = date => Boolean(
            date && tripDates.startDate && tripDates.endDate &&
            date >= tripDates.startDate && date <= tripDates.endDate
        );
        const actions = normalizeAssistantActions(result.actions).flatMap(action => {
            if (action.type === 'SMART_SCHEDULE') {
                const plan = action.plan.filter(item => isTripDate(item.date));
                return plan.length ? [{ ...action, plan }] : [];
            }
            if (['ADD_TO_DAY', 'SET_SCHEDULE_TIME'].includes(action.type) && !isTripDate(action.date)) return [];
            if (action.type === 'MOVE_DESTINATION' && (!isTripDate(action.fromDate) || !isTripDate(action.toDate))) return [];
            return [action];
        });

        incrementUserDailyMessageCount(normalizedEmail);

        res.json({
            success: true,
            reply: result.reply,
            actions,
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