import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HOSTED_API_BASE,
  getBundledBackendConfigError,
  getConfiguredApiBase,
  isAuthProtectedPreviewUrl,
  isBundledLocalOrigin,
  normalizeApiBase,
  resolveApiUrl,
} from './apiBase.ts';

describe('apiBase resolution for hosted web vs locally bundled Android APK', () => {
  it('keeps relative /api paths on hosted web origins', () => {
    assert.equal(
      resolveApiUrl('/api/chat', {
        hostname: 'localhost',
        protocol: 'http:',
        hasNativeBridge: false,
      }),
      '/api/chat'
    );
    assert.equal(
      resolveApiUrl('/api/models', {
        hostname: 'jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app',
        protocol: 'https:',
        hasNativeBridge: false,
      }),
      '/api/models'
    );
    assert.equal(
      getBundledBackendConfigError({
        hostname: 'jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app',
        protocol: 'https:',
        hasNativeBridge: false,
      }),
      null
    );
  });

  it('routes /api calls to injected public backend base inside Android WebViewAssetLoader', () => {
    assert.equal(
      resolveApiUrl('/api/chat', {
        hostname: 'appassets.androidplatform.net',
        protocol: 'https:',
        injectedBase: 'https://my-nova-backend.example.com/',
        hasNativeBridge: true,
      }),
      'https://my-nova-backend.example.com/api/chat'
    );
    assert.equal(
      getBundledBackendConfigError({
        hostname: 'appassets.androidplatform.net',
        protocol: 'https:',
        injectedBase: 'https://my-nova-backend.example.com/',
        hasNativeBridge: true,
      }),
      null
    );
  });

  it('falls back to VITE_API_BASE_URL and then to verified public Cloud Run URL when overrides are empty', () => {
    assert.equal(
      resolveApiUrl('/api/tts', {
        hostname: 'appassets.androidplatform.net',
        protocol: 'https:',
        injectedBase: '',
        envBase: 'https://custom-env.example.com///',
        hasNativeBridge: false,
      }),
      'https://custom-env.example.com/api/tts'
    );

    assert.equal(
      DEFAULT_HOSTED_API_BASE,
      'https://jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app'
    );
    assert.equal(
      resolveApiUrl('/api/chat', {
        hostname: 'appassets.androidplatform.net',
        protocol: 'https:',
        injectedBase: '',
        envBase: '',
        hasNativeBridge: true,
      }),
      'https://jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app/api/chat'
    );
  });

  it('never uses an auth-protected AI Studio preview URL in bundled APK', () => {
    assert.equal(
      isAuthProtectedPreviewUrl('https://ais-pre-nlooqgpt6pw5fyaprkznki-140620730453.asia-east1.run.app'),
      true
    );
    assert.equal(
      isAuthProtectedPreviewUrl('https://ais-dev-nlooqgpt6pw5fyaprkznki-140620730453.asia-east1.run.app'),
      true
    );
    assert.equal(
      isAuthProtectedPreviewUrl('https://jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app'),
      false
    );

    // Rejects preview URL and falls back to verified public Cloud Run URL
    const baseFromPreview = getConfiguredApiBase({
      hostname: 'appassets.androidplatform.net',
      protocol: 'https:',
      injectedBase: 'https://ais-pre-nlooqgpt6pw5fyaprkznki-140620730453.asia-east1.run.app',
      envBase: '',
      hasNativeBridge: true,
    });
    assert.equal(baseFromPreview, DEFAULT_HOSTED_API_BASE);

    // When fallback is explicitly empty, surfaces clear diagnostic error
    const previewErr = getBundledBackendConfigError({
      hostname: 'appassets.androidplatform.net',
      protocol: 'https:',
      injectedBase: 'https://ais-pre-nlooqgpt6pw5fyaprkznki-140620730453.asia-east1.run.app',
      envBase: '',
      fallbackBase: '',
      hasNativeBridge: true,
    });
    assert.match(previewErr || '', /preview URL/i);

    const missingErr = getBundledBackendConfigError({
      hostname: 'appassets.androidplatform.net',
      protocol: 'https:',
      injectedBase: '',
      envBase: '',
      fallbackBase: '',
      hasNativeBridge: true,
    });
    assert.match(missingErr || '', /NOVA_API_BASE_URL/i);
  });

  it('identifies bundled local origins safely and strips query params/trailing slashes', () => {
    assert.equal(isBundledLocalOrigin('appassets.androidplatform.net', 'https:'), true);
    assert.equal(isBundledLocalOrigin('', 'file:'), true);
    assert.equal(isBundledLocalOrigin('example.com', 'https:'), false);
    assert.equal(normalizeApiBase('javascript:alert(1)'), '');
    assert.equal(normalizeApiBase('https://nova.app/'), 'https://nova.app');
    assert.equal(
      normalizeApiBase('https://jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app/?utm_source=chatgpt.com'),
      'https://jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app'
    );
  });
});
