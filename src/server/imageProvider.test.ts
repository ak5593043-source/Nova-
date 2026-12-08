import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateImageWithProvider,
  getImageProviderStatus,
  isValidImageBuffer,
  parseGradioSseImageUrl,
} from './imageProvider.ts';

function makeFakeWebpBuffer(size = 4096): Buffer {
  const buf = Buffer.alloc(size, 0x2a);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(size - 8, 4);
  buf.write('WEBP', 8, 'ascii');
  return buf;
}

function makeFakePngBuffer(size = 4096): Buffer {
  const buf = Buffer.alloc(size, 0x11);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return buf;
}

describe('imageProvider — free zero-key multi-engine image pipeline (Pollinations Primary)', () => {
  it('reports Pollinations Turbo primary + SD 3.5 Large Turbo, Z-Image Turbo, and AI Horde all configured with zero API keys', () => {
    const status = getImageProviderStatus();
    assert.equal(status.primary.provider, 'pollinations-image');
    assert.equal(status.primary.configured, true);
    assert.equal(status.secondary.provider, 'sd35-turbo-image');
    assert.equal(status.secondary.configured, true);
    assert.equal(status.tertiary.provider, 'z-image-turbo');
    assert.equal(status.tertiary.configured, true);
    assert.equal(status.quaternary.provider, 'aihorde-image');
    assert.equal(status.quaternary.configured, true);
  });

  it('validates real PNG/WebP/JPEG magic headers and rejects HTML/tiny buffers', () => {
    assert.equal(isValidImageBuffer(makeFakeWebpBuffer()).valid, true);
    assert.equal(isValidImageBuffer(makeFakeWebpBuffer()).detectedMime, 'image/webp');
    assert.equal(isValidImageBuffer(makeFakePngBuffer()).valid, true);
    assert.equal(isValidImageBuffer(makeFakePngBuffer()).detectedMime, 'image/png');
    assert.equal(isValidImageBuffer(Buffer.from('<html>error</html>'.repeat(200))).valid, false);
    assert.equal(isValidImageBuffer(Buffer.from([0x89, 0x50, 0x4e, 0x47])).valid, false);
  });

  it('parses Gradio SSE for both FileData (SD3.5) and Gallery (Z-Image) while blocking SSRF origins', () => {
    const sdBase = 'https://stabilityai-stable-diffusion-3-5-large-turbo.hf.space';
    const sdSse = [
      'event: generating',
      'data: null',
      '',
      'event: complete',
      `data: [{"url":"${sdBase}/gradio_api/file=/tmp/gradio/abc/image.webp","path":"/tmp/gradio/abc/image.webp"}]`,
      '',
    ].join('\n');
    assert.equal(
      parseGradioSseImageUrl(sdSse, sdBase),
      `${sdBase}/gradio_api/file=/tmp/gradio/abc/image.webp`
    );

    const zBase = 'https://tongyi-mai-z-image-turbo.hf.space';
    const zSse = [
      'event: complete',
      `data: [[{"image":{"url":"${zBase}/gradio_api/file=/tmp/gradio/xyz/image.png"}}]]`,
      '',
    ].join('\n');
    assert.equal(
      parseGradioSseImageUrl(zSse, zBase),
      `${zBase}/gradio_api/file=/tmp/gradio/xyz/image.png`
    );

    // Cross-origin URL must be rejected
    const ssrfSse = 'event: complete\ndata: [{"url":"https://evil.example.com/pwn.png"}]\n\n';
    assert.equal(parseGradioSseImageUrl(ssrfSse, sdBase), null);

    // Error event returns null cleanly
    const errSse = 'event: error\ndata: null\n\n';
    assert.equal(parseGradioSseImageUrl(errSse, sdBase), null);
  });

  it('uses Pollinations Turbo as primary engine when available', async () => {
    const png = makeFakePngBuffer();
    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('https://image.pollinations.ai/prompt/')) {
        return new Response(new Uint8Array(png), {
          status: 200,
          headers: { 'content-type': 'image/png', 'content-length': String(png.length) },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await generateImageWithProvider(
      { prompt: 'a glowing cyberpunk lotus in rain', aspectRatio: '16:9' },
      { fetchFn: fakeFetch }
    );
    assert.equal(result.provider, 'pollinations-image');
    assert.equal(result.images.length, 1);
    assert.equal(result.images[0].mimeType, 'image/png');
    assert.ok(result.images[0].dataUrl.startsWith('data:image/png;base64,'));
  });

  it('automatically fails over to SD 3.5 Large Turbo when Pollinations is unavailable', async () => {
    const webp = makeFakeWebpBuffer();
    const sdBase = 'https://stabilityai-stable-diffusion-3-5-large-turbo.hf.space';

    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('image.pollinations.ai')) {
        return new Response('Pollinations busy', { status: 503 });
      }
      if (url === `${sdBase}/gradio_api/call/infer`) {
        return new Response(JSON.stringify({ event_id: 'ev1' }), { status: 200 });
      }
      if (url === `${sdBase}/gradio_api/call/infer/ev1`) {
        return new Response(
          `event: complete\ndata: [{"url":"${sdBase}/gradio_api/file=/tmp/test.webp"}]\n\n`,
          { status: 200 }
        );
      }
      if (url === `${sdBase}/gradio_api/file=/tmp/test.webp`) {
        return new Response(new Uint8Array(webp), {
          status: 200,
          headers: { 'content-type': 'image/webp' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await generateImageWithProvider(
      { prompt: 'a glowing cyberpunk lotus in rain', aspectRatio: '16:9' },
      { fetchFn: fakeFetch }
    );
    assert.equal(result.provider, 'sd35-turbo-image');
    assert.equal(result.images.length, 1);
    assert.equal(result.images[0].mimeType, 'image/webp');
    assert.ok(result.images[0].dataUrl.startsWith('data:image/webp;base64,'));
  });

  it('automatically fails over to Z-Image Turbo when Pollinations and SD 3.5 Turbo are busy', async () => {
    const png = makeFakePngBuffer();
    const sdBase = 'https://stabilityai-stable-diffusion-3-5-large-turbo.hf.space';
    const zBase = 'https://tongyi-mai-z-image-turbo.hf.space';

    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('image.pollinations.ai') || url.startsWith(sdBase)) {
        return new Response('ZeroGPU busy', { status: 503 });
      }
      if (url === `${zBase}/gradio_api/call/generate`) {
        return new Response(JSON.stringify({ event_id: 'evZ' }), { status: 200 });
      }
      if (url === `${zBase}/gradio_api/call/generate/evZ`) {
        return new Response(
          `event: complete\ndata: [[{"image":{"url":"${zBase}/gradio_api/file=/tmp/z.png"}}]]\n\n`,
          { status: 200 }
        );
      }
      if (url === `${zBase}/gradio_api/file=/tmp/z.png`) {
        return new Response(new Uint8Array(png), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await generateImageWithProvider(
      { prompt: 'snowy himalayan peaks at sunrise', aspectRatio: '9:16' },
      { fetchFn: fakeFetch }
    );
    assert.equal(result.provider, 'z-image-turbo');
    assert.equal(result.images[0].mimeType, 'image/png');
    assert.ok(result.images[0].dataUrl.startsWith('data:image/png;base64,'));
  });

  it('automatically fails over to AI Horde when Pollinations, SD 3.5 Turbo, and Z-Image Turbo fail', async () => {
    const webp = makeFakeWebpBuffer();
    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('.hf.space') || url.includes('image.pollinations.ai')) {
        return new Response('event: error\ndata: null\n\n', { status: 503 });
      }
      if (url === 'https://aihorde.net/api/v2/generate/async') {
        return new Response(JSON.stringify({ id: 'job-123' }), { status: 202 });
      }
      if (url === 'https://aihorde.net/api/v2/generate/check/job-123') {
        return new Response(JSON.stringify({ done: true }), { status: 200 });
      }
      if (url === 'https://aihorde.net/api/v2/generate/status/job-123') {
        return new Response(
          JSON.stringify({
            generations: [{ img: 'https://r2.aihorde.net/fake.webp', model: 'Deliberate' }],
          }),
          { status: 200 }
        );
      }
      if (url === 'https://r2.aihorde.net/fake.webp') {
        return new Response(new Uint8Array(webp), {
          status: 200,
          headers: { 'content-type': 'image/webp' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await generateImageWithProvider(
      { prompt: 'sunset over ocean cliffs', aspectRatio: '1:1' },
      { fetchFn: fakeFetch, aiHordePollDelayMs: 0 }
    );
    assert.equal(result.provider, 'aihorde-image');
    assert.equal(result.model, 'Deliberate');
    assert.ok(result.images[0].dataUrl.startsWith('data:image/webp;base64,'));
  });

  it('emits monotonic live percentage updates from start to 100% during image generation', async () => {
    const webp = makeFakeWebpBuffer();
    const sdBase = 'https://stabilityai-stable-diffusion-3-5-large-turbo.hf.space';
    const seenProgress: number[] = [];

    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('image.pollinations.ai')) {
        return new Response('Pollinations busy', { status: 503 });
      }
      if (url === `${sdBase}/gradio_api/call/infer`) {
        return new Response(JSON.stringify({ event_id: 'ev-prog' }), { status: 200 });
      }
      if (url === `${sdBase}/gradio_api/call/infer/ev-prog`) {
        return new Response(
          `event: generating\ndata: null\n\nevent: complete\ndata: [{"url":"${sdBase}/gradio_api/file=/tmp/prog.webp"}]\n\n`,
          { status: 200 }
        );
      }
      if (url === `${sdBase}/gradio_api/file=/tmp/prog.webp`) {
        return new Response(new Uint8Array(webp), {
          status: 200,
          headers: { 'content-type': 'image/webp', 'content-length': String(webp.length) },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await generateImageWithProvider(
      { prompt: 'golden temple at night', aspectRatio: '1:1' },
      {
        fetchFn: fakeFetch,
        onProgress: (u) => seenProgress.push(u.progress),
      }
    );

    assert.equal(result.provider, 'sd35-turbo-image');
    assert.ok(seenProgress.length >= 4, `Expected >=4 progress ticks, got ${seenProgress.join(',')}`);
    assert.equal(seenProgress[seenProgress.length - 1], 100);
    for (let i = 1; i < seenProgress.length; i++) {
      assert.ok(seenProgress[i] >= seenProgress[i - 1], 'Progress must never move backwards');
    }
  });

  it('throws a clear error when prompt is empty', async () => {
    await assert.rejects(
      () => generateImageWithProvider({ prompt: '   ' }),
      /clear description/i
    );
  });
});
