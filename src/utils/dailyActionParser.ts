export type DailyActionType =
  | 'calendar'
  | 'whatsapp'
  | 'email'
  | 'maps'
  | 'youtube'
  | 'spotify'
  | 'link';

export interface DailyActionPayload {
  type: DailyActionType;
  label: string;
  subtitle?: string;
  // Calendar fields
  title?: string;
  startIso?: string;
  endIso?: string;
  details?: string;
  location?: string;
  // WhatsApp / Email fields
  phone?: string;
  to?: string;
  subject?: string;
  body?: string;
  // Maps / Search / Link fields
  query?: string;
  url?: string;
}

const VALID_ACTION_TYPES = new Set<DailyActionType>([
  'calendar',
  'whatsapp',
  'email',
  'maps',
  'youtube',
  'spotify',
  'link',
]);

function isSafeExternalHttpsUrl(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeAction(obj: any): DailyActionPayload | null {
  if (!obj || typeof obj !== 'object') return null;
  const rawType = String(obj.type || '').trim().toLowerCase() as DailyActionType;
  if (!VALID_ACTION_TYPES.has(rawType)) return null;

  const label = String(obj.label || obj.title || '').trim();
  if (!label) return null;

  if (rawType === 'link' && !isSafeExternalHttpsUrl(obj.url)) {
    return null;
  }

  return {
    type: rawType,
    label: label.slice(0, 80),
    subtitle: typeof obj.subtitle === 'string' ? obj.subtitle.trim().slice(0, 120) : undefined,
    title: typeof obj.title === 'string' ? obj.title.trim().slice(0, 120) : undefined,
    startIso: typeof obj.startIso === 'string' ? obj.startIso.trim().slice(0, 40) : undefined,
    endIso: typeof obj.endIso === 'string' ? obj.endIso.trim().slice(0, 40) : undefined,
    details: typeof obj.details === 'string' ? obj.details.trim().slice(0, 500) : undefined,
    location: typeof obj.location === 'string' ? obj.location.trim().slice(0, 120) : undefined,
    phone: typeof obj.phone === 'string' ? obj.phone.replace(/[^\d+]/g, '').slice(0, 20) : undefined,
    to: typeof obj.to === 'string' ? obj.to.trim().slice(0, 120) : undefined,
    subject: typeof obj.subject === 'string' ? obj.subject.trim().slice(0, 160) : undefined,
    body: typeof obj.body === 'string' ? obj.body.trim().slice(0, 2000) : undefined,
    query: typeof obj.query === 'string' ? obj.query.trim().slice(0, 180) : undefined,
    url: isSafeExternalHttpsUrl(obj.url) ? String(obj.url).trim() : undefined,
  };
}

/**
 * Extracts all complete [DAILY_ACTION:{...}] blocks from an assistant message and
 * cleanly strips both complete and in-progress trailing [DAILY_ACTION:... fragments
 * so raw JSON never leaks into visible markdown or TTS.
 */
export function extractDailyActionsPayload(rawText: string): {
  cleanText: string;
  actions: DailyActionPayload[];
} {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: '', actions: [] };
  }

  const actions: DailyActionPayload[] = [];
  let result = '';
  let cursor = 0;

  while (cursor < rawText.length) {
    const startIdx = rawText.indexOf('[DAILY_ACTION:', cursor);
    if (startIdx === -1) {
      result += rawText.slice(cursor);
      break;
    }

    result += rawText.slice(cursor, startIdx);
    const braceStart = rawText.indexOf('{', startIdx);
    if (braceStart === -1) {
      // Partial tag still streaming at end
      break;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;
    let braceEnd = -1;

    for (let i = braceStart; i < rawText.length; i++) {
      const ch = rawText[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            braceEnd = i;
            break;
          }
        }
      }
    }

    if (braceEnd === -1) {
      // Incomplete JSON still streaming -> hide trailing fragment cleanly
      break;
    }

    const closeBracket = rawText.indexOf(']', braceEnd);
    const jsonSlice = rawText.slice(braceStart, braceEnd + 1);
    try {
      const parsed = JSON.parse(jsonSlice);
      const normalized = normalizeAction(parsed);
      if (normalized && actions.length < 3) {
        actions.push(normalized);
      }
    } catch {
      // Silently ignore malformed action JSON
    }

    cursor = closeBracket !== -1 ? closeBracket + 1 : braceEnd + 1;
  }

  return {
    cleanText: result.replace(/\n{3,}/g, '\n\n').trim(),
    actions,
  };
}
