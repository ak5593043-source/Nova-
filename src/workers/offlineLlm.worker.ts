// Runtime CDN-loaded Transformers.js engine (cached in Browser Cache API for 100% offline reuse)
// Loading from CDN avoids bundling 26MB+ ONNX WASM binaries and 450MB+ native runtime packages.
const TRANSFORMERS_CDN_URL =
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js';
const RUNTIME_CACHE_NAME = 'nova-offline-runtime-v1';

export const DEFAULT_OFFLINE_MODEL_ID = 'onnx-community/Qwen2.5-1.5B-Instruct';

type WorkerRequest =
  | {
      type: 'load';
      modelId?: string;
      dtype?: 'q4' | 'q4f16' | 'fp16' | 'q8';
      downloadOnly?: boolean;
    }
  | {
      type: 'generate';
      requestId: string;
      modelId?: string;
      dtype?: 'q4' | 'q4f16' | 'fp16' | 'q8';
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      maxNewTokens?: number;
    }
  | { type: 'unload' }
  | { type: 'abort'; requestId: string }
  | { type: 'clear_cache'; modelId?: string; cacheMatchToken?: string };

const isMobileDevice =
  typeof navigator !== 'undefined' &&
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

let transformersModule: any = null;
let transformersLoadPromise: Promise<any> | null = null;
let generator: any = null;
let loadedModelId: string | null = null;
let loadingModelId: string | null = null;
let loadingPromise: Promise<any> | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let abortedRequestId: string | null = null;

async function loadTransformersRuntime(): Promise<any> {
  if (transformersModule) return transformersModule;
  if (transformersLoadPromise) return transformersLoadPromise;

  transformersLoadPromise = (async () => {
    let mod: any = null;

    // 1. Try loading from Cache API first so it works 100% offline in Airplane Mode
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(RUNTIME_CACHE_NAME);
        let cachedResp = await cache.match(TRANSFORMERS_CDN_URL);
        if (!cachedResp) {
          const networkResp = await fetch(TRANSFORMERS_CDN_URL, { mode: 'cors' });
          if (networkResp.ok) {
            await cache.put(TRANSFORMERS_CDN_URL, networkResp.clone());
            cachedResp = networkResp;
          }
        }
        if (cachedResp) {
          const code = await cachedResp.text();
          const blob = new Blob([code], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          try {
            mod = await import(/* @vite-ignore */ blobUrl);
          } finally {
            URL.revokeObjectURL(blobUrl);
          }
        }
      } catch {
        // Fall back to direct ESM CDN import below
      }
    }

    // 2. Fallback direct ESM import from CDN
    if (!mod) {
      mod = await import(/* @vite-ignore */ TRANSFORMERS_CDN_URL);
    }

    if (mod?.env) {
      mod.env.allowLocalModels = false;
      mod.env.useBrowserCache = true;

      // Mobile performance guard: prevent ONNX Runtime from spawning all CPU cores
      // or nested proxy sub-workers, which otherwise freezes Android WebView touch/UI.
      const wasmEnv = mod.env.backends?.onnx?.wasm;
      if (wasmEnv) {
        const cores =
          typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
            ? navigator.hardwareConcurrency
            : 2;
        wasmEnv.numThreads = isMobileDevice ? 1 : Math.min(2, Math.max(1, cores));
        wasmEnv.proxy = false;
      }
    }

    transformersModule = mod;
    return mod;
  })();

  try {
    return await transformersLoadPromise;
  } catch (err) {
    transformersLoadPromise = null;
    throw err;
  }
}

async function detectBestDevice(): Promise<'webgpu' | 'wasm'> {
  // On mobile Android/iOS WebViews, WebGPU LLM buffers frequently trigger OS memory pressure
  // and frame stutters; single-threaded worker WASM keeps the phone responsive & stable.
  if (isMobileDevice) {
    return 'wasm';
  }
  try {
    const nav = globalThis.navigator as any;
    if (nav && nav.gpu && typeof nav.gpu.requestAdapter === 'function') {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fall back to universal WASM CPU backend
  }
  return 'wasm';
}

async function disposeActiveGenerator(): Promise<void> {
  if (generator) {
    try {
      if (typeof generator.dispose === 'function') {
        await generator.dispose();
      }
    } catch {
      // ignore disposal errors
    }
  }
  generator = null;
  loadedModelId = null;
}

async function ensureGenerator(
  modelId: string,
  dtype: 'q4' | 'q4f16' | 'fp16' | 'q8' = 'q4'
): Promise<any> {
  if (generator && loadedModelId === modelId) return generator;
  if (loadingPromise && loadingModelId === modelId) return loadingPromise;

  // Switching to a different offline engine: release previous model from RAM first
  if (generator && loadedModelId !== modelId) {
    await disposeActiveGenerator();
  }

  loadingModelId = modelId;
  loadingPromise = (async () => {
    const { pipeline } = await loadTransformersRuntime();
    activeDevice = await detectBestDevice();

    // Throttle progress posts to <= 4Hz so React/Android WebView UI never lags during download
    let lastPostTs = 0;
    let lastPct = -1;
    let lastFile = '';
    let lastStatus = '';

    const createWithDevice = async (device: 'webgpu' | 'wasm') => {
      return pipeline('text-generation', modelId, {
        device,
        dtype,
        progress_callback: (info: any) => {
          const now = Date.now();
          const status = typeof info?.status === 'string' ? info.status : 'downloading';
          const file = typeof info?.file === 'string' ? info.file : '';
          const rawPct = typeof info?.progress === 'number' ? Math.round(info.progress) : undefined;
          const isMilestone =
            status === 'initiate' ||
            status === 'done' ||
            status === 'ready' ||
            rawPct === 100 ||
            file !== lastFile;

          if (!isMilestone && now - lastPostTs < 250) {
            return;
          }
          if (
            !isMilestone &&
            rawPct === lastPct &&
            file === lastFile &&
            status === lastStatus
          ) {
            return;
          }

          lastPostTs = now;
          if (typeof rawPct === 'number') lastPct = rawPct;
          lastFile = file;
          lastStatus = status;

          self.postMessage({
            type: 'progress',
            modelId,
            status,
            file,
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
      // If WebGPU shader/memory fails, retry smoothly on WASM CPU
      if (activeDevice === 'webgpu') {
        activeDevice = 'wasm';
        generator = await createWithDevice('wasm');
      } else {
        throw err;
      }
    }

    loadedModelId = modelId;
    return generator;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    loadingModelId = null;
    throw err;
  } finally {
    loadingPromise = null;
    loadingModelId = null;
  }
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'abort') {
    abortedRequestId = msg.requestId;
    return;
  }

  if (msg.type === 'unload') {
    const prevModelId = loadedModelId;
    await disposeActiveGenerator();
    self.postMessage({ type: 'unloaded', modelId: prevModelId });
    return;
  }

  if (msg.type === 'clear_cache') {
    const targetModelId = msg.modelId;
    const matchToken = msg.cacheMatchToken;

    if (!targetModelId || loadedModelId === targetModelId) {
      await disposeActiveGenerator();
      loadingPromise = null;
      loadingModelId = null;
    }

    try {
      if (typeof caches !== 'undefined') {
        const cacheKeys = await caches.keys();
        const tfCaches = cacheKeys.filter((k) => k.toLowerCase().includes('transformers'));
        if (matchToken) {
          for (const cacheName of tfCaches) {
            const cache = await caches.open(cacheName);
            const entries = await cache.keys();
            await Promise.all(
              entries
                .filter((req) => req.url.includes(matchToken))
                .map((req) => cache.delete(req))
            );
          }
        } else {
          await Promise.all(tfCaches.map((k) => caches.delete(k)));
        }
      }
      self.postMessage({ type: 'cache_cleared', ok: true, modelId: targetModelId || null });
    } catch (err: any) {
      self.postMessage({
        type: 'cache_cleared',
        ok: false,
        modelId: targetModelId || null,
        error: err?.message || 'Cache clear failed',
      });
    }
    return;
  }

  if (msg.type === 'load') {
    const targetModelId = msg.modelId || DEFAULT_OFFLINE_MODEL_ID;
    const dtype = msg.dtype || 'q4';
    const downloadOnly = Boolean(msg.downloadOnly);
    try {
      await ensureGenerator(targetModelId, dtype);
      if (downloadOnly) {
        // Files are now safely saved in Browser Cache API; release RAM immediately so phone stays fast while online
        await disposeActiveGenerator();
        self.postMessage({ type: 'cached', device: activeDevice, modelId: targetModelId });
      } else {
        self.postMessage({ type: 'ready', device: activeDevice, modelId: targetModelId });
      }
    } catch (err: any) {
      self.postMessage({
        type: 'load_error',
        modelId: targetModelId,
        error: err?.message || 'Failed to load offline neural model.',
      });
    }
    return;
  }

  if (msg.type === 'generate') {
    const {
      requestId,
      modelId = DEFAULT_OFFLINE_MODEL_ID,
      dtype = 'q4',
      messages,
      maxNewTokens = 380,
    } = msg;
    const effectiveMaxTokens = isMobileDevice ? Math.min(maxNewTokens, 240) : maxNewTokens;
    abortedRequestId = null;
    try {
      const { TextStreamer } = await loadTransformersRuntime();
      const pipe = await ensureGenerator(modelId, dtype);
      if (abortedRequestId === requestId) {
        self.postMessage({ type: 'done', requestId, modelId, text: '', aborted: true });
        return;
      }

      let fullReply = '';
      let pendingTokenChunk = '';
      let lastTokenFlushTs = Date.now();

      const flushPendingTokens = () => {
        if (!pendingTokenChunk) return;
        const chunk = pendingTokenChunk;
        pendingTokenChunk = '';
        lastTokenFlushTs = Date.now();
        self.postMessage({ type: 'token', requestId, modelId, token: chunk });
      };

      const streamer = new TextStreamer(pipe.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (token: string) => {
          if (abortedRequestId === requestId) return;
          if (token) {
            fullReply += token;
            pendingTokenChunk += token;
            const now = Date.now();
            if (now - lastTokenFlushTs >= 48 || pendingTokenChunk.length >= 24) {
              flushPendingTokens();
            }
          }
        },
      });

      const output = await pipe(messages, {
        max_new_tokens: effectiveMaxTokens,
        do_sample: true,
        temperature: 0.65,
        top_p: 0.9,
        repetition_penalty: 1.12,
        streamer,
      });

      flushPendingTokens();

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
          self.postMessage({ type: 'token', requestId, modelId, token: fullReply });
        }
      }

      self.postMessage({
        type: 'done',
        requestId,
        text: fullReply.trim(),
        device: activeDevice,
        modelId,
      });
    } catch (err: any) {
      self.postMessage({
        type: 'generate_error',
        requestId,
        modelId,
        error: err?.message || 'Offline neural generation error.',
      });
    }
  }
});
