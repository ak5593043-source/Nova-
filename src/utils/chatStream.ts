/**
 * Strict HTTP & SSE response validation helpers for NOVA `/api/chat`.
 * Prevents silent blank AI replies when a proxy or misconfigured backend returns
 * an HTML login/redirect page, non-SSE JSON, or an empty stream.
 */

export interface ChatResponseLike {
  ok: boolean;
  status: number;
  redirected?: boolean;
  url?: string;
  headers: {
    get(name: string): string | null;
  };
  body: ReadableStream<Uint8Array> | null;
  text(): Promise<string>;
}

function looksLikeHtml(bodyText: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) {
    return true;
  }
  const trimmed = bodyText.trim().slice(0, 300).toLowerCase();
  return (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    trimmed.includes('__cookie_check') ||
    trimmed.includes('<title>302 found</title>')
  );
}

/**
 * Validates that `/api/chat` returned an HTTP 2xx `text/event-stream` response with a readable body.
 * Throws a clear, human-readable Error for HTML redirects, auth walls, JSON error payloads, or wrong content types.
 */
export async function validateChatStreamResponse(response: ChatResponseLike): Promise<void> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (!response.ok) {
    const rawBody = await response.text().catch(() => '');
    if (looksLikeHtml(rawBody, contentType)) {
      throw new Error(
        `Backend returned an HTML error page (HTTP ${response.status}). Check that NOVA_API_BASE_URL points to your public NOVA backend server.`
      );
    }
    if (rawBody) {
      try {
        const parsed = JSON.parse(rawBody);
        const msg = parsed?.error || parsed?.message;
        if (typeof msg === 'string' && msg.trim()) {
          throw new Error(msg.trim());
        }
      } catch (e) {
        if (e instanceof Error && !/Unexpected token|JSON/i.test(e.message)) {
          throw e;
        }
      }
    }
    throw new Error(`NOVA server error (HTTP ${response.status}). Please try again.`);
  }

  if (!contentType.includes('text/event-stream')) {
    const rawBody = await response.text().catch(() => '');
    if (response.redirected || looksLikeHtml(rawBody, contentType)) {
      throw new Error(
        'Backend returned an HTML/redirect page instead of an AI stream. Verify that NOVA_API_BASE_URL points to a public backend (not an authentication-protected preview URL).'
      );
    }
    if (contentType.includes('application/json') && rawBody) {
      try {
        const parsed = JSON.parse(rawBody);
        const msg = parsed?.error || parsed?.message;
        if (typeof msg === 'string' && msg.trim()) {
          throw new Error(msg.trim());
        }
      } catch (e) {
        if (e instanceof Error && !/Unexpected token|JSON/i.test(e.message)) {
          throw e;
        }
      }
    }
    throw new Error(
      `Unexpected response type from NOVA backend (${contentType || 'unknown'}). Expected text/event-stream.`
    );
  }

  if (!response.body) {
    throw new Error('NOVA backend returned an empty response stream. Please try again.');
  }
}

export interface ParsedSseEvent {
  event: string;
  data: string;
}

/**
 * Incrementally parses SSE chunks while preserving partial line buffers across network reads.
 */
export function consumeSseChunk(
  existingBuffer: string,
  currentEvent: string,
  decodedChunk: string
): {
  events: ParsedSseEvent[];
  remainingBuffer: string;
  nextEvent: string;
} {
  const combined = existingBuffer + decodedChunk;
  const lines = combined.split('\n');
  const remainingBuffer = lines.pop() ?? '';
  const events: ParsedSseEvent[] = [];
  let eventName = currentEvent || 'message';

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line === '') {
      eventName = 'message';
      continue;
    }
    if (line.startsWith(':')) {
      continue;
    }
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim() || 'message';
    } else if (line.startsWith('data:')) {
      events.push({
        event: eventName,
        data: line.slice(5).trim(),
      });
      eventName = 'message';
    }
  }

  return { events, remainingBuffer, nextEvent: eventName };
}
