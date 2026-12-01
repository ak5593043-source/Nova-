import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HOSTED_API_BASE,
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
        hostname: 'ais-pre-nlooqgpt6pw5fyaprkznki-140620730453.asia-east1.run.app',
        protocol: 'https:',
        hasNativeBridge: false,
      }),
      '/api/models'
    );
  });

  it('routes /api calls to injected backend base when running inside Android WebViewAssetLoader', () => {
    assert.equal(
      resolveApiUrl('/api/chat', {
        hostname: 'appassets.androidplatform.net',
        protocol: 'https:',
        injectedBase: 'https://my-nova-backend.example.com/',
        hasNativeBridge: true,
      }),
      'https://my-nova-backend.example.com/api/chat'
    );
  });

  it('falls back to VITE_API_BASE_URL and then DEFAULT_HOSTED_API_BASE when bundled', () => {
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
      resolveApiUrl('api/generate-pdf', {
        hostname: 'appassets.androidplatform.net',
        protocol: 'https:',
        injectedBase: '',
        envBase: '',
        hasNativeBridge: false,
      }),
      `${DEFAULT_HOSTED_API_BASE}/api/generate-pdf`
    );
  });

  it('identifies bundled local origins safely and validates base URLs', () => {
    assert.equal(isBundledLocalOrigin('appassets.androidplatform.net', 'https:'), true);
    assert.equal(isBundledLocalOrigin('', 'file:'), true);
    assert.equal(isBundledLocalOrigin('example.com', 'https:'), false);
    assert.equal(normalizeApiBase('javascript:alert(1)'), '');
    assert.equal(normalizeApiBase('https://nova.app/'), 'https://nova.app');
  });
});
