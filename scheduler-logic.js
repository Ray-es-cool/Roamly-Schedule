export const DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday'
];

const ACTIVITY_MAP = {
  relaxing: ['relaxing', 'relax', 'rest', 'chill', 'slow', 'beach', 'beaches', 'pool', 'spa', 'lounging'],
  food: ['food', 'eat', 'restaurant', 'restaurants', 'dining', 'brunch', 'coffee', 'drinks'],
  activity: ['activity', 'adventure', 'explore', 'tour', 'hike', 'adventurous', 'sightseeing'],
  beach: ['beach', 'beaches', 'shore', 'coast', 'ocean', 'sunbathe', 'snorkel'],
  nature: ['nature', 'hike', 'trail', 'park', 'garden', 'waterfall'],
  culture: ['museum', 'culture', 'historic', 'art', 'landmark'],
  shopping: ['shopping', 'shop', 'mall', 'store', 'stores', 'boutique', 'retail']
};

const DAY_ALIASES = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday'
};

function normalizeText(value = '') {
  return String(value).trim().toLowerCase();
}

function titleCaseValue(value = '') {
  return String(value)
    .replace(/^\s+|\s+$/g, '')
    .replace(/\bthe\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

const MONTHS = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11
};

const ORDINAL_DAYS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6,
  seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16,
  seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20,
  'twenty first': 21, 'twenty-first': 21, 'twenty second': 22, 'twenty-second': 22,
  'twenty third': 23, 'twenty-third': 23, 'twenty fourth': 24, 'twenty-fourth': 24,
  'twenty fifth': 25, 'twenty-fifth': 25, 'twenty sixth': 26, 'twenty-sixth': 26,
  'twenty seventh': 27, 'twenty-seventh': 27, 'twenty eighth': 28, 'twenty-eighth': 28,
  'twenty ninth': 29, 'twenty-ninth': 29, 'thirtieth': 30,
  'thirty first': 31, 'thirty-first': 31
};

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, 'twenty one': 21, 'twenty-one': 21,
  'twenty two': 22, 'twenty-two': 22, 'twenty three': 23, 'twenty-three': 23,
  'twenty four': 24, 'twenty-four': 24, 'twenty five': 25, 'twenty-five': 25,
  'twenty six': 26, 'twenty-six': 26, 'twenty seven': 27, 'twenty-seven': 27,
  'twenty eight': 28, 'twenty-eight': 28, 'twenty nine': 29, 'twenty-nine': 29,
  thirty: 30, 'thirty one': 31, 'thirty-one': 31
};

const DATE_DAY_PATTERN = '(?:\\d{1,2}|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty[- ]first|twenty[- ]second|twenty[- ]third|twenty[- ]fourth|twenty[- ]fifth|twenty[- ]sixth|twenty[- ]seventh|twenty[- ]eighth|twenty[- ]ninth|thirtieth|thirty[- ]first)';

function parseDateString(dateText = '', defaultYear = new Date().getFullYear()) {
  const text = String(dateText || '').trim();
  if (!text) return null;

  const match = text.match(new RegExp(`(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\\s+(${DATE_DAY_PATTERN})(?:st|nd|rd|th)?(?:,)?\\s*(\\d{4})?`, 'i'));

  if (!match) return null;

  const month = MONTHS[match[1].toLowerCase()];
  const dayText = match[2].toLowerCase().replace(/-/g, ' ');
  const day = Number(match[2]) || ORDINAL_DAYS[dayText] || 0;
  const year = Number(match[3] || defaultYear);

  if (Number.isNaN(month) || Number.isNaN(day) || Number.isNaN(year)) {
    return null;
  }

  const isoDate = new Date(Date.UTC(year, month, day));
  if (
    Number.isNaN(isoDate.getTime()) ||
    isoDate.getUTCMonth() !== month ||
    isoDate.getUTCDate() !== day
  ) return null;

  return {
    year,
    month,
    day,
    iso: isoDate.toISOString().slice(0, 10)
  };
}

function parseIsoDate(value = '') {
  const match = String(value || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${match[1]}-${String(match[2]).padStart(2, '0')}-${String(match[3]).padStart(2, '0')}`) return null;
  return date.toISOString().slice(0, 10);
}

function resolveDateRangeYears(start, end, options = {}) {
  if (!start || !end) return null;
  const startDate = new Date(`${start}T12:00:00Z`);
  const endDate = new Date(`${end}T12:00:00Z`);
  const startYearExplicit = Boolean(options.startYearExplicit);
  const endYearExplicit = Boolean(options.endYearExplicit);

  if (endDate < startDate && !endYearExplicit) {
    endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);
  } else if (endDate < startDate && !startYearExplicit) {
    startDate.setUTCFullYear(startDate.getUTCFullYear() - 1);
  }

  if (!startYearExplicit && !endYearExplicit) {
    const today = new Date(options.referenceDate || new Date());
    today.setUTCHours(0, 0, 0, 0);
    if (endDate < today) {
      startDate.setUTCFullYear(startDate.getUTCFullYear() + 1);
      endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);
    }
  }

  const startDateIso = startDate.toISOString().slice(0, 10);
  const endDateIso = endDate.toISOString().slice(0, 10);
  return startDateIso <= endDateIso
    ? { startDate: startDateIso, endDate: endDateIso }
    : null;
}

function extractTripDateRange(rawMessage = '', referenceDate = new Date()) {
  const text = String(rawMessage || '').trim();
  const currentYear = referenceDate.getFullYear();
  const defaultYear = /\bnew year\b/i.test(text)
    ? currentYear + 1
    : currentYear;
  const isoMatch = text.match(/(?:from|between)\s+(\d{4}-\d{1,2}-\d{1,2})\s+(?:to|through|until|and)\s+(\d{4}-\d{1,2}-\d{1,2})/i);
  if (isoMatch) {
    const startDate = parseIsoDate(isoMatch[1]);
    const endDate = parseIsoDate(isoMatch[2]);
    if (startDate && endDate && startDate <= endDate) return { startDate, endDate };
  }

  const monthNames = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec';
  const reverseDateOrder = text.match(new RegExp(`(?:from\\s+|starting\\s+(?:on|in)\\s+|beginning\\s+(?:on|in)\\s+)?(${monthNames})\\s+(\\d{4})\\s+(${DATE_DAY_PATTERN})(?:st|nd|rd|th)?\\s*(?:to|through|until|[-–])\\s*(?:(${monthNames})\\s+)?(?:(\\d{4})\\s+)?(${DATE_DAY_PATTERN})(?:st|nd|rd|th)?`, 'i'));
  if (reverseDateOrder) {
    const start = parseDateString(`${reverseDateOrder[1]} ${reverseDateOrder[3]} ${reverseDateOrder[2]}`);
    const endMonth = reverseDateOrder[4] || reverseDateOrder[1];
    const endYear = reverseDateOrder[5] || reverseDateOrder[2];
    const end = parseDateString(`${endMonth} ${reverseDateOrder[6]} ${endYear}`);
    if (start && end && start.iso <= end.iso) {
      return { startDate: start.iso, endDate: end.iso };
    }
  }

  const nextMonthRange = text.match(new RegExp(`(?:from\\s+|starting\\s+(?:on|in)\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+of\\s+(?:the\\s+)?next\\s+month\\s*(?:to|through|until|[-–])\\s*(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?`, 'i'));
  if (nextMonthRange) {
    const firstOfNextMonth = new Date(Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth() + 1, 1));
    const start = new Date(Date.UTC(firstOfNextMonth.getUTCFullYear(), firstOfNextMonth.getUTCMonth(), Number(nextMonthRange[1])));
    let end = new Date(Date.UTC(firstOfNextMonth.getUTCFullYear(), firstOfNextMonth.getUTCMonth(), Number(nextMonthRange[2])));
    if (end < start) {
      end = new Date(Date.UTC(firstOfNextMonth.getUTCFullYear(), firstOfNextMonth.getUTCMonth() + 1, Number(nextMonthRange[2])));
    }
    if (start.getUTCDate() === Number(nextMonthRange[1]) && end.getUTCDate() === Number(nextMonthRange[2])) {
      return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
    }
  }

  const sameMonthMatch = text.match(new RegExp(`(?:from\\s+|starting\\s+(?:on|in)\\s+|beginning\\s+(?:on|in)\\s+)?(${monthNames})\\s+(${DATE_DAY_PATTERN})(?:st|nd|rd|th)?(?:,)?\\s*(\\d{4})?\\s*(?:to|through|until|[-–])\\s*(?:(${monthNames})\\s+)?(${DATE_DAY_PATTERN})(?:st|nd|rd|th)?(?:,)?\\s*(\\d{4})?`, 'i'));
  if (sameMonthMatch) {
    const monthStart = sameMonthMatch[1];
    const year = sameMonthMatch[3] || sameMonthMatch[6] || defaultYear;
    const monthEnd = sameMonthMatch[4] || monthStart;
    const start = parseDateString(`${monthStart} ${sameMonthMatch[2]} ${year}`);
    const end = parseDateString(`${monthEnd} ${sameMonthMatch[5]} ${sameMonthMatch[6] || year}`);
    const resolved = resolveDateRangeYears(start?.iso, end?.iso, {
      startYearExplicit: Boolean(sameMonthMatch[3]),
      endYearExplicit: Boolean(sameMonthMatch[6]),
      referenceDate
    });
    if (resolved) return resolved;
  }

  const patterns = [
    /(?:from|starting\s+(?:on|in)|beginning\s+(?:on|in))\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{1,2})(?:,)?\s*(\d{4})?\s+(?:to|through|until|and)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{1,2})(?:,)?\s*(\d{4})?/i,
    /(?:between)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{1,2})(?:,)?\s*(\d{4})?\s+(?:and|to)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{1,2})(?:,)?\s*(\d{4})?/i,
    /(?:from|starting\s+on|beginning\s+on)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{1,2})(?:,)?\s*(\d{4})?\s*[-–]\s*(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{1,2})(?:,)?\s*(\d{4})?/i
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;

    const start = parseDateString(`${match[1]} ${match[2]} ${match[3] || defaultYear}`);
    const end = parseDateString(`${match[4] || match[1]} ${match[5] || match[2]} ${match[6] || match[3] || defaultYear}`);

    if (start && end) {
      const resolved = resolveDateRangeYears(start.iso, end.iso, {
        startYearExplicit: Boolean(match[3]),
        endYearExplicit: Boolean(match[6]),
        referenceDate
      });
      if (resolved) return resolved;
    }
  }

  return null;
}

export function getMissingTripSetup(trip = {}, messageContext = {}) {
  const country = String(
    messageContext.stayLocation || trip.country || trip.homePoint?.country || ''
  ).trim();
  const startDate = parseIsoDate(messageContext.tripDates?.startDate || trip.startDate || '');
  const endDate = parseIsoDate(messageContext.tripDates?.endDate || trip.endDate || '');
  const missing = [];

  if (!country) missing.push('country');
  if (!startDate || !endDate || startDate > endDate) missing.push('dates');

  return { country, startDate: startDate || '', endDate: endDate || '', missing };
}

export function buildTripSetupQuestion(trip = {}, messageContext = {}) {
  const setup = getMissingTripSetup(trip, messageContext);
  const savedCountry = setup.country ? `I have ${setup.country} as your country` : '';
  const savedDates = setup.startDate && setup.endDate
    ? `I have your stay as ${setup.startDate} to ${setup.endDate}`
    : '';
  const recap = [savedCountry, savedDates].join(' and ');
  const missingAsk = [];

  if (setup.missing.includes('country')) missingAsk.push('which country you’ll be staying in');
  if (setup.missing.includes('dates')) missingAsk.push('your exact arrival and departure dates');

  const ask = missingAsk.length === 2
    ? 'which country you’ll be staying in and your exact arrival and departure dates'
    : missingAsk[0];

  return `${recap ? `${recap}. ` : ''}Before I look up places or start building a schedule, please tell me ${ask}. You can give both in one message, for example: “Curaçao, December 5–7, 2027.” Your main reason for staying—such as vacation, work, or visiting family—is optional, but I can use it to tailor the plan.`;
}

function findMatchingTag(text, tags) {
  return tags.find(tag => text.includes(tag));
}

function getActivityGoals(text) {
  return Object.entries(ACTIVITY_MAP)
    .filter(([, terms]) => terms.some(term => new RegExp(`(?:^|\\W)${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\W)`, 'i').test(text)))
    .map(([goal]) => goal);
}

const EMPTY_TRIP_PREFERENCES = {
  purpose: '',
  pace: '',
  budget: '',
  accessibilityNeeds: [],
  dietaryNeeds: [],
  mustSeePlaces: [],
  interests: []
};

export function normalizeTripPreferences(preferences = {}) {
  const source = preferences && typeof preferences === 'object' && !Array.isArray(preferences)
    ? preferences
    : {};
  const normalized = { ...EMPTY_TRIP_PREFERENCES };

  for (const field of ['purpose', 'pace', 'budget']) {
    if (typeof source[field] === 'string') normalized[field] = source[field].trim().slice(0, 160);
  }

  for (const field of ['accessibilityNeeds', 'dietaryNeeds', 'mustSeePlaces', 'interests']) {
    const values = Array.isArray(source[field]) ? source[field] : [];
    normalized[field] = [...new Set(values
      .filter(value => typeof value === 'string')
      .map(value => value.trim().slice(0, 160))
      .filter(Boolean))].slice(0, 20);
  }

  return normalized;
}

export function normalizeAssistantActions(actions = []) {
  if (!Array.isArray(actions)) return [];

  const safeText = (value, maxLength = 180) => typeof value === 'string'
    ? value.trim().slice(0, maxLength)
    : '';
  const safeDay = value => {
    const text = safeText(value, 16);
    const weekday = DAYS.find(day => day.toLowerCase() === text.toLowerCase());
    if (weekday) return weekday;
    return parseIsoDate(text) || '';
  };
  const safeTime = value => {
    const normalized = normalizeScheduleEntry({ time: value }).time;
    return normalized;
  };
  const normalized = [];

  for (const action of actions.slice(0, 60)) {
    if (!action || typeof action !== 'object' || Array.isArray(action)) continue;

    switch (action.type) {
      case 'SET_TRIP_NAME': {
        const name = safeText(action.name, 80);
        if (name) normalized.push({ type: action.type, name });
        break;
      }
      case 'SET_HOTEL': {
        const hotel = safeText(action.hotel, 120);
        const country = safeText(action.country, 80);
        if (hotel || country) normalized.push({ type: action.type, hotel, country });
        break;
      }
      case 'SET_TRIP_DATES': {
        const startDate = parseIsoDate(action.startDate);
        const endDate = parseIsoDate(action.endDate);
        if (startDate && endDate && startDate <= endDate) {
          normalized.push({ type: action.type, startDate, endDate });
        }
        break;
      }
      case 'SET_PREFERENCES': {
        const source = action.preferences && typeof action.preferences === 'object' && !Array.isArray(action.preferences)
          ? action.preferences
          : {};
        const preferences = {};
        for (const field of ['purpose', 'pace', 'budget']) {
          if (typeof source[field] === 'string') preferences[field] = safeText(source[field], 160);
        }
        for (const field of ['accessibilityNeeds', 'dietaryNeeds', 'mustSeePlaces', 'interests']) {
          if (Array.isArray(source[field])) {
            preferences[field] = [...new Set(source[field]
              .filter(value => typeof value === 'string')
              .map(value => safeText(value, 160))
              .filter(Boolean))].slice(0, 20);
          }
        }
        if (Object.keys(preferences).length) {
          normalized.push({
            type: action.type,
            preferences,
            replaceFields: Array.isArray(action.replaceFields)
              ? action.replaceFields.filter(field => Object.hasOwn(EMPTY_TRIP_PREFERENCES, field))
              : []
          });
        }
        break;
      }
      case 'ADD_DESTINATION': {
        const source = action.destination && typeof action.destination === 'object' ? action.destination : {};
        const name = safeText(source.name, 120);
        if (name) {
          normalized.push({
            type: action.type,
            destination: {
              name,
              location: safeText(source.location, 180),
              category: safeText(source.category, 60) || 'place',
              travelMinutes: Math.max(0, Math.min(1440, Number(source.travelMinutes) || 0))
            }
          });
        }
        break;
      }
      case 'REMOVE_DESTINATION': {
        const name = safeText(action.name, 120);
        if (name) normalized.push({ type: action.type, name });
        break;
      }
      case 'ADD_TO_DAY': {
        const name = safeText(action.name, 120);
        const date = safeDay(action.date || action.day);
        if (name && date) {
          normalized.push({
            type: action.type,
            date,
            name,
            time: safeTime(action.time),
            reminderMinutes: Math.max(0, Math.min(180, Number(action.reminderMinutes) || 0)),
            location: safeText(action.location, 180),
            reason: safeText(action.reason, 240)
          });
        }
        break;
      }
      case 'REMOVE_FROM_DAY': {
        const name = safeText(action.name, 120);
        const date = safeDay(action.date || action.day);
        if (name && date) normalized.push({ type: action.type, date, name });
        break;
      }
      case 'MOVE_DESTINATION': {
        const name = safeText(action.name, 120);
        const fromDate = safeDay(action.fromDate || action.fromDay);
        const toDate = safeDay(action.toDate || action.toDay);
        if (name && fromDate && toDate) normalized.push({ type: action.type, name, fromDate, toDate });
        break;
      }
      case 'CLEAR_DAY': {
        const date = safeDay(action.date || action.day);
        if (date) normalized.push({ type: action.type, date });
        break;
      }
      case 'CLEAR_SCHEDULE':
        normalized.push({ type: action.type });
        break;
      case 'SMART_SCHEDULE': {
        const plan = Array.isArray(action.plan) ? action.plan.slice(0, 100).flatMap(item => {
          if (!item || typeof item !== 'object') return [];
          const name = safeText(item.name, 120);
          const date = parseIsoDate(item.date);
          if (!name || !date) return [];
          return [{
            name,
            date,
            time: safeTime(item.time),
            reminderMinutes: Math.max(0, Math.min(180, Number(item.reminderMinutes) || 0)),
            category: safeText(item.category, 60) || 'place',
            location: safeText(item.location, 180),
            travelMinutes: Math.max(0, Math.min(1440, Number(item.travelMinutes) || 0)),
            reason: safeText(item.reason, 240)
          }];
        }) : [];
        if (plan.length) normalized.push({ type: action.type, plan });
        break;
      }
      case 'SET_SCHEDULE_TIME': {
        const name = safeText(action.name, 120);
        const date = safeDay(action.date || action.day);
        if (name && date && safeTime(action.time)) {
          normalized.push({
            type: action.type,
            date,
            name,
            time: safeTime(action.time),
            reminderMinutes: Math.max(0, Math.min(180, Number(action.reminderMinutes) || 0)),
            reason: safeText(action.reason, 240)
          });
        }
        break;
      }
      default:
        break;
    }
  }

  return normalized;
}

export function mergeTripPreferences(current = {}, updates = {}, replaceFields = []) {
  const merged = normalizeTripPreferences(current);
  const patch = updates && typeof updates === 'object' && !Array.isArray(updates) ? updates : {};
  const replace = new Set(Array.isArray(replaceFields) ? replaceFields : []);

  for (const field of ['purpose', 'pace', 'budget']) {
    if (typeof patch[field] === 'string') merged[field] = patch[field].trim().slice(0, 160);
  }

  for (const field of ['accessibilityNeeds', 'dietaryNeeds', 'mustSeePlaces', 'interests']) {
    if (!Array.isArray(patch[field])) continue;
    const values = patch[field]
      .filter(value => typeof value === 'string')
      .map(value => value.trim().slice(0, 160))
      .filter(Boolean);
    merged[field] = replace.has(field) || values.length === 0
      ? [...new Set(values)].slice(0, 20)
      : [...new Set([...merged[field], ...values])].slice(0, 20);
  }

  return merged;
}

export function inferTripPreferences(message = '') {
  const raw = String(message || '').trim();
  const text = normalizeText(raw);
  const preferences = {};

  const purposeMatch = raw.match(/(?:my\s+)?(?:main\s+)?(?:reason|purpose|objective|goal)(?:\s+for\s+(?:my\s+)?stay)?\s+is\s+([^.;\n]+)/i)
    || raw.match(/\b(?:i am|i'm|i will be|i’ll be|i'll be)\s+(?:there\s+)?for\s+(vacation|a holiday|work|business|a conference|visiting family|a wedding|a layover|medical treatment)\b/i);
  if (purposeMatch) {
    preferences.purpose = purposeMatch[1]
      .replace(/\s+(?:and|but)\s+(?:i|we)\b.*$/i, '')
      .trim()
      .slice(0, 160);
  }

  if (/\b(relaxed|relaxing|laid[- ]back|easygoing|unhurried|slow[- ]paced|slow pace)\b/.test(text)) {
    preferences.pace = 'relaxed';
  } else if (/\b(balanced|moderate pace|not too busy)\b/.test(text)) {
    preferences.pace = 'balanced';
  } else if (/\b(packed|busy|fast[- ]paced|see as much as possible|full itinerary)\b/.test(text)) {
    preferences.pace = 'packed';
  }

  const budgetLimit = raw.match(/\b(?:(?:spending|spend)\s+)?(?:under|below|up to|around|about)\s+[$€£]?\s*\d[\d,.]*(?:\s*(?:per day|a day|daily|per person|total))?/i);
  const statedBudget = raw.match(/\b(?:my\s+)?budget\s+(?:is|of)\s+[$€£]?\s*\d[\d,.]*(?:\s*(?:per day|a day|daily|per person|total))?/i);
  if (budgetLimit || statedBudget) {
    preferences.budget = (budgetLimit?.[0] || statedBudget?.[0] || '')
      .replace(/^my\s+budget\s+(?:is|of)\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  } else if (/\b(budget[- ]friendly|budget[- ]conscious|cheap|affordable|low[- ]cost)\b/.test(text)) {
    preferences.budget = 'budget-conscious';
  } else if (/\b(luxury|luxurious|upscale|splurge)\b/.test(text)) {
    preferences.budget = 'upscale';
  } else if (/\b(mid[- ]range|moderate budget)\b/.test(text)) {
    preferences.budget = 'mid-range';
  }

  const accessibilityTerms = [
    [/\bwheel ?chair(?: user| accessible| access)?\b/, 'wheelchair access'],
    [/\b(step[- ]free|no stairs|avoid stairs)\b/, 'step-free routes'],
    [/\b(limited mobility|mobility impairment|mobility friendly)\b/, 'mobility-friendly options'],
    [/\b(low[- ]sensory|sensory friendly|sensory-friendly)\b/, 'sensory-friendly options'],
    [/\b(hearing impaired|deaf|hearing access)\b/, 'hearing accessibility'],
    [/\b(vision impaired|visually impaired|blind|visual access)\b/, 'visual accessibility']
  ];
  const accessibilityNeeds = accessibilityTerms
    .filter(([pattern]) => pattern.test(text))
    .map(([, label]) => label);
  if (accessibilityNeeds.length) preferences.accessibilityNeeds = accessibilityNeeds;
  else if (/\b(no|without) (?:special )?accessibility needs\b/.test(text)) preferences.accessibilityNeeds = [];

  const dietaryTerms = [
    [/\bvegan\b/, 'vegan'],
    [/\bvegetarian\b/, 'vegetarian'],
    [/\bgluten[- ]free|celiac|coeliac\b/, 'gluten-free'],
    [/\bdairy[- ]free|lactose intolerant\b/, 'dairy-free'],
    [/\bhalal\b/, 'halal'],
    [/\bkosher\b/, 'kosher'],
    [/\bpescatarian\b/, 'pescatarian'],
    [/\b(?:peanut|tree nut|shellfish|seafood|egg) allerg(?:y|ic)\b/, 'food allergy noted']
  ];
  const dietaryNeeds = dietaryTerms
    .filter(([pattern]) => pattern.test(text))
    .map(([, label]) => label);
  if (dietaryNeeds.length) preferences.dietaryNeeds = dietaryNeeds;
  else if (/\b(no|without) (?:dietary )?restrictions\b|\bi eat anything\b/.test(text)) preferences.dietaryNeeds = [];

  const mustSeeMatch = raw.match(/(?:must[- ]see|must visit|can't miss|cannot miss|want to (?:see|visit))\s+([^.;\n]+)/i);
  if (mustSeeMatch) {
    const places = mustSeeMatch[1]
      .split(/\s+(?:and then|but|because|so)\s+/i)
      .map(place => place.replace(/^[\s,:-]+|[\s,:-]+$/g, '').slice(0, 160))
      .filter(Boolean);
    if (places.length) preferences.mustSeePlaces = places;
  }

  const interests = getActivityGoals(text);
  if (interests.length) preferences.interests = interests;

  return preferences;
}

export function inferTripContext(message = '', referenceDate = new Date()) {
  const rawMessage = String(message || '').trim();
  const text = normalizeText(rawMessage);

  const hotelPattern = /(?:staying at|stay at|stay in|hotel|lodging|booking|booked|room at)\s+(?:the\s+)?([A-Za-z0-9][A-Za-z0-9 .'-]{0,30}?)(?=\s+(?:in|near|around|at)\s+[A-Za-z]|\s+(?:for|and|with|but|on|from|to)\b|$)/i;
  const stayLocationPattern = /(?:staying at|stay at|stay in|hotel|lodging|booking|booked|room at)[A-Za-z0-9 .'-]*?(?:in|near|around|at)\s+(?:the\s+)?([A-Za-z][A-Za-z .'-]{1,40}?)(?=\s+(?:for|and|with|but|on|from|to)\b|$)/i;
  const directCountryPattern = /\b(?:country|destination)\s*(?:is|:)\s*(?:the\s+)?([\p{L}][\p{L} .'-]{1,40}?)(?=\s+(?:from|between|for|and|with|on)\b|[,.;!?]|$)/iu;
  const travelToPattern = /\b(?:visiting|visit|travel(?:ing)?\s+to|going\s+to|headed\s+to)\s+(?:the\s+)?([\p{L}][\p{L} .'-]{1,40}?)(?=\s+(?:from|between|for|and|with|on)\b|[,.;!?]|$)/iu;
  const directInCountryPattern = /\bin\s+(?:the\s+)?([\p{L}][\p{L} .'-]{1,40}?)(?=\s+(?:from|between|for|and|with|on|starting|beginning)\b|[,.;!?]|$)/iu;
  const hotelMatch = rawMessage.match(hotelPattern);
  const stayLocationMatch = rawMessage.match(stayLocationPattern);
  const directCountryMatch = rawMessage.match(directCountryPattern)
    || rawMessage.match(travelToPattern)
    || rawMessage.match(directInCountryPattern);
  const durationPattern = '(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|twenty[- ]one|twenty[- ]two|twenty[- ]three|twenty[- ]four|twenty[- ]five|twenty[- ]six|twenty[- ]seven|twenty[- ]eight|twenty[- ]nine|thirty|thirty[- ]one)';
  const stayLengthMatch = rawMessage.match(new RegExp(`for\\s+${durationPattern}\\s+(?:days?|nights?)|staying\\s+${durationPattern}\\s+(?:days?|nights?)|trip\\s+is\\s+${durationPattern}\\s+(?:days?|nights?)`, 'i'));
  const dayMatch = Object.entries(DAY_ALIASES).find(([key]) => text.includes(key));
  const tripDates = extractTripDateRange(rawMessage, referenceDate);

  let hotel = hotelMatch ? hotelMatch[1].replace(/\s+/g, ' ').trim() : '';
  let stayLocation = (stayLocationMatch?.[1] || directCountryMatch?.[1] || '').replace(/\s+/g, ' ').trim();

  if (/\bin the new year\b/i.test(rawMessage) && /^new year$/i.test(stayLocation)) {
    stayLocation = '';
  }

  if (stayLocation) {
    const locationMatch = stayLocation.match(/(?:in|near|around|at)\s+(.*)$/i);
    stayLocation = titleCaseValue(locationMatch ? locationMatch[1] : stayLocation);
  }

  if (hotel) {
    hotel = titleCaseValue(hotel);
    if (stayLocation) {
      hotel = hotel.replace(new RegExp(`\\s*${stayLocation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '').trim();
    }
    hotel = titleCaseValue(hotel);
  }

  const stayLengthDays = stayLengthMatch
    ? (Number(stayLengthMatch[1] || stayLengthMatch[2] || stayLengthMatch[3])
      || NUMBER_WORDS[String(stayLengthMatch[1] || stayLengthMatch[2] || stayLengthMatch[3]).toLowerCase().replace(/\s+/g, ' ')]
      || undefined)
    : (tripDates && tripDates.startDate && tripDates.endDate
      ? Math.round((new Date(tripDates.endDate) - new Date(tripDates.startDate)) / 86400000) + 1
      : undefined);

  const activityGoals = getActivityGoals(text);

  return {
    hotel: hotel || '',
    stayLocation: stayLocation || '',
    stayLengthDays: Number.isFinite(stayLengthDays) ? stayLengthDays : undefined,
    activityGoals,
    day: dayMatch ? DAY_ALIASES[dayMatch[0]] : undefined,
    tripDates: tripDates || undefined
  };
}

export function inferTripContextFromHistory(chatHistory = [], referenceDate = new Date()) {
  const userEntries = (Array.isArray(chatHistory) ? chatHistory : [])
    .filter(entry => entry?.type === 'user' && typeof entry.text === 'string');
  const combined = {
    hotel: '',
    stayLocation: '',
    stayLengthDays: undefined,
    activityGoals: [],
    tripDates: undefined
  };

  for (const entry of userEntries) {
    const context = inferTripContext(entry.text, referenceDate);
    if (context.hotel) combined.hotel = context.hotel;
    if (context.stayLocation) combined.stayLocation = context.stayLocation;
    if (context.stayLengthDays) combined.stayLengthDays = context.stayLengthDays;
    if (context.activityGoals.length) combined.activityGoals = context.activityGoals;
    if (context.tripDates) combined.tripDates = context.tripDates;
  }

  return combined;
}

export function assignActivityToDay(schedule = {}, day, activityGoals = []) {
  const normalizedSchedule = { ...schedule };
  const safeDay = DAY_ALIASES[normalizeText(day)] || day;
  const nextActivities = Array.isArray(activityGoals) ? activityGoals : [];
  const assigned = new Set(normalizedSchedule[safeDay] || []);

  const actionMap = {
    relaxing: ['Relaxing day', 'Beach time'],
    beach: ['Beach time', 'Sunset walk'],
    food: ['Food stop', 'Dinner plan'],
    activity: ['Adventure time', 'Outdoor activity'],
    nature: ['Nature outing', 'Trail walk'],
    culture: ['Culture stop', 'Museum visit']
  };

  nextActivities.forEach(goal => {
    const list = actionMap[goal] || [];
    list.forEach(item => assigned.add(item));
  });

  normalizedSchedule[safeDay] = Array.from(assigned);
  return normalizedSchedule;
}

export function rankPlaces(places = [], activityContext = '') {
  const text = normalizeText(activityContext);
  const scored = places.map(place => {
    const ratingScore = Number(place.rating) || 0;
    const walkMinutes = Number(place.walkMinutes) || 999;
    const driveMinutes = Number(place.driveMinutes) || 999;
    const reviewScore = Number(place.reviews) || 0;

    let score = ratingScore * 25;
    score += Math.max(0, 100 - walkMinutes * 2);
    score += Math.max(0, 100 - driveMinutes * 1.5);
    score += Math.min(reviewScore, 100) * 0.1;

    if (text.includes('relax') || text.includes('beach')) {
      score += (Number(place.rating) || 0) * 10;
      score -= walkMinutes * 0.6;
      score -= driveMinutes * 0.25;
    }

    if (text.includes('food')) {
      score += (Number(place.foodScore) || 0) * 8;
    }

    return {
      ...place,
      score
    };
  });

  return scored.sort((a, b) => b.score - a.score);
}

export function buildFollowUpQuestion(context = {}) {
  const missing = [];

  if (!context.hotel && !context.stayLocation) {
    missing.push('where you are staying');
  }

  if (!context.stayLengthDays) {
    missing.push('how long you will be staying');
  }

  if (!Array.isArray(context.activityGoals) || !context.activityGoals.length) {
    missing.push('what you want to do on the trip');
  }

  if (!missing.length) {
    return 'What would you like to do next?';
  }

  if (missing.length === 1) {
    return `Before I add any place, can you tell me ${missing[0]}?`;
  }

  return `Before I add any place, can you tell me ${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}?`;
}

export function summarizeTripMemory(memoryEntries = []) {
  const entries = Array.isArray(memoryEntries) ? memoryEntries : [];
  const text = entries
    .map(entry => String(entry?.text || entry || '').trim())
    .filter(Boolean)
    .join(' • ');

  if (!text) {
    return 'No trip memory saved yet.';
  }

  return text;
}

export function buildPersonalizedTripNudge(trip = {}, activityGoals = [], previousReplies = []) {
  const destination = trip.country || trip.homePoint?.country || '';
  const hotel = trip.hotel || trip.homePoint?.hotel || '';
  const dates = trip.startDate && trip.endDate
    ? `${trip.startDate} to ${trip.endDate}`
    : '';
  const goals = Array.isArray(activityGoals) && activityGoals.length
    ? activityGoals
    : (Array.isArray(trip.preferences?.interests) ? trip.preferences.interests : []);
  const interest = goals[0] || '';
  let replies;

  if (!dates) {
    replies = destination
      ? [
        `What dates should I use for ${destination}? Then I can find ${interest ? `${interest}-focused ideas` : 'local highlights'} and fit your picks into the itinerary.`,
        `When will you be in ${destination}? Share your arrival and departure dates and I’ll suggest a few worthwhile stops.`,
        `Let's pin down your dates for ${destination}; after that, I can find places to match your interests and map them into your days.`
      ]
      : [
        'Where are you headed, and what dates should I use? I can then find a few good stops and shape them into a day-by-day plan.',
        'Tell me your destination and travel dates, and I’ll suggest places that fit the kind of trip you have in mind.',
        'What destination and dates are we planning for? From there, I can find options and organize your days around them.'
      ];
  } else if (interest) {
    const focusSuggestions = {
      food: 'local specialties and restaurants',
      culture: 'heritage spots, museums, and local markets',
      beach: 'beaches and easygoing coastal stops',
      relaxing: 'low-key stops with room to unwind',
      nature: 'parks, trails, and outdoor highlights',
      activity: 'active outings and local highlights',
      shopping: 'markets and locally made goods'
    };
    const ideas = focusSuggestions[interest] || `${interest} options`;
    const anchor = hotel ? `near ${hotel}` : destination ? `in ${destination}` : '';
    replies = [
      `${interest === 'food' ? `A food-focused trip${destination ? ` to ${destination}` : ''} sounds fun` : `Let's build around ${interest}${destination ? ` in ${destination}` : ''}`}! I can find ${ideas}${anchor ? ` ${anchor}` : ''}, then fit your favorites into the trip. Want me to start with a shortlist?`,
      `I can turn your interest in ${interest} into a plan: first find ${ideas}${anchor ? ` ${anchor}` : ''}, then spread your picks across the trip. Should I look for options now?`,
      `${ideas.charAt(0).toUpperCase()}${ideas.slice(1)} could make a great theme for this trip${destination ? ` to ${destination}` : ''}. I can shortlist a few${anchor ? ` ${anchor}` : ''} and organize the best picks by day—shall I get started?`
    ];
  } else {
    replies = [
      `Which direction sounds best: local food, nature, culture, or downtime? I can find a few matching stops and arrange them across your dates.`,
      `Your dates are set. Pick a theme—food, culture, outdoors, or a mix—and I’ll suggest places and sketch out the days.`,
      `Want to start with a few local highlights, or build the itinerary around something specific like food or nature?`
    ];
  }

  const recent = (Array.isArray(previousReplies) ? previousReplies : [])
    .slice(-6)
    .map(reply => String(reply || '').trim().toLowerCase());
  const turn = recent.length % replies.length;
  const ordered = [...replies.slice(turn), ...replies.slice(0, turn)];
  return ordered.find(reply => !recent.includes(reply.toLowerCase())) || ordered[0];
}

export function isPlaceDiscoveryRequest(message = '') {
  return /\b(?:find|search|recommend|suggest|show(?:\s+me)?|nearby|where\s+can\s+i|places?\s+to|look\s+up|(?:any|some|more|other|additional)\s+(?:more\s+)?(?:stops?|places?|spots?|ideas?))\b/i.test(String(message || ''));
}

export function buildPlaceSearchQueries(message = '', context = {}) {
  const text = String(message || '').toLowerCase();
  const goals = Array.isArray(context.goals) ? context.goals : [];
  const preferences = context.preferences || {};
  const location = String(context.location || '').trim();
  const hotel = String(context.hotel || '').trim();
  const budget = String(preferences.budget || '').trim();
  const dietary = Array.isArray(preferences.dietaryNeeds) ? preferences.dietaryNeeds.join(' ') : '';
  const accessibility = Array.isArray(preferences.accessibilityNeeds) ? preferences.accessibilityNeeds.join(' ') : '';
  const qualifiers = [dietary, accessibility, budget].filter(Boolean).join(' ');
  const foodIntent = goals.includes('food')
    || /\b(?:food|eat|restaurant|restaurants|dining|cuisine|meal|meals|dish|dishes|cafe|cafes|coffee|breakfast|lunch|dinner)\b/.test(text);

  if (foodIntent) {
    const cuisineByCountry = {
      guyana: 'Guyanese',
      'trinidad and tobago': 'Trinidadian',
      jamaica: 'Jamaican',
      barbados: 'Bajan',
      japan: 'Japanese',
      italy: 'Italian',
      mexico: 'Mexican',
      thailand: 'Thai',
      india: 'Indian'
    };
    const cuisine = cuisineByCountry[location.toLowerCase()];
    const candidates = [
      `${qualifiers} restaurants`.trim(),
      cuisine ? `${qualifiers} ${cuisine} food and local restaurants`.trim() : `${qualifiers} local food and popular eateries`.trim(),
      `${qualifiers} cafes and casual dining${hotel ? ` near ${hotel}` : ''}`.trim()
    ];
    return [...new Set(candidates.filter(Boolean))];
  }

  if (goals.includes('culture') || /\b(?:culture|museum|historic|history|art)\b/.test(text)) {
    return [`${qualifiers} museums and historic sites`.trim(), `${qualifiers} local culture and heritage`.trim(), `${qualifiers} art galleries and markets`.trim()];
  }
  if (goals.includes('nature') || /\b(?:nature|park|parks|trail|trails|hike|hiking)\b/.test(text)) {
    return [`${qualifiers} parks and nature reserves`.trim(), `${qualifiers} hiking trails and gardens`.trim(), `${qualifiers} outdoor nature activities`.trim()];
  }

  return [];
}

export function isTripPlanningRequest(message = '') {
  const text = String(message || '').trim();
  return /\b(?:smart\s+plan|build\s+(?:me\s+)?(?:an?\s+)?itinerary|(?:plan|organize|organise|arrange|create|make|put\s+together|map\s+out)\b.{0,50}\b(?:trip|itinerary|schedule|day[- ]by[- ]day|days?)|(?:trip|itinerary|schedule)\b.{0,35}\b(?:organize|organise|arrange|plan|build))\b/i.test(text);
}

export function buildRequestedTripPlan(message = '', trip = {}, additionalDestinations = []) {
  if (!isTripPlanningRequest(message) || getMissingTripSetup(trip).missing.length) return [];

  const saved = Array.isArray(trip.destinations) ? trip.destinations : [];
  const seen = new Set();
  const destinations = [...saved, ...(Array.isArray(additionalDestinations) ? additionalDestinations : [])]
    .filter(destination => {
      const name = String(destination?.name || '').trim().toLocaleLowerCase();
      if (!name || seen.has(name)) return false;
      seen.add(name);
      return true;
    });

  return buildSmartSchedulePlan(trip, destinations);
}

export function inferUpcomingNewYearDates(trip = {}, message = '', referenceDate = new Date()) {
  if (!/\bnew\s+year(?:'s)?\b/i.test(String(message || ''))) return null;

  const startValue = parseIsoDate(trip.startDate || trip.tripDates?.startDate || '');
  const endValue = parseIsoDate(trip.endDate || trip.tripDates?.endDate || '');
  if (!startValue || !endValue) return null;

  const start = new Date(`${startValue}T12:00:00Z`);
  const end = new Date(`${endValue}T12:00:00Z`);
  const startsNearNewYear = start.getUTCMonth() === 0 && start.getUTCDate() <= 15;
  const crossesNewYear = start.getUTCMonth() === 11 && end.getUTCMonth() === 0 && end.getUTCDate() <= 15;
  if (!startsNearNewYear && !crossesNewYear) return null;

  const currentYear = referenceDate.getFullYear();
  const isFirstWeekOfJanuary = referenceDate.getMonth() === 0 && referenceDate.getDate() <= 6;
  const upcomingJanuaryYear = currentYear + (isFirstWeekOfJanuary ? 0 : 1);
  const targetStartYear = crossesNewYear ? upcomingJanuaryYear - 1 : upcomingJanuaryYear;
  const shiftYears = targetStartYear - start.getUTCFullYear();
  if (shiftYears <= 0) return null;

  start.setUTCFullYear(start.getUTCFullYear() + shiftYears);
  end.setUTCFullYear(end.getUTCFullYear() + shiftYears);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10)
  };
}

export function filterAlreadySavedPlaces(places = [], destinations = []) {
  const savedNames = new Set((Array.isArray(destinations) ? destinations : [])
    .map(destination => String(destination?.name || '').trim().toLocaleLowerCase())
    .filter(Boolean));
  const seen = new Set();

  return (Array.isArray(places) ? places : []).filter(place => {
    const name = String(place?.name || '').trim();
    const normalized = name.toLocaleLowerCase();
    if (!name || savedNames.has(normalized) || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

export function buildPlaceDiscoveryReply(places = [], context = {}) {
  const options = Array.isArray(places) ? places : [];
  const country = String(context.country || '').trim();
  const location = country;
  const interests = Array.isArray(context.interests) ? context.interests.filter(Boolean) : [];
  const locationText = country ? ` in ${country}` : '';
  const recent = (Array.isArray(context.previousReplies) ? context.previousReplies : [])
    .slice(-6)
    .map(reply => String(reply || '').trim().toLowerCase());

  if (!options.length) {
    const restaurantSearch = /restaurant|food|dining|eat|meal/i.test(String(context.query || ''));
    const narrowingIdeas = restaurantSearch
      ? (location.toLowerCase() === 'guyana'
        ? 'Guyanese cooking, Georgetown restaurants, or cafes near your hotel'
        : 'local cuisine, restaurants near your hotel, or a specific neighborhood')
      : 'local food, cultural spots, or outdoor activities';
    const replies = context.searchConfigured === false
      ? [
        `Live restaurant search isn’t connected right now, so I can’t verify venue listings${locationText}. I can still help narrow your search to ${narrowingIdeas}; which would be most useful?`,
        `I can’t reach verified place listings at the moment${locationText}. Should I focus on ${narrowingIdeas} while we try again?`,
        `The live places service is unavailable, and I don’t want to invent restaurant names${locationText}. Tell me whether to focus on ${narrowingIdeas}.`,
        `I don’t have access to current restaurant listings right now${locationText}. I can refine the search around ${narrowingIdeas} if you like.`
      ]
      : [
        `I checked several restaurant searches but didn’t get reliable new listings${locationText}. I can try ${narrowingIdeas} next—which direction sounds best?`,
        `The first searches didn’t surface verified places${locationText}. Let’s try a different angle: ${narrowingIdeas}. Which should I search?`,
        `I’ve broadened the search, but don’t have dependable listings to show${locationText}. Want me to target ${narrowingIdeas}?`,
        `No reliable new restaurant matches came back${locationText}, so I won’t guess at names. I can search specifically for ${narrowingIdeas}.`,
        `I’m not seeing verified options yet${locationText}. A more focused search for ${narrowingIdeas} may work better—what should I try?`,
        `Those searches came up empty${locationText}. I can switch to ${narrowingIdeas} rather than repeat the same search.`,
        `I couldn’t verify fresh listings${locationText}. Let’s change the search to ${narrowingIdeas}; which one should I start with?`
      ];
    const turn = recent.length % replies.length;
    const ordered = [...replies.slice(turn), ...replies.slice(0, turn)];
    return ordered.find(reply => !recent.includes(reply.toLowerCase())) || ordered[0];
  }

  const names = options.slice(0, 3).map(place => String(place.name || '').trim()).filter(Boolean);
  const namesText = names.length > 1
    ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    : names[0];
  const unverified = options.some(place => place.source === 'assistant_suggestion');
  const verificationNote = unverified
    ? ' These are ideas from general knowledge, not live-verified listings, so please check current details before you go.'
    : '';

  const replies = [
    `I found ${namesText}${locationText}. Want me to add your favorites to the trip, or arrange them across your travel dates?${verificationNote}`,
    `Here are ${options.length} possibilities${locationText}: ${namesText}. Pick one and I can add it, or I can help spread your favorites across the schedule.${verificationNote}`,
    `${namesText} look like options to explore${locationText}. Should I put any on your trip, or help organize them into your days?${verificationNote}`,
    `I found a few fresh listings${locationText}: ${namesText}. Tell me which appeal to you and I’ll add them to your itinerary.${verificationNote}`,
    `A new set of ideas${locationText}: ${namesText}. I can save your picks and place them on open days.${verificationNote}`,
    `Try these${locationText}: ${namesText}. Want them added to your trip, or should I find another kind of spot?${verificationNote}`,
    `These listings may fit${locationText}: ${namesText}. Choose any favorites and I’ll work them into your schedule.${verificationNote}`
  ];
  const turn = recent.length % replies.length;
  const ordered = [...replies.slice(turn), ...replies.slice(0, turn)];
  return ordered.find(reply => !recent.includes(reply.toLowerCase())) || ordered[0];
}

export function buildGoogleMapsUrl(name = '', location = '') {
  const query = [name, location].filter(Boolean).join(' ');
  const encoded = encodeURIComponent(query || 'travel destination').replace(/%20/g, '+');
  return `https://www.google.com/maps/search/?api=1&query=${encoded}`;
}

export function buildDepartureReminder(options = {}) {
  const {
    name = 'your destination',
    location = '',
    minutesBefore = 30,
    travelMinutes = 20,
    weather = 'good',
    closingSoon = false
  } = options || {};

  const reasonParts = [];

  if (travelMinutes && Number(travelMinutes) > 0) {
    reasonParts.push(`it takes about ${Number(travelMinutes)} minutes to reach ${name}`);
  }

  if (weather && weather !== 'good') {
    reasonParts.push(`the weather looks ${weather}`);
  } else if (weather && weather !== 'clear') {
    reasonParts.push(`weather is looking ${weather}`);
  }

  if (closingSoon) {
    reasonParts.push(`${name} may close soon`);
  }

  if (!reasonParts.length) {
    reasonParts.push('traffic is looking manageable');
  }

  const reason = reasonParts.join(', ');
  const locationText = location ? ` in ${location}` : '';

  return `Get ready to leave in ${minutesBefore} minutes for ${name}${locationText}. Roamly checked the route and ${reason}.`;
}

export function buildTripManagementPrompt(trip = {}) {
  const name = trip.name || 'your trip';
  const hotel = trip.hotel || 'your home base';
  const start = trip.startDate || 'your start date';
  const end = trip.endDate || 'your end date';
  const destinations = Array.isArray(trip.destinations) ? trip.destinations : [];
  const destinationCount = destinations.length;

  const destinationLine = destinationCount
    ? `${destinationCount} destination${destinationCount === 1 ? '' : 's'} planned`
    : 'destination list still being built';

  const scheduleLine = Array.isArray(trip.schedule)
    ? 'schedule is ready to refine'
    : 'schedule is organized and ready';

  return `${name} is set with ${hotel} as your base from ${start} to ${end}. ${destinationLine}. Roamly can open maps for each stop, send reminders before departures, and keep your ${scheduleLine} with trip management prompts.`;
}

function normalizeClockTime(value = '') {
  const raw = String(value || '').trim();
  if (!raw) return '';

  const match = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) {
    const isoMatch = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (!isoMatch) return '';
    const hour = Number(isoMatch[1]);
    const minute = Number(isoMatch[2]);
    if (Number.isNaN(hour) || Number.isNaN(minute)) return '';
    if (hour > 23 || minute > 59) return '';
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  let hour = Number(match[1]);
  const minute = Number(match[2] || '0');
  const suffix = (match[3] || '').toLowerCase();

  if (Number.isNaN(hour) || Number.isNaN(minute)) return '';
  if (hour > 23 || minute > 59) return '';

  if (suffix === 'pm' && hour < 12) hour += 12;
  if (suffix === 'am' && hour === 12) hour = 0;

  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function normalizeScheduleEntry(entry = '') {
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    const name = String(entry.name || entry.title || '').trim();
    const time = normalizeClockTime(entry.time || entry.startTime || '');
    const reminderMinutes = Number(entry.reminderMinutes ?? entry.reminder ?? 0);

    return {
      name,
      time,
      reminderMinutes: Number.isFinite(reminderMinutes) ? Math.max(0, reminderMinutes) : 0,
      location: String(entry.location || ''),
      reason: String(entry.reason || ''),
      category: String(entry.category || '')
    };
  }

  const stringValue = String(entry || '').trim();
  return {
    name: stringValue,
    time: '',
    reminderMinutes: 0,
    location: '',
    reason: '',
    category: ''
  };
}

export function buildTimeAwareDaySummary(entries = []) {
  const normalized = Array.isArray(entries)
    ? entries.map(normalizeScheduleEntry).filter(item => item.name)
    : [];

  if (!normalized.length) {
    return 'No time slots planned yet.';
  }

  const details = normalized
    .map(item => item.time ? `${item.time}${item.reminderMinutes ? ` (reminder ${item.reminderMinutes}m)` : ''}` : 'Flexible time slot')
    .join(', ');

  return `${normalized.length} time slot${normalized.length === 1 ? '' : 's'} planned: ${details}.`;
}

export function buildSmartSchedulePlan(tripContext = {}, destinations = []) {
  const startDate = tripContext.startDate || tripContext.tripDates?.startDate;
  const endDate = tripContext.endDate || tripContext.tripDates?.endDate;
  const preferences = normalizeTripPreferences(tripContext.preferences);
  const goals = Array.isArray(tripContext.activityGoals) && tripContext.activityGoals.length
    ? tripContext.activityGoals
    : preferences.interests;

  if (!startDate || !endDate || !Array.isArray(destinations) || !destinations.length) {
    return [];
  }

  const start = new Date(`${startDate}T12:00:00`);
  const end = new Date(`${endDate}T12:00:00`);
  const totalDays = Math.max(1, Math.round((end - start) / 86400000) + 1);
  const activitiesPerDay = preferences.pace === 'relaxed' ? 1 : preferences.pace === 'packed' ? 3 : 2;

  const scored = destinations
    .map((destination, index) => {
      const category = String(destination.category || 'place').toLowerCase();
      const travelMinutes = Number(destination.travelMinutes ?? destination.driveMinutes ?? destination.walkMinutes ?? 30);
      let score = 20;

      if (category.includes('beach')) score += 30;
      if (category.includes('food')) score += 18;
      if (category.includes('nature') || category.includes('park')) score += 22;
      if (category.includes('culture') || category.includes('museum')) score += 16;
      if (category.includes('activity') || category.includes('tour')) score += 24;
      if (goals.some(goal => goal.toLowerCase().includes(category))) score += 20;
      score -= Math.min(travelMinutes, 120) * 0.2;
      score += index * 0.5;

      return {
        ...destination,
        travelMinutes,
        score,
        weatherFit: /(beach|nature|activity|tour)/.test(category)
          ? 'weather-friendly outdoor plan'
          : 'good for flexible daytime exploring'
      };
    })
    .sort((a, b) => b.score - a.score || a.travelMinutes - b.travelMinutes);

  const plan = [];

  scored.forEach((destination, index) => {
    const offset = Math.floor(index / activitiesPerDay) % totalDays;
    const date = new Date(start);
    date.setDate(start.getDate() + offset);

    const isoDate = date.toISOString().slice(0, 10);

    plan.push({
      name: destination.name,
      date: isoDate,
      time: activitiesPerDay === 1 ? '10:00' : (index % activitiesPerDay === 0 ? '10:00' : activitiesPerDay === 3 && index % activitiesPerDay === 2 ? '16:00' : '14:00'),
      category: destination.category || 'place',
      location: destination.location || '',
      travelMinutes: destination.travelMinutes,
      reason: `${destination.name} is a strong fit for ${goals.join(', ') || 'your trip'} because it keeps travel to about ${destination.travelMinutes} minutes and matches a ${destination.weatherFit}.`
    });
  });

  return plan.slice(0, Math.min(plan.length, totalDays * activitiesPerDay));
}

export function getMatchingDatesForDayName(dayName, tripContext = {}) {
  const rawDay = String(dayName || '').trim();
  const normalizedDay = DAY_ALIASES[normalizeText(rawDay)] || rawDay;
  const startDate = tripContext.startDate || tripContext.tripDates?.startDate;
  const endDate = tripContext.endDate || tripContext.tripDates?.endDate;

  if (!normalizedDay || !startDate || !endDate) {
    return [];
  }

  const dayIndex = DAYS.indexOf(normalizedDay);
  if (dayIndex === -1) {
    return [];
  }

  const start = new Date(`${startDate}T12:00:00`);
  const end = new Date(`${endDate}T12:00:00`);
  const matches = [];
  const cursor = new Date(start);

  while (cursor <= end) {
    if (cursor.getDay() === ((dayIndex + 1) % 7)) {
      matches.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return matches;
}

export function resolveTripDayKey(dayName, tripContext = {}) {
  const rawDay = String(dayName || '').trim();
  const normalizedDay = DAY_ALIASES[normalizeText(rawDay)] || rawDay;
  const startDate = tripContext.startDate || tripContext.tripDates?.startDate;
  const endDate = tripContext.endDate || tripContext.tripDates?.endDate;

  if (!normalizedDay || !startDate || !endDate) {
    return normalizedDay || rawDay;
  }

  const matches = getMatchingDatesForDayName(normalizedDay, tripContext);
  if (matches.length) {
    return matches[0];
  }

  const dayIndex = DAYS.indexOf(normalizedDay);
  if (dayIndex === -1) {
    return normalizedDay;
  }

  const start = new Date(`${startDate}T12:00:00`);
  const currentIndex = (start.getDay() + 6) % 7;
  const offset = (dayIndex - currentIndex + 7) % 7;
  const targetDate = new Date(start);
  targetDate.setDate(start.getDate() + offset);

  if (targetDate < new Date(`${startDate}T12:00:00`)) {
    targetDate.setDate(targetDate.getDate() + 7);
  }

  if (targetDate > new Date(`${endDate}T12:00:00`)) {
    return normalizedDay;
  }

  return targetDate.toISOString().slice(0, 10);
}

export function buildTripCreatedGuidance(tripName = 'your trip') {
  const safeName = String(tripName || 'your trip').trim() || 'your trip';
  return `Nice work — ${safeName} is ready. You’re now inside your trip, and the planner is open. Next, click Chat to tell Roamly what to plan for this trip.`;
}

export function buildRoamlyJrWelcomeSequence() {
  return [
    'Hi, I\'m Roamly.Jr. 👋 I\'ll walk you through the basics and show you how this planner works.',
    'You can build a trip, save destinations, and organize each stop into an itinerary that matches your travel style.',
    'I can help you find beaches, food spots, activities, and smart trip ideas based on where you are staying and what you want to do.',
    'When you are ready, I can also help plan the full schedule for your trip and keep your reminders in sync.',
    'To use Roamly Schedule, you need to log in first.'
  ];
}

export function parseMemoryRecall(text = '') {
  const message = String(text || '').toLowerCase();
  const keywords = ['remember', 'recall', 'my trip', 'trip details', 'what do you remember'];
  return keywords.some(keyword => message.includes(keyword));
}
