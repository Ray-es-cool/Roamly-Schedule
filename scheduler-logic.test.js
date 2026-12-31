import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  inferTripContext,
  inferTripContextFromHistory,
  inferTripPreferences,
  mergeTripPreferences,
  normalizeTripPreferences,
  getMissingTripSetup,
  buildTripSetupQuestion,
  normalizeAssistantActions,
  isPlaceDiscoveryRequest,
  isTripPlanningRequest,
  buildRequestedTripPlan,
  inferUpcomingNewYearDates,
  buildPlaceSearchQueries,
  filterAlreadySavedPlaces,
  buildPlaceDiscoveryReply,
  assignActivityToDay,
  rankPlaces,
  buildFollowUpQuestion,
  buildSmartSchedulePlan,
  summarizeTripMemory,
  resolveTripDayKey,
  getMatchingDatesForDayName,
  buildGoogleMapsUrl,
  buildDepartureReminder,
  buildTripManagementPrompt,
  buildPersonalizedTripNudge,
  normalizeScheduleEntry,
  buildTimeAwareDaySummary,
  buildRoamlyJrWelcomeSequence,
  buildTripCreatedGuidance
} from './scheduler-logic.js';

test('inferTripContext captures stay, duration, and activity goals', () => {
  const result = inferTripContext(
    'I am staying at the Marriott in Oahu for 5 days and I want a relaxing trip with beaches.'
  );

  assert.equal(result.hotel, 'Marriott');
  assert.equal(result.stayLocation, 'Oahu');
  assert.equal(result.stayLengthDays, 5);
  assert.deepEqual(result.activityGoals, ['relaxing', 'beach']);
});

test('inferTripContext reads spoken New Year dates without mistaking them for a destination', () => {
  const result = inferTripContext(
    'I will be staying there for five days starting in January first to January sixth in the new year.',
    new Date('2026-12-31T12:00:00Z')
  );

  assert.equal(result.stayLocation, '');
  assert.equal(result.stayLengthDays, 5);
  assert.equal(result.tripDates.startDate, '2027-01-01');
  assert.equal(result.tripDates.endDate, '2027-01-06');
});

test('inferTripContext assigns yearless January dates to the upcoming New Year', () => {
  const result = inferTripContext(
    'from January 1st to January 6th',
    new Date('2026-12-31T12:00:00Z')
  );

  assert.deepEqual(result.tripDates, { startDate: '2027-01-01', endDate: '2027-01-06' });
});

test('inferTripContext rolls a yearless December-to-January trip into the next year', () => {
  const result = inferTripContext(
    'from December 30 to January 2',
    new Date('2026-06-01T12:00:00Z')
  );

  assert.deepEqual(result.tripDates, { startDate: '2026-12-30', endDate: '2027-01-02' });
});

test('inferTripContext understands month-year-day wording and relative next month', () => {
  const explicit = inferTripContext(
    'I will be staying from dec 2027 5 to dec 2027 7',
    new Date('2026-12-31T12:00:00Z')
  );
  const relative = inferTripContext(
    'I will be staying from the 5th of the next month to the 6',
    new Date('2026-12-31T12:00:00Z')
  );

  assert.deepEqual(explicit.tripDates, { startDate: '2027-12-05', endDate: '2027-12-07' });
  assert.deepEqual(relative.tripDates, { startDate: '2027-01-05', endDate: '2027-01-06' });
});

test('inferTripContextFromHistory recovers the latest dates and interests while retaining earlier hotel details', () => {
  const context = inferTripContextFromHistory([
    { type: 'user', text: 'I will be staying at the Marriott Hotel in Guyana from the 5th of the next month to the 6' },
    { type: 'ai', text: 'I have updated your trip.' },
    { type: 'user', text: 'I love trying local food and restaurants.' },
    { type: 'user', text: 'scrap that; I will be staying from dec 2027 5 to dec 2027 7' }
  ], new Date('2026-12-31T12:00:00Z'));

  assert.equal(context.hotel, 'Marriott Hotel');
  assert.equal(context.stayLocation, 'Guyana');
  assert.deepEqual(context.tripDates, { startDate: '2027-12-05', endDate: '2027-12-07' });
  assert.deepEqual(context.activityGoals, ['food']);
});

test('New Year requests advance stale January trip dates to the upcoming year', () => {
  const dates = inferUpcomingNewYearDates({
    startDate: '2026-01-01',
    endDate: '2026-01-06'
  }, 'organize my trip for the new year', new Date('2026-12-31T12:00:00Z'));

  assert.deepEqual(dates, { startDate: '2027-01-01', endDate: '2027-01-06' });
});

test('assignActivityToDay moves relaxing activities onto Tuesday', () => {
  const schedule = {
    Monday: [],
    Tuesday: [],
    Wednesday: [],
    Thursday: [],
    Friday: [],
    Saturday: [],
    Sunday: []
  };

  const result = assignActivityToDay(schedule, 'Tuesday', ['relaxing', 'beach']);

  assert.ok(result.Tuesday.includes('Relaxing day'));
  assert.ok(result.Tuesday.includes('Beach time'));
});

test('rankPlaces prefers closer walk times when rating is close', () => {
  const ranked = rankPlaces([
    { name: 'Marriott Hotel', rating: 4.9, walkMinutes: 25, driveMinutes: 18 },
    { name: 'Okinawa Hotel', rating: 4.4, walkMinutes: 2, driveMinutes: 7 },
    { name: 'Beachview Lodge', rating: 4.6, walkMinutes: 10, driveMinutes: 5 }
  ], 'relaxing');

  assert.equal(ranked[0].name, 'Okinawa Hotel');
  assert.equal(ranked[1].name, 'Beachview Lodge');
});

test('inferTripContext captures trip dates for a specific trip window', () => {
  const result = inferTripContext(
    'I will be staying at the Marriott Hotel in Guyana from January 10 2026 to January 17 2026.'
  );

  assert.equal(result.hotel, 'Marriott Hotel');
  assert.equal(result.stayLocation, 'Guyana');
  assert.equal(result.tripDates.startDate, '2026-01-10');
  assert.equal(result.tripDates.endDate, '2026-01-17');
  assert.equal(result.stayLengthDays, 8);
});

test('inferTripContext captures direct country and common same-month date ranges', () => {
  const result = inferTripContext('I will be in Curaçao from December 5–7, 2027.');

  assert.equal(result.stayLocation, 'Curaçao');
  assert.equal(result.tripDates.startDate, '2027-12-05');
  assert.equal(result.tripDates.endDate, '2027-12-07');
});

test('trip setup requires country and both valid dates but not an optional purpose', () => {
  const missing = getMissingTripSetup({ country: 'Curaçao', startDate: '2027-12-05' });
  const complete = getMissingTripSetup({
    country: 'Curaçao',
    startDate: '2027-12-05',
    endDate: '2027-12-07'
  });

  assert.deepEqual(missing.missing, ['dates']);
  assert.deepEqual(complete.missing, []);
  assert.deepEqual(getMissingTripSetup({ country: 'Curaçao', startDate: '2027-12-09', endDate: '2027-12-07' }).missing, ['dates']);
});

test('trip setup question asks for the missing basics and marks purpose as optional', () => {
  const question = buildTripSetupQuestion({ country: 'Curaçao' });

  assert.match(question, /arrival and departure dates/i);
  assert.match(question, /optional/i);
  assert.doesNotMatch(question, /which country/i);
});

test('inferTripContext recognizes local shopping requests near the user', () => {
  const result = inferTripContext('Can you show me the nearest mall from my current location?');

  assert.ok(result.activityGoals.includes('shopping'));
});

test('inferTripContext extracts common conversational food interests', () => {
  const result = inferTripContext('I love trying local breakfast and coffee spots.');

  assert.ok(result.activityGoals.includes('food'));

  const restaurants = inferTripContext('I want to try local food and restaurants.');
  assert.ok(restaurants.activityGoals.includes('food'));
  assert.ok(!restaurants.activityGoals.includes('relaxing'));
});

test('normalizeAssistantActions validates and constrains supported site operations', () => {
  const actions = normalizeAssistantActions([
    { type: 'SET_TRIP_NAME', name: '  Curaçao Escape  ' },
    { type: 'SET_TRIP_DATES', startDate: '2027-12-05', endDate: '2027-12-07' },
    { type: 'ADD_TO_DAY', day: '2027-12-06', name: 'Beach', time: '9:30 AM', reminderMinutes: 45 },
    { type: 'SET_SCHEDULE_TIME', date: 'not-a-date', name: 'Beach', time: '25:80' },
    { type: 'RUN_ARBITRARY_CODE', value: 'not allowed' },
    { type: 'CLEAR_SCHEDULE' }
  ]);

  assert.deepEqual(actions.map(action => action.type), [
    'SET_TRIP_NAME',
    'SET_TRIP_DATES',
    'ADD_TO_DAY',
    'CLEAR_SCHEDULE'
  ]);
  assert.equal(actions[0].name, 'Curaçao Escape');
  assert.equal(actions[2].date, '2027-12-06');
  assert.equal(actions[2].time, '09:30');
  assert.equal(actions[2].reminderMinutes, 45);
});

test('place discovery intent recognizes requests for additional stops', () => {
  assert.equal(isPlaceDiscoveryRequest('Can you suggest any more stops?'), true);
  assert.equal(isPlaceDiscoveryRequest('What is in my schedule?'), false);
});

test('restaurant searches try several cuisine-aware queries instead of repeating one generic search', () => {
  const queries = buildPlaceSearchQueries('Can you suggest restaurants?', {
    goals: ['food'],
    location: 'Guyana',
    hotel: 'Marriott Hotel',
    preferences: { dietaryNeeds: ['vegetarian'], budget: 'budget-friendly' }
  });

  assert.equal(queries.length, 3);
  assert.match(queries[0], /vegetarian.*budget-friendly.*restaurants/i);
  assert.match(queries[1], /Guyanese/i);
  assert.match(queries[2], /cafes.*Marriott Hotel/i);
  assert.equal(new Set(queries).size, queries.length);
});

test('trip planning intent recognizes conversational organize requests', () => {
  assert.equal(isTripPlanningRequest('Can you organize my trip?'), true);
  assert.equal(isTripPlanningRequest('Plan a trip for the New Year'), true);
  assert.equal(isTripPlanningRequest('Find some restaurants'), false);
});

test('requested trip plan schedules saved and researched stops within the trip window', () => {
  const plan = buildRequestedTripPlan('Organize my trip', {
    country: 'Guyana',
    startDate: '2027-01-01',
    endDate: '2027-01-03',
    preferences: { pace: 'balanced', interests: ['food'] },
    destinations: [{ name: 'Saved Market', category: 'food', location: 'Georgetown' }]
  }, [
    { name: 'Verified Cafe', category: 'food', location: 'Georgetown' },
    { name: 'Saved Market', category: 'food', location: 'Georgetown' }
  ]);

  assert.deepEqual(plan.map(item => item.name).sort(), ['Saved Market', 'Verified Cafe']);
  assert.ok(plan.every(item => item.date >= '2027-01-01' && item.date <= '2027-01-03'));
  assert.deepEqual(buildRequestedTripPlan('Organize my trip', {
    country: 'Guyana', startDate: '2027-01-01', endDate: '2027-01-03', destinations: []
  }), []);
});

test('place recommendations exclude existing and duplicate stops', () => {
  const places = filterAlreadySavedPlaces([
    { name: 'Old Town Market' },
    { name: 'Blue Bay Beach' },
    { name: 'blue bay beach' },
    { name: '' }
  ], [{ name: 'old town market' }]);

  assert.deepEqual(places.map(place => place.name), ['Blue Bay Beach']);
});

test('place discovery reply names options and offers to organize favorites', () => {
  const reply = buildPlaceDiscoveryReply([
    { name: 'Harbor Cafe' },
    { name: 'Garden Walk' }
  ], { country: 'Guyana', interests: ['food'] });

  assert.match(reply, /found|options|possibilities/i);
  assert.match(reply, /Guyana/i);
  assert.match(reply, /Harbor Cafe and Garden Walk/i);
  assert.match(reply, /organize|schedule|add/i);
});

test('empty restaurant search suggests useful ways to refine the search', () => {
  const reply = buildPlaceDiscoveryReply([], {
    country: 'Guyana',
    query: 'Can you find restaurants?',
    previousReplies: ['No dependable matches came back in Guyana this time. Want me to narrow it to Guyanese cooking, cafes near your hotel, or a neighborhood you want to explore?']
  });

  assert.match(reply, /Guyanese cooking|cafes near your hotel/i);
  assert.match(reply, /won’t make up|verified|reliable/i);
  assert.doesNotMatch(reply, /beaches, or museums/i);
});

test('repeated empty restaurant searches do not return the same canned reply', () => {
  const context = {
    country: 'Guyana',
    query: 'suggest restaurants in Guyana',
    searchConfigured: true
  };
  const first = buildPlaceDiscoveryReply([], context);
  const second = buildPlaceDiscoveryReply([], { ...context, previousReplies: [first] });
  const repeated = buildPlaceDiscoveryReply([], {
    ...context,
    previousReplies: Array(6).fill(first)
  });

  assert.notEqual(second, first);
  assert.notEqual(repeated, first);
  assert.match(first, /restaurant|search/i);
  assert.doesNotMatch(first, /beaches, cultural spots/i);
});

test('restaurant search says when live listings are not configured', () => {
  const reply = buildPlaceDiscoveryReply([], {
    country: 'Guyana',
    query: 'find restaurants',
    searchConfigured: false
  });

  assert.match(reply, /live restaurant search isn’t connected|live places service is unavailable|current restaurant listings/i);
  assert.match(reply, /Guyana/i);
});

test('inferTripPreferences captures explicit trip pace, budget, access, diet, and must-sees', () => {
  const preferences = inferTripPreferences(
    'I want a relaxed, budget-friendly trip, wheelchair access, vegan meals, and must-see the Blue Lagoon.'
  );

  assert.equal(preferences.pace, 'relaxed');
  assert.equal(preferences.budget, 'budget-conscious');
  assert.deepEqual(preferences.accessibilityNeeds, ['wheelchair access']);
  assert.deepEqual(preferences.dietaryNeeds, ['vegan']);
  assert.deepEqual(preferences.mustSeePlaces, ['the Blue Lagoon']);
});

test('inferTripPreferences preserves an explicit spending limit', () => {
  const preferences = inferTripPreferences('My budget is $120 per day and I prefer a balanced pace.');

  assert.equal(preferences.budget, '$120 per day');
  assert.equal(preferences.pace, 'balanced');
});

test('inferTripPreferences captures an explicitly stated main purpose', () => {
  const preferences = inferTripPreferences('My main reason for my stay is visiting family.');

  assert.equal(preferences.purpose, 'visiting family');
});

test('mergeTripPreferences preserves existing fields and honors explicit clears', () => {
  const merged = mergeTripPreferences({
    pace: 'relaxed',
    dietaryNeeds: ['vegan'],
    mustSeePlaces: ['Blue Lagoon']
  }, {
    budget: 'budget-conscious',
    dietaryNeeds: []
  });

  assert.equal(merged.pace, 'relaxed');
  assert.equal(merged.budget, 'budget-conscious');
  assert.deepEqual(merged.dietaryNeeds, []);
  assert.deepEqual(merged.mustSeePlaces, ['Blue Lagoon']);
  assert.deepEqual(normalizeTripPreferences(null).accessibilityNeeds, []);
});

test('buildFollowUpQuestion asks for stay and trip goals when missing context', () => {
  const question = buildFollowUpQuestion({});

  assert.match(question, /where.*staying|how long.*staying|what.*want.*do/i);
});

test('buildFollowUpQuestion does not assume interests after trip setup is complete', () => {
  const question = buildFollowUpQuestion({
    hotel: 'Baba',
    stayLocation: 'Guyana',
    stayLengthDays: 5,
    activityGoals: ['culture']
  });

  assert.equal(question, 'What would you like to do next?');
  assert.doesNotMatch(question, /beach/i);
});

test('buildSmartSchedulePlan picks the best dates inside the trip window', () => {
  const plan = buildSmartSchedulePlan(
    {
      startDate: '2026-01-10',
      endDate: '2026-01-17',
      activityGoals: ['beach', 'relaxing']
    },
    [
      { name: 'Coconut Beach', category: 'beach', travelMinutes: 20 },
      { name: 'Rainforest Walk', category: 'nature', travelMinutes: 35 },
      { name: 'Downtown Food Market', category: 'food', travelMinutes: 15 }
    ]
  );

  assert.deepEqual(plan.map(item => item.name).sort(), ['Coconut Beach', 'Downtown Food Market', 'Rainforest Walk']);
  assert.ok(plan.every(item => item.date >= '2026-01-10' && item.date <= '2026-01-17'));
  assert.ok(plan.some(item => item.reason && item.reason.toLowerCase().includes('travel')));
});

test('buildSmartSchedulePlan respects relaxed and packed trip pacing', () => {
  const destinations = [
    { name: 'Beach', category: 'beach' },
    { name: 'Market', category: 'food' },
    { name: 'Garden', category: 'nature' },
    { name: 'Museum', category: 'culture' }
  ];
  const trip = { startDate: '2026-01-10', endDate: '2026-01-10' };

  const relaxed = buildSmartSchedulePlan({ ...trip, preferences: { pace: 'relaxed' } }, destinations);
  const packed = buildSmartSchedulePlan({ ...trip, preferences: { pace: 'packed' } }, destinations);

  assert.equal(relaxed.length, 1);
  assert.equal(packed.length, 3);
  assert.deepEqual(packed.map(item => item.time), ['10:00', '14:00', '16:00']);
});

test('summarizeTripMemory keeps a compact recall snapshot', () => {
  const summary = summarizeTripMemory([
    { text: 'Marriott in Guyana from Jan 10 to Jan 17', type: 'trip' },
    { text: 'Relaxing beach trip', type: 'goal' }
  ]);

  assert.match(summary, /Marriott/i);
  assert.match(summary, /beach/i);
  assert.match(summary, /Guyana/i);
});

test('buildPersonalizedTripNudge asks for missing dates without a canned acknowledgment', () => {
  const reply = buildPersonalizedTripNudge({ country: 'Curaçao' });

  assert.match(reply, /Curaçao/i);
  assert.match(reply, /dates|days/i);
  assert.doesNotMatch(reply, /^Got it/i);
  assert.ok(reply.length < 150);
});

test('buildPersonalizedTripNudge suggests a concrete next step without recapping unchanged trip facts', () => {
  const reply = buildPersonalizedTripNudge({
    name: 'ggggggguyyyyyyyaaaaaana',
    country: 'Curaçao',
    hotel: 'Beachside Hotel',
    startDate: '2027-02-01',
    endDate: '2027-02-05',
    destinations: [{ name: 'Mambo Beach' }]
  }, ['beach', 'food']);

  assert.match(reply, /Curaçao/i);
  assert.doesNotMatch(reply, /ggggggguyyyyyyyaaaaaana/i);
  assert.match(reply, /beach/i);
  assert.match(reply, /shortlist|organize|schedule/i);
  assert.doesNotMatch(reply, /2027-02-01|2027-02-05|destination.*saved|home base/i);
  assert.ok(reply.length < 180);
});

test('buildPersonalizedTripNudge recommends relevant food ideas near the hotel', () => {
  const reply = buildPersonalizedTripNudge({
    country: 'Guyana',
    hotel: 'Marriott',
    startDate: '2027-01-01',
    endDate: '2027-01-06'
  }, ['food']);

  assert.match(reply, /food/i);
  assert.match(reply, /restaurants near Marriott/i);
  assert.match(reply, /organize|fit your favorites/i);
  assert.doesNotMatch(reply, /Got it/i);
});

test('personalized nudges rotate their wording across turns', () => {
  const trip = { country: 'Guyana', startDate: '2027-01-01', endDate: '2027-01-06' };
  const first = buildPersonalizedTripNudge(trip, ['food']);
  const second = buildPersonalizedTripNudge(trip, ['food'], [first]);

  assert.notEqual(second, first);
});

test('resolveTripDayKey maps weekday names to the correct date inside the trip window', () => {
  const dateKey = resolveTripDayKey('Monday', {
    startDate: '2026-01-10',
    endDate: '2026-01-17'
  });

  assert.equal(dateKey, '2026-01-12');
});

test('getMatchingDatesForDayName finds multiple weekday matches across a longer trip', () => {
  const matches = getMatchingDatesForDayName('Monday', {
    startDate: '2026-01-10',
    endDate: '2026-01-25'
  });

  assert.deepEqual(matches, ['2026-01-12', '2026-01-19']);
});

test('buildGoogleMapsUrl encodes the destination query for direct navigation', () => {
  const url = buildGoogleMapsUrl('Coconut Beach', 'Trinidad and Tobago');

  assert.match(url, /^https:\/\/www\.google\.com\/maps\/search\/\?/i);
  assert.match(url, /Coconut\+Beach/i);
  assert.match(url, /Trinidad\+and\+Tobago/i);
});

test('buildDepartureReminder explains the reason for leaving soon', () => {
  const reminder = buildDepartureReminder({
    name: 'Coconut Beach',
    location: 'Trinidad and Tobago',
    minutesBefore: 30,
    travelMinutes: 20,
    weather: 'rainy',
    closingSoon: true
  });

  assert.match(reminder, /Get ready to leave in 30 minutes/i);
  assert.match(reminder, /traffic|weather|closing soon/i);
  assert.match(reminder, /Coconut Beach/i);
});

test('buildTripManagementPrompt explains the trip status in plain language', () => {
  const prompt = buildTripManagementPrompt({
    name: 'Curaçao Summer Trip',
    hotel: 'The Marriott',
    startDate: '2026-01-10',
    endDate: '2026-01-17',
    destinations: [{ name: 'Mambo Beach' }, { name: 'Christoffel' }]
  });

  assert.match(prompt, /Curaçao Summer Trip/i);
  assert.match(prompt, /The Marriott/i);
  assert.match(prompt, /2 destinations/i);
  assert.match(prompt, /reminders|maps|schedule/i);
});

test('normalizeScheduleEntry keeps time and reminder metadata together', () => {
  const entry = normalizeScheduleEntry({
    name: 'Mambo Beach',
    time: '15:30',
    reminderMinutes: 30
  });

  assert.equal(entry.name, 'Mambo Beach');
  assert.equal(entry.time, '15:30');
  assert.equal(entry.reminderMinutes, 30);
});

test('buildTimeAwareDaySummary lists the planned times for the day', () => {
  const summary = buildTimeAwareDaySummary([
    { name: 'Mambo Beach', time: '15:30', reminderMinutes: 30 },
    { name: 'Dinner', time: '19:00', reminderMinutes: 15 }
  ]);

  assert.match(summary, /15:30/i);
  assert.match(summary, /19:00/i);
  assert.match(summary, /2 time slots/i);
});

test('buildTripCreatedGuidance clearly tells the user the trip is open and ready inside the planner', () => {
  const guidance = buildTripCreatedGuidance('Curaçao Escape');

  assert.match(guidance, /Curaçao Escape/i);
  assert.match(guidance, /inside your trip/i);
  assert.match(guidance, /chat/i);
  assert.match(guidance, /ready/i);
});

test('buildRoamlyJrWelcomeSequence includes the required login prompt and feature overview', () => {
  const sequence = buildRoamlyJrWelcomeSequence();

  assert.ok(Array.isArray(sequence));
  assert.ok(sequence.some(message => /Roamly\.Jr\./i.test(message)));
  assert.ok(sequence.some(message => /trip|schedule|destinations|activities|smart plan/i.test(message)));
  assert.ok(sequence.some(message => /To use Roamly Schedule, you need to log in first\./i.test(message)));
});

test('PWA setup uses local manifest icons and registers the service worker', () => {
  const manifest = JSON.parse(fs.readFileSync('./manifest.json', 'utf8'));
  const appSource = fs.readFileSync('./app.js', 'utf8');
  const html = fs.readFileSync('./index.html', 'utf8');

  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  assert.match(manifest.icons[0].src, /icon-192\.svg/i);
  assert.match(manifest.icons[1].src, /icon-512\.svg/i);
  assert.match(appSource, /navigator\.serviceWorker\.register/i);
  assert.match(html, /rel="manifest"/i);
});
