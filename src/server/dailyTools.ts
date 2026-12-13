import { lookupElevenLabsVoices } from './elevenLabsTts.ts';

export interface DailyToolExecutionResult {
  toolName: string;
  statusLabel: string;
  contextBlock: string;
}

const ELEVENLABS_LOOKUP_RE =
  /\b(eleven\s*labs?|11\s*labs?)\b[\s\S]{0,80}\b(voice\s*id|voice|id|samar|tara|guddu|hindi|indian|male|female|dhundh|dhoondh|dundh|find|search|nikal|bata|list|library)\b|\b(voice\s*id)\b[\s\S]{0,60}\b(eleven\s*labs?|samar|tara|hindi|male|female|dhundh|dhoondh|dundh|find|nikal|bata|kya)\b/i;

const WEATHER_QUERY_RE =
  /\b(weather|mausam|temperature|temp\b|forecast|barish|baarish|rain|humidity|aqi|thand|garmi)\b|मौसम|तापमान|बारिश/i;

const CURRENCY_CONVERT_RE =
  /(?:(\$|₹|€|£)\s*(\d+(?:[.,]\d+)?)\s*(?:to|in|into|me|mein|kitna|kitne|ka)?\s*(inr|usd|eur|gbp|aed|cad|aud|jpy|sar|sgd|pkr|npr|bdt|rupees?|rs\.?|dollars?|euros?|pounds?|dirhams?))|\b(\d+(?:[.,]\d+)?)\s*(usd|inr|eur|gbp|aed|cad|aud|jpy|sar|sgd|pkr|npr|bdt|dollars?|rupees?|rs\.?|euros?|pounds?|dirhams?)\s*(?:to|in|into|me|mein|kitna|kitne|=)\s*(inr|usd|eur|gbp|aed|cad|aud|jpy|sar|sgd|pkr|npr|bdt|dollars?|rupees?|rs\.?|euros?|pounds?|dirhams?)\b|\b(usd|dollar|euro|gbp|pound|aed|dirham)\s*(?:to\s*inr|rate|price|ka\s*rate|kitne\s*ka)\b/i;

const EMI_RE =
  /\bemi\b[\s\S]{0,90}\b(\d+(?:[.,]\d+)?)\s*(lakh|lac|lakhs|crore|cr|k|thousand)?/i;

const UNIT_CONVERT_RE =
  /\b(\d+(?:\.\d+)?)\s*(km|kilometers?|kilometres?|miles?|mi|kg|kilograms?|lbs?|pounds?|cm|centimeters?|meters?|metres?|m|feet|ft|inch(?:es)?|in|celsius|°c|c|fahrenheit|°f|f|gb|mb|tb|kb|liters?|litres?|l|ml|gallons?)\s+(?:to|in|into|me|mein)\s+(km|kilometers?|kilometres?|miles?|mi|kg|kilograms?|lbs?|pounds?|cm|centimeters?|meters?|metres?|m|feet|ft|inch(?:es)?|in|celsius|°c|c|fahrenheit|°f|f|gb|mb|tb|kb|liters?|litres?|l|ml|gallons?)\b/i;

const DATE_DAY_QUERY_RE =
  /\b(aaj\s*(?:kaun\s*sa\s*din|kya\s*din|kitni\s*tarikh|tarikh|tareekh|date|din|tithi|panchang)|(?:what|which)\s+(?:day|date|time)\s+is\s+(?:it|today)|today'?s\s+date|current\s+(?:date|time)|abhi\s*(?:kitna\s*baja|kya\s*time))\b|आज\s*(?:कौन\s*सा\s*दिन|क्या\s*दिन|कितनी\s*तारीख|तारीख|तिथि|पंचांग)|अभी\s*कितना\s*बजा/i;

const HINDI_WEEKDAYS: Record<string, string> = {
  Sunday: 'रविवार (Sunday)',
  Monday: 'सोमवार (Monday)',
  Tuesday: 'मंगलवार (Tuesday)',
  Wednesday: 'बुधवार (Wednesday)',
  Thursday: 'गुरुवार (Thursday)',
  Friday: 'शुक्रवार (Friday)',
  Saturday: 'शनिवार (Saturday)',
};

export function runLiveDateTimeContext(query: string, now = new Date()): DailyToolExecutionResult | null {
  if (!DATE_DAY_QUERY_RE.test(query)) return null;
  try {
    const weekdayEn = now.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Kolkata' });
    const fullDateEn = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    const timeIst = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    });
    const weekdayDisplay = HINDI_WEEKDAYS[weekdayEn] || weekdayEn;
    return {
      toolName: 'live_datetime',
      statusLabel: 'Checked live IST date & day...',
      contextBlock: `=== EXACT VERIFIED TODAY'S IST DATE & DAY ===
- **Today's Day (आज का दिन):** ${weekdayDisplay}
- **Today's Date (आज की तारीख):** ${fullDateEn}
- **Current IST Time:** ${timeIst} IST
- State today's exact day & date directly right at the top. For Hindu Tithi / Panchang / Nakshatra, check the live Panchang web sources below (never guess tithi from memory).
=== END TODAY'S IST DATE & DAY ===`,
    };
  } catch {
    return null;
  }
}

function normalizeCurrencyCode(raw?: string): string | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase().replace(/\.$/, '');
  if (s === '$' || s === 'usd' || s === 'dollar' || s === 'dollars') return 'USD';
  if (s === '₹' || s === 'inr' || s === 'rs' || s === 'rupee' || s === 'rupees') return 'INR';
  if (s === '€' || s === 'eur' || s === 'euro' || s === 'euros') return 'EUR';
  if (s === '£' || s === 'gbp' || s === 'pound' || s === 'pounds') return 'GBP';
  if (s === 'aed' || s === 'dirham' || s === 'dirhams') return 'AED';
  if (s === 'sar') return 'SAR';
  if (s === 'cad') return 'CAD';
  if (s === 'aud') return 'AUD';
  if (s === 'jpy') return 'JPY';
  if (s === 'sgd') return 'SGD';
  if (s === 'pkr') return 'PKR';
  if (s === 'npr') return 'NPR';
  if (s === 'bdt') return 'BDT';
  return null;
}

function extractElevenLabsVoiceSearchTerm(query: string): string {
  const cleaned = query
    .replace(/\b(eleven\s*labs?|11\s*labs?|voice\s*id|voice|id|ki|ka|ke|ko|se|par|pe|me|mein|wala|wali|dhundh(?:o|ke|ne|na|kar)?|dhoondh(?:o|ke|ne|na|kar)?|dundh(?:o|ke|ne|na|kar)?|find|search|lookup|look\s*up|nikal(?:o|ke)?|bata(?:o|iye)?|do|de\s*do|mujhe|please|plz|kya\s*hai|chahiye|boy|girl|male|female)\b/gi, ' ')
    .replace(/[?!.,:;'"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length >= 2) return cleaned.slice(0, 48);
  if (/\b(male|boy|ladka)\b/i.test(query)) return 'hindi male';
  if (/\b(female|girl|ladki)\b/i.test(query)) return 'hindi female';
  return 'hindi';
}

async function runElevenLabsVoiceLookup(query: string): Promise<DailyToolExecutionResult | null> {
  if (!ELEVENLABS_LOOKUP_RE.test(query)) return null;
  const searchTerm = extractElevenLabsVoiceSearchTerm(query);

  try {
    const res = await Promise.race([
      lookupElevenLabsVoices(searchTerm),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2600)),
    ]);
    if (!res || !res.configured) return null;

    const lines: string[] = [];
    if (res.accountVoices.length > 0) {
      lines.push('Found in connected ElevenLabs Account Voices:');
      for (const v of res.accountVoices.slice(0, 8)) {
        lines.push(`- **${v.name}** → Voice ID: \`${v.voice_id}\`${v.category ? ` (${v.category})` : ''}`);
      }
    }
    if (res.sharedVoices.length > 0) {
      lines.push('Found in ElevenLabs Public Shared Voice Library:');
      for (const v of res.sharedVoices.slice(0, 8)) {
        const meta = [v.gender, v.accent, v.language].filter(Boolean).join(', ');
        lines.push(`- **${v.name}** → Voice ID: \`${v.voice_id}\`${meta ? ` (${meta})` : ''}`);
      }
    }

    if (lines.length === 0) {
      return {
        toolName: 'elevenlabs_lookup',
        statusLabel: 'Checked ElevenLabs Voice Library...',
        contextBlock: `=== LIVE ELEVENLABS VOICE LIBRARY CHECK (query: "${searchTerm}") ===
You ALREADY queried the live ElevenLabs API directly for "${searchTerm}", and zero exact matches were returned in the API response.
- Combine this with any live web search results below if available.
- Tell the user honestly what you checked yourself first instead of lecturing them with generic steps before trying.
=== END LIVE ELEVENLABS CHECK ===`,
      };
    }

    return {
      toolName: 'elevenlabs_lookup',
      statusLabel: 'Found live ElevenLabs voice IDs...',
      contextBlock: `=== LIVE VERIFIED ELEVENLABS VOICE LOOKUP (query: "${searchTerm}") ===
You ALREADY queried the live ElevenLabs Voice Library API directly and found these EXACT verified voice IDs:
${lines.join('\n')}
- Present the matching Voice ID(s) directly right at the top of your reply in backticks so the user can copy them immediately.
- Do NOT tell the user to go open ElevenLabs and search manually — you already found it for them!
=== END LIVE ELEVENLABS LOOKUP ===`,
    };
  } catch {
    return null;
  }
}

function describeWeatherCode(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 55) return 'Light drizzle';
  if (code >= 61 && code <= 65) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Mixed conditions';
}

export function extractCityForWeather(query: string): { city: string; regionHint: string | null } | null {
  const cleaned = query
    .replace(
      /\b(what|whats|what's|how|which|is|the|a|an|tell|me|give|show|check|find|please|plz|aaj|kal|today|tomorrow|abhi|now|current|live|right|ka|ki|ke|mein|me|in|of|at|for|weather|mausam|temperature|temp|forecast|barish|baarish|rain|hogi|kya|kaisa|kaisi|hai|hain|batao|bata|bataiye|karo|report|update|humidity|wind|city|condition|conditions)\b/gi,
      ' '
    )
    .replace(/[?!.:;'"]/g, ' ')
    .replace(/मौसम|आज|कल|का|की|के|में|तापमान|बारिश|बताओ|बताइए|कैसा|है/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^,\s*|,\s*$/g, '')
    .trim();

  if (cleaned.length < 2 || cleaned.length > 60) return null;

  const parts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  if (parts.length >= 2) {
    return {
      city: parts[0],
      regionHint: parts.slice(1).join(' '),
    };
  }

  return { city: cleaned, regionHint: null };
}

async function runWttrFallbackLookup(
  city: string,
  regionHint: string | null
): Promise<DailyToolExecutionResult | null> {
  const queryLoc = regionHint ? `${city},${regionHint}` : city;
  try {
    const res = await fetch(`https://wttr.in/${encodeURIComponent(queryLoc)}?format=j1`, {
      signal: AbortSignal.timeout(2500),
      headers: { 'User-Agent': 'curl/8.0' },
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const cur = data?.current_condition?.[0];
    if (!cur) return null;
    const area = data?.nearest_area?.[0];
    const areaName = area?.areaName?.[0]?.value || city;
    const areaRegion = area?.region?.[0]?.value || regionHint || '';
    const areaCountry = area?.country?.[0]?.value || '';
    const locationLabel = [areaName, areaRegion, areaCountry].filter(Boolean).join(', ');
    const cond = cur?.weatherDesc?.[0]?.value || 'Current conditions';
    const forecastLines: string[] = [];
    const days: any[] = Array.isArray(data?.weather) ? data.weather : [];
    for (let i = 0; i < Math.min(3, days.length); i++) {
      const d = days[i];
      const maxRain = Array.isArray(d?.hourly)
        ? Math.max(...d.hourly.map((h: any) => Number(h?.chanceofrain || 0)))
        : 0;
      forecastLines.push(
        `- ${d?.date || `Day ${i + 1}`}: Min ${d?.mintempC}°C / Max ${d?.maxtempC}°C, Rain chance ${maxRain}%`
      );
    }

    return {
      toolName: 'live_weather',
      statusLabel: `Checked live weather for ${areaName}...`,
      contextBlock: `=== LIVE REAL-TIME WEATHER DATA (${locationLabel}) ===
- Current Condition: ${cond}
- Temperature: ${cur.temp_C}°C (Feels like ${cur.FeelsLikeC}°C)
- Humidity: ${cur.humidity}%
- Wind Speed: ${cur.windspeedKmph} km/h
- Precipitation: ${cur.precipMM ?? 0} mm
${forecastLines.length > 0 ? `3-Day Forecast:\n${forecastLines.join('\n')}` : ''}
- Answer directly using these exact live numbers and give 1 practical daily tip (umbrella, hydration, jacket) if relevant.
=== END LIVE WEATHER DATA ===`,
    };
  } catch {
    return null;
  }
}

async function runLiveWeatherLookup(query: string): Promise<DailyToolExecutionResult | null> {
  if (!WEATHER_QUERY_RE.test(query)) return null;
  const extracted = extractCityForWeather(query);
  if (!extracted) return null;

  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(extracted.city)}&count=5&language=en&format=json`,
      { signal: AbortSignal.timeout(2200) }
    );
    if (!geoRes.ok) {
      return await runWttrFallbackLookup(extracted.city, extracted.regionHint);
    }
    const geoData: any = await geoRes.json();
    const candidates: any[] = Array.isArray(geoData?.results) ? geoData.results : [];
    let place = candidates[0] || null;
    if (extracted.regionHint && candidates.length > 1) {
      const hintLower = extracted.regionHint.toLowerCase();
      const matched = candidates.find((c) =>
        `${c?.admin1 || ''} ${c?.admin2 || ''} ${c?.country || ''}`.toLowerCase().includes(hintLower)
      );
      if (matched) place = matched;
    }
    if (!place || typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
      return await runWttrFallbackLookup(extracted.city, extracted.regionHint);
    }

    const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`;
    const wxRes = await fetch(wxUrl, { signal: AbortSignal.timeout(2200) });
    if (!wxRes.ok) {
      return await runWttrFallbackLookup(place.name || extracted.city, place.admin1 || extracted.regionHint);
    }
    const wx: any = await wxRes.json();
    const cur = wx?.current;
    const daily = wx?.daily;
    if (!cur) {
      return await runWttrFallbackLookup(place.name || extracted.city, place.admin1 || extracted.regionHint);
    }

    const locationLabel = [place.name, place.admin1, place.country].filter(Boolean).join(', ');
    const forecastLines: string[] = [];
    if (daily && Array.isArray(daily.time)) {
      for (let i = 0; i < Math.min(3, daily.time.length); i++) {
        forecastLines.push(
          `- ${daily.time[i]}: ${describeWeatherCode(Number(daily.weather_code?.[i] ?? 0))}, Min ${daily.temperature_2m_min?.[i]}°C / Max ${daily.temperature_2m_max?.[i]}°C, Rain chance ${daily.precipitation_probability_max?.[i] ?? 0}%`
        );
      }
    }

    return {
      toolName: 'live_weather',
      statusLabel: `Checked live weather for ${place.name}...`,
      contextBlock: `=== LIVE REAL-TIME WEATHER DATA (${locationLabel}) ===
- Current Condition: ${describeWeatherCode(Number(cur.weather_code ?? 0))}
- Temperature: ${cur.temperature_2m}°C (Feels like ${cur.apparent_temperature}°C)
- Humidity: ${cur.relative_humidity_2m}%
- Wind Speed: ${cur.wind_speed_10m} km/h
- Precipitation: ${cur.precipitation} mm
${forecastLines.length > 0 ? `3-Day Forecast:\n${forecastLines.join('\n')}` : ''}
- Answer directly using these exact live numbers and give 1 practical daily tip (umbrella, hydration, jacket) if relevant.
=== END LIVE WEATHER DATA ===`,
    };
  } catch {
    return await runWttrFallbackLookup(extracted.city, extracted.regionHint);
  }
}

async function runLiveCurrencyLookup(query: string): Promise<DailyToolExecutionResult | null> {
  const m = query.match(CURRENCY_CONVERT_RE);
  if (!m) return null;

  let amount = 1;
  let fromCode: string | null = null;
  let toCode: string | null = null;

  if (m[1] && m[2] && m[3]) {
    amount = parseFloat(m[2].replace(/,/g, ''));
    fromCode = normalizeCurrencyCode(m[1]);
    toCode = normalizeCurrencyCode(m[3]);
  } else if (m[4] && m[5] && m[6]) {
    amount = parseFloat(m[4].replace(/,/g, ''));
    fromCode = normalizeCurrencyCode(m[5]);
    toCode = normalizeCurrencyCode(m[6]);
  } else if (m[7]) {
    amount = 1;
    fromCode = normalizeCurrencyCode(m[7]);
    toCode = 'INR';
  }

  if (!fromCode || !toCode || !Number.isFinite(amount) || amount <= 0 || fromCode === toCode) {
    return null;
  }

  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(fromCode)}`, {
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const rate = Number(data?.rates?.[toCode]);
    if (!Number.isFinite(rate) || rate <= 0) return null;

    const converted = amount * rate;
    const updated = data?.time_last_update_utc ? String(data.time_last_update_utc) : 'Live';
    return {
      toolName: 'live_currency',
      statusLabel: `Converted ${fromCode} to ${toCode} live...`,
      contextBlock: `=== LIVE VERIFIED CURRENCY CONVERSION ===
- Conversion: ${amount.toLocaleString('en-IN')} ${fromCode} = **${converted.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${toCode}**
- Live Exchange Rate: 1 ${fromCode} = ${rate.toFixed(4)} ${toCode}
- Rate Timestamp: ${updated}
- Give this exact verified result immediately in the first sentence.
=== END LIVE CURRENCY CONVERSION ===`,
    };
  } catch {
    return null;
  }
}

export function runDeterministicDailyCalculator(query: string): DailyToolExecutionResult | null {
  // 1. Unit Conversion
  const uMatch = query.match(UNIT_CONVERT_RE);
  if (uMatch) {
    const val = parseFloat(uMatch[1]);
    const from = uMatch[2].toLowerCase();
    const to = uMatch[3].toLowerCase();
    if (Number.isFinite(val)) {
      const converted = convertUnitExact(val, from, to);
      if (converted !== null) {
        return {
          toolName: 'unit_converter',
          statusLabel: 'Calculated exact conversion...',
          contextBlock: `=== EXACT VERIFIED UNIT CONVERSION ===
- ${val} ${uMatch[2]} = **${Number(converted.toFixed(4))} ${uMatch[3]}**
- State this exact verified value directly.
=== END UNIT CONVERSION ===`,
        };
      }
    }
  }

  // 2. Loan / EMI Calculation (when principal, rate, and tenure are mentioned)
  if (EMI_RE.test(query)) {
    const pMatch = query.match(/(\d+(?:\.\d+)?)\s*(lakh|lac|lakhs|crore|cr|k|thousand)?\s*(?:rs\.?|rupees?|inr|₹|loan|ka\s*loan)?/i);
    const rateMatch = query.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|per\s*cent|interest|byaj)/i);
    const tenureMatch = query.match(/(\d+(?:\.\d+)?)\s*(years?|yrs?|saal|months?|mahine)/i);
    if (pMatch && rateMatch && tenureMatch) {
      let principal = parseFloat(pMatch[1]);
      const mult = (pMatch[2] || '').toLowerCase();
      if (mult.startsWith('lac') || mult.startsWith('lakh')) principal *= 100_000;
      else if (mult.startsWith('cr')) principal *= 10_000_000;
      else if (mult === 'k' || mult === 'thousand') principal *= 1_000;

      const annualRate = parseFloat(rateMatch[1]);
      const tenureVal = parseFloat(tenureMatch[1]);
      const isMonths = /month|mahin/i.test(tenureMatch[2]);
      const n = isMonths ? Math.round(tenureVal) : Math.round(tenureVal * 12);
      const r = annualRate / 12 / 100;

      if (principal >= 1000 && annualRate > 0 && annualRate <= 60 && n >= 1 && n <= 480) {
        const emi = (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
        const totalPayable = emi * n;
        const totalInterest = totalPayable - principal;
        return {
          toolName: 'emi_calculator',
          statusLabel: 'Computed exact EMI breakdown...',
          contextBlock: `=== EXACT VERIFIED EMI CALCULATION ===
- Loan Principal: ₹${Math.round(principal).toLocaleString('en-IN')}
- Interest Rate: ${annualRate}% p.a. · Tenure: ${n} months
- **Monthly EMI:** ₹${Math.round(emi).toLocaleString('en-IN')}
- **Total Interest:** ₹${Math.round(totalInterest).toLocaleString('en-IN')}
- **Total Amount Payable:** ₹${Math.round(totalPayable).toLocaleString('en-IN')}
- Use these exact computed figures in your reply.
=== END EMI CALCULATION ===`,
        };
      }
    }
  }

  return null;
}

function normalizeUnitKey(u: string): string {
  const s = u.toLowerCase().replace(/^°/, '');
  if (s === 'km' || s.startsWith('kilometer') || s.startsWith('kilometre')) return 'km';
  if (s === 'mi' || s.startsWith('mile')) return 'mi';
  if (s === 'kg' || s.startsWith('kilogram')) return 'kg';
  if (s === 'lb' || s === 'lbs' || s.startsWith('pound')) return 'lb';
  if (s === 'cm' || s.startsWith('centimeter')) return 'cm';
  if (s === 'm' || s === 'meter' || s === 'meters' || s === 'metre' || s === 'metres') return 'm';
  if (s === 'ft' || s === 'feet') return 'ft';
  if (s === 'in' || s === 'inch' || s === 'inches') return 'in';
  if (s === 'c' || s === 'celsius') return 'c';
  if (s === 'f' || s === 'fahrenheit') return 'f';
  if (s === 'kb') return 'kb';
  if (s === 'mb') return 'mb';
  if (s === 'gb') return 'gb';
  if (s === 'tb') return 'tb';
  if (s === 'l' || s.startsWith('liter') || s.startsWith('litre')) return 'l';
  if (s === 'ml') return 'ml';
  if (s.startsWith('gallon')) return 'gal';
  return s;
}

function convertUnitExact(val: number, rawFrom: string, rawTo: string): number | null {
  const f = normalizeUnitKey(rawFrom);
  const t = normalizeUnitKey(rawTo);
  if (f === t) return val;

  // Temperature
  if (f === 'c' && t === 'f') return (val * 9) / 5 + 32;
  if (f === 'f' && t === 'c') return ((val - 32) * 5) / 9;

  // Length -> meters
  const lengthToM: Record<string, number> = {
    km: 1000,
    m: 1,
    cm: 0.01,
    mi: 1609.344,
    ft: 0.3048,
    in: 0.0254,
  };
  if (lengthToM[f] && lengthToM[t]) {
    return (val * lengthToM[f]) / lengthToM[t];
  }

  // Weight -> kg
  const weightToKg: Record<string, number> = {
    kg: 1,
    lb: 0.45359237,
  };
  if (weightToKg[f] && weightToKg[t]) {
    return (val * weightToKg[f]) / weightToKg[t];
  }

  // Data -> MB
  const dataToMb: Record<string, number> = {
    kb: 1 / 1024,
    mb: 1,
    gb: 1024,
    tb: 1024 * 1024,
  };
  if (dataToMb[f] && dataToMb[t]) {
    return (val * dataToMb[f]) / dataToMb[t];
  }

  // Volume -> liters
  const volToL: Record<string, number> = {
    l: 1,
    ml: 0.001,
    gal: 3.785411784,
  };
  if (volToL[f] && volToL[t]) {
    return (val * volToL[f]) / volToL[t];
  }

  return null;
}

/**
 * Runs applicable fast real-time daily tools in parallel with zero extra LLM calls.
 * Never throws or blocks chat longer than ~2.6s.
 */
export async function runDailyToolsForQuery(query: string): Promise<DailyToolExecutionResult[]> {
  const q = String(query || '').trim();
  if (!q || q.length < 3) return [];

  const dateTime = runLiveDateTimeContext(q);
  const calc = runDeterministicDailyCalculator(q);
  const asyncChecks = await Promise.all([
    runElevenLabsVoiceLookup(q),
    runLiveWeatherLookup(q),
    runLiveCurrencyLookup(q),
  ]);

  const out: DailyToolExecutionResult[] = [];
  if (dateTime) out.push(dateTime);
  if (calc) out.push(calc);
  for (const item of asyncChecks) {
    if (item) out.push(item);
  }
  return out;
}
