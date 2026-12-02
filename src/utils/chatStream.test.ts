import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeSseChunk,
  validateChatStreamResponse,
  type ChatResponseLike,
} from './chatStream.ts';

function makeResponse(opts: {
  ok: boolean;
  status: number;
  contentType?: string;
  bodyText?: string;
  hasStream?: boolean;
  redirected?: boolean;
}): ChatResponseLike {
  return {
    ok: opts.ok,
    status: opts.status,
    redirected: opts.redirected ?? false,
    headers: {
      get(name: string) {
        if (name.toLowerCase() === 'content-type') {
          return opts.contentType ?? null;
        }
        return null;
      },
    },
    body: opts.hasStream === false ? null : (new ReadableStream() as ReadableStream<Uint8Array>),
    async text() {
      return opts.bodyText ?? '';
    },
  };
}

describe('chatStream HTTP and SSE validation', () => {
  it('accepts valid HTTP 200 text/event-stream responses', async () => {
    const res = makeResponse({
      ok: true,
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      hasStream: true,
    });
    await assert.doesNotReject(() => validateChatStreamResponse(res));
  });

  it('rejects HTML redirect or auth wall pages with a readable error', async () => {
    const res = makeResponse({
      ok: true,
      status: 200,
      redirected: true,
      contentType: 'text/html; charset=utf-8',
      bodyText: '<!doctype html><html><body>__cookie_check</body></html>',
    });
    await assert.rejects(
      () => validateChatStreamResponse(res),
      /HTML\/redirect page instead of an AI stream/i
    );
  });

  it('extracts JSON error messages on non-2xx responses', async () => {
    const res = makeResponse({
      ok: false,
      status: 429,
      contentType: 'application/json',
      bodyText: JSON.stringify({ error: 'Rate limit reached. Wait 10s.' }),
    });
    await assert.rejects(() => validateChatStreamResponse(res), /Rate limit reached\. Wait 10s\./);
  });

  it('handles non-2xx HTML error responses cleanly without JSON parse crash', async () => {
    const res = makeResponse({
      ok: false,
      status: 502,
      contentType: 'text/html',
      bodyText: '<html><head><title>502 Bad Gateway</title></head></html>',
    });
    await assert.rejects(() => validateChatStreamResponse(res), /HTML error page \(HTTP 502\)/i);
  });

  it('parses chunked SSE events accurately across split network buffers', () => {
    const step1 = consumeSseChunk('', 'message', 'event: delta\ndata: {"content":"Hel');
    assert.equal(step1.events.length, 0);
    assert.equal(step1.nextEvent, 'delta');

    const step2 = consumeSseChunk(
      step1.remainingBuffer,
      step1.nextEvent,
      'lo"}\n\nevent: done\ndata: {"model":"llama"}\n\n'
    );
    assert.equal(step2.events.length, 2);
    assert.deepEqual(step2.events[0], { event: 'delta', data: '{"content":"Hello"}' });
    assert.deepEqual(step2.events[1], { event: 'done', data: '{"model":"llama"}' });
  });
});
