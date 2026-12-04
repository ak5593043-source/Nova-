import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(async ({ command }) => {
  const pwaPlugins =
    command === 'build'
      ? [
          (await import('vite-plugin-pwa')).VitePWA({
              registerType: 'autoUpdate',
              includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icon.svg'],
              manifest: {
                id: '/',
                name: 'NOVA – Personal AI Assistant',
                short_name: 'NOVA',
                description: 'Living 3D AI companion with Jarvis Male & Female characters, real-time lip-sync, voice mode, live search, and PDF creation.',
                theme_color: '#000000',
                background_color: '#000000',
                display: 'standalone',
                start_url: '/',
                scope: '/',
                icons: [
                  {
                    src: '/pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-maskable-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
                shortcuts: [
                  {
                    name: 'NOVA Voice Mode',
                    short_name: 'NOVA Voice',
                    description: 'Launch NOVA directly into Voice Mode',
                    url: '/?assistant=1',
                    icons: [
                      {
                        src: '/pwa-192x192.png',
                        sizes: '192x192',
                        type: 'image/png',
                      },
                    ],
                  },
                ],
              },
              workbox: {
                globPatterns: ['**/*.{js,css,html,ico,png,webp,svg,woff,woff2}'],
                maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
                skipWaiting: true,
                clientsClaim: true,
                cleanupOutdatedCaches: true,
                runtimeCaching: [
                  {
                    urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/npm\/(@huggingface\/transformers|onnxruntime-web)@/,
                    handler: 'CacheFirst',
                    options: {
                      cacheName: 'nova-offline-onnx-cdn-v1',
                      expiration: {
                        maxEntries: 24,
                        maxAgeSeconds: 60 * 60 * 24 * 90,
                      },
                    },
                  },
                ],
              },
              devOptions: {
                enabled: false,
              },
            }),
          ]
        : [];

  return {
    plugins: [react(), tailwindcss(), ...pwaPlugins],
    build: {
      sourcemap: false,
    },
    worker: {
      format: 'es' as const,
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname || '.', '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
