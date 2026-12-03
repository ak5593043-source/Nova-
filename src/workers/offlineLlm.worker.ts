import { env, pipeline, TextStreamer } from '@huggingface/transformers';

// Always fetch ONNX weights over HTTPS once and persist them in Cache API for 100% offline reuse
env.allowLocalModels = false;
env.useBrowserCache = true;

export const OFFLINE_MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';

type WorkerRequest =
  | { type: 'load' }
  | {
      type: 'generate';
      requestId: string;
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      maxNewTokens?: number;
    }
  | { type: 'abort'; requestId: string }
  | { type: 'clear_cache' };

let generator: any = null;
let loadingPromise: Promise<any> | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let abortedRequestId: string | null = null;

async function detectBestDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const nav = globalThis.navigator as any;
    if (nav && nav.gpu && typeof nav.gpu.requestAdapter === 'function') {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fall back to universal WASM CPU backend (works on all Android WebViews & browsers)
  }
  return 'wasm';
}

async function ensureGenerator(): Promise<any> {
  if (generator) return generator;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    activeDevice = await detectBestDevice();

    const createWithDevice = async (device: 'webgpu' | 'wasm') => {
      return pipeline('text-generation', OFFLINE_MODEL_ID, {
        device,
        dtype: 'q4',
        progress_callback: (info: any) => {
          self.postMessage({
            type: 'progress',
            status: info?.status || 'downloading',
            file: info?.file || '',
            progress: typeof info?.progress === 'number' ? info.progress : undefined,
            loaded: typeof info?.loaded === 'number' ? info.loaded : undefined,
            total: typeof info?.total === 'number' ? info.total : undefined,
          });
        },
      });
    };

    try {
      generator = await createWithDevice(activeDevice);
    } catch (err) {
      // If WebGPU shader/memory fails on a mobile GPU, retry smoothly on WASM CPU
      if (activeDevice === 'webgpu') {
        activeDevice = 'wasm';
        generator = await createWithDevice('wasm');
      } else {
        throw err;
      }
    }

    return generator;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'abort') {
    abortedRequestId = msg.requestId;
    return;
  }

  if (msg.type === 'clear_cache') {
    generator = null;
    loadingPromise = null;
    try {
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.toLowerCase().includes('transformers'))
            .map((k) => caches.delete(k))
        );
      }
      self.postMessage({ type: 'cache_cleared', ok: true });
    } catch (err: any) {
      self.postMessage({ type: 'cache_cleared', ok: false, error: err?.message || 'Cache clear failed' });
    }
    return;
  }

  if (msg.type === 'load') {
    try {
      await ensureGenerator();
      self.postMessage({ type: 'ready', device: activeDevice, modelId: OFFLINE_MODEL_ID });
    } catch (err: any) {
      self.postMessage({
        type: 'load_error',
        error: err?.message || 'Failed to load offline neural model.',
      });
    }
    return;
  }

  if (msg.type === 'generate') {
    const { requestId, messages, maxNewTokens = 320 } = msg;
    abortedRequestId = null;
    try {
      const pipe = await ensureGenerator();
      if (abortedRequestId === requestId) {
        self.postMessage({ type: 'done', requestId, text: '', aborted: true });
        return;
      }

      let fullReply = '';
      const streamer = new TextStreamer(pipe.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (token: string) => {
          if (abortedRequestId === requestId) return;
          if (token) {
            fullReply += token;
            self.postMessage({ type: 'token', requestId, token });
          }
        },
      });

      const output = await pipe(messages, {
        max_new_tokens: maxNewTokens,
        do_sample: true,
        temperature: 0.68,
        top_p: 0.9,
        repetition_penalty: 1.12,
        streamer,
      });

      // Fallback extraction if streamer emitted nothing
      if (!fullReply && Array.isArray(output) && output[0]?.generated_text) {
        const gen = output[0].generated_text;
        if (Array.isArray(gen)) {
          const lastMsg = gen[gen.length - 1];
          fullReply = typeof lastMsg?.content === 'string' ? lastMsg.content : '';
        } else if (typeof gen === 'string') {
          fullReply = gen;
        }
        if (fullReply) {
          self.postMessage({ type: 'token', requestId, token: fullReply });
        }
      }

      self.postMessage({
        type: 'done',
        requestId,
        text: fullReply.trim(),
        device: activeDevice,
        modelId: OFFLINE_MODEL_ID,
      });
    } catch (err: any) {
      self.postMessage({
        type: 'generate_error',
        requestId,
        error: err?.message || 'Offline neural generation error.',
      });
    }
  }
});
