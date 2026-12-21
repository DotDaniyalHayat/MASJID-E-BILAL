import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(({command, mode}) => {
  if (command === 'build') {
    process.env.NODE_ENV = 'production';
  }
  const env = loadEnv(mode, process.cwd(), '');
  const rawAppUrl = (
    env.VITE_APP_URL ||
    env.APP_URL ||
    process.env.VITE_APP_URL ||
    process.env.APP_URL ||
    ''
  ).trim();
  const publicAppUrl = rawAppUrl && rawAppUrl !== 'MY_APP_URL' ? rawAppUrl : '';

  const gitSha = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.COMMIT_REF || '')
    .trim()
    .slice(0, 8);
  const buildId =
    command === 'build' ? `${gitSha || 'prod'}-${Date.now().toString(36)}` : 'dev';

  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
      'import.meta.env.APP_URL': JSON.stringify(publicAppUrl),
      'import.meta.env.VITE_APP_URL': JSON.stringify(publicAppUrl),
      ...(command === 'build' ? {'process.env.NODE_ENV': JSON.stringify('production')} : {}),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'inject-app-build-id',
        transformIndexHtml(html: string) {
          return html.replace(/__APP_BUILD_ID_PLACEHOLDER__/g, buildId);
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: [],
        manifest: {
          id: '/',
          name: 'Masjid-e-Bilal Prayer Timetable',
          short_name: 'Masjid Bilal',
          description:
            'Official daily prayer timetable, automatic Karachi Maghrib, Hijri calendar, and announcements for Masjid-e-Bilal.',
          theme_color: '#071A3D',
          background_color: '#071A3D',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png?v=20261219',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png?v=20261219',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png?v=20261219',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cacheId: `masjid-bilal-${buildId}`,
          dontCacheBustURLsMatching: /^assets\/.*-[A-Za-z0-9_-]{8}\.(js|css)$/,
          // Never precache HTML documents or service worker files so first visits
          // always fetch fresh network HTML & CSS/JS chunk references.
          globPatterns: ['**/*.{js,css,ico,png,webp,svg,woff,woff2}'],
          globIgnores: ['**/aistudio/**', '**/*.html', '**/sw.js', '**/registerSW.js'],
          ignoreURLParametersMatching: [/^v$/],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: null,
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: ({request}) =>
                request.mode === 'navigate' || request.destination === 'document',
              handler: 'NetworkFirst',
              options: {
                cacheName: `masjid-html-shell-${buildId}`,
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: ({request, url}) =>
                request.destination === 'style' ||
                /\.css(\?|$)/i.test(url.pathname) ||
                /\/manifest\.webmanifest$/i.test(url.pathname),
              handler: 'NetworkFirst',
              options: {
                cacheName: `masjid-styles-shell-${buildId}`,
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/assets\/logo-watermark\.webp/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: `masjid-logo-watermark-${buildId}`,
                expiration: {
                  maxEntries: 4,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^\/api\/(admin|health|platform|notifications)\b/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^\/api\/(timetable\/today|schedule\/annual|timetable\/date)/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: `masjid-timetable-api-${buildId}`,
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // Omit unused raw uploaded source assets (PDF/original 2048px PNGs) from production dist
          const distAiStudio = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(distAiStudio)) {
            fs.rmSync(distAiStudio, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      target: 'es2020',
      minify: 'esbuild',
      cssMinify: true,
      sourcemap: false,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
            ],
          },
        },
      },
    },
    server: {
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
