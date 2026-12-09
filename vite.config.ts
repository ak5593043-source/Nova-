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
                name: 'Xenosh – Personal AI Assistant',
                short_name: 'Xenosh',
                description: 'Xenosh 2.1 Pro personal AI assistant with voice mode, live web search, smart memory, and PDF creation.',
                theme_color: '#2B060B',
                background_color: '#030912',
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
                    name: 'Xenosh Voice Mode',
                    short_name: 'Xenosh Voice',
                    description: 'Launch Xenosh directly into Voice Mode',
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
    optimizeDeps: {
      holdUntilCrawlEnd: false,
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
