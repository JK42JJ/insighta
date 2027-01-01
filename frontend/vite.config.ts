import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { visualizer } from 'rollup-plugin-visualizer';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';

/** The code of the reader's screens (/morning-cards, signed in), asked for by a route's own import. */
/** The faces of the personas every server may have (edition-model PERSONA_FACES, first four). */
const READER_FACES = /^assets\/(general|independent|company|agentic)-[\w-]+\.webp$/;
const READER_CHUNKS = /^assets\/(MorningFeedRoute|MorningWatchLive|EditionApp)-[\w-]+\.(js|css)$/;

/**
 * Tells index.html which files hold the reader's screens, so its early script can ask for them
 * together with the app's code instead of after it has run (measured 2026-12-20 on a 4x slower
 * CPU and 4G: 0.6 s later). Other addresses do not ask for them.
 */
function readerChunks(): Plugin {
  return {
    name: 'insighta-reader-chunks',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle ?? {};
        // what the page already asks for itself (the app's code and what it is built from)
        const inPage = (f: string): boolean => html.includes('/' + f);
        const want = new Set<string>();
        // a screen's file cannot run before the files it imports are here: they are asked for
        // with it (the browser does not follow a preloaded file's imports by itself)
        const add = (f: string): void => {
          if (want.has(f) || inPage(f)) return;
          const c = bundle[f];
          if (!c) return;
          want.add(f);
          if (c.type !== 'chunk') return;
          for (const dep of c.imports) add(dep);
          for (const css of c.viteMetadata?.importedCss ?? []) add(css);
        };
        for (const f of Object.keys(bundle)) if (READER_CHUNKS.test(f)) add(f);
        const files = [...want].map((f) => '/' + f).sort();
        // the faces of the personas every reader is offered: asked for with the page, so the
        // one in the top row and the ones in the list are here when they are first drawn
        const faces = Object.keys(bundle)
          .filter((f) => READER_FACES.test(f))
          .map((f) => '/' + f)
          .sort();
        return html
          .replace('/*__READER_CHUNKS__*/[]', JSON.stringify(files))
          .replace('/*__READER_FACES__*/[]', JSON.stringify(faces));
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // CP449 — explicit static replacement for VITE_CHATBOT_PROVIDER. Vite's
  // automatic process.env pickup proved unreliable in our Docker prod build
  // (verified: even after writing .env.production.local, the bundle still
  // dead-code-eliminated the qwen-lora branch). This explicit `define` is
  // the canonical Vite pattern for build-arg → import.meta.env injection
  // when the key isn't present in committed .env files.
  const explicitDefines: Record<string, string> = {};
  const VITE_INJECT_KEYS = ['VITE_CHATBOT_PROVIDER'] as const;
  for (const key of VITE_INJECT_KEYS) {
    const value = process.env[key] || env[key] || '';
    explicitDefines[`import.meta.env.${key}`] = JSON.stringify(value);
  }

  return {
    base: '/',
    define: explicitDefines,
    server: {
      host: '::',
      port: 8081,
      proxy: {
        '/api': {
          target: env.VITE_API_URL || 'http://localhost:3000',
          changeOrigin: true,
          secure: false,
        },
        '/health': {
          target: env.VITE_API_URL || 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
    plugins: [
      readerChunks(),
      react(),
      VitePWA({
        // 2026-04-22 (Phase 2 re-scoped): switched from 'prompt' to
        // 'autoUpdate' so newly-deployed JS bundles take over on the
        // user's next navigation instead of waiting for an explicit
        // "Reload" prompt that users never accept. This was the root
        // cause of `wizard-stream` receiving 0 prod calls after the
        // 2026-04-21 wizard redesign deploy — users stayed on the old
        // cached bundle that still hit the 21-28s legacy path.
        //
        // `autoUpdate` writes a SKIP_WAITING message to the new worker
        // when it activates; the worker registration snippet in main.tsx
        // scopes the takeover to page navigations so a user typing into
        // the wizard is not reloaded mid-session.
        registerType: 'autoUpdate',
        includeAssets: ['vite.svg'],
        manifest: {
          name: 'Insighta',
          // home screen name and colours (design "app-icon" manifest, James 2026-12-04)
          short_name: 'insighta',
          description: 'Organize, annotate, and gain insights from your saved content',
          theme_color: '#F7F5F0',
          background_color: '#F7F5F0',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            { src: '/app-icon/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/app-icon/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            {
              src: '/app-icon/icon-maskable-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/app-icon/icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          // Static-asset URLs (anything ending in a file extension, e.g.
          // /beta-notice.gif) must NOT fall back to index.html. Without this,
          // typing an asset URL in the address bar is treated as a navigation
          // and the SPA serves its 404 route instead of the real file
          // (a PWA-registered browser returned 404 for /beta-notice.gif while
          // the server served the GIF fine). Let these hit the network.
          // /mobile is a standalone static page (its own PWA manifest/scope),
          // not an SPA route — the app-shell fallback must not swallow it.
          // /learning deep links (note-ready email CTA) must always run the
          // CURRENT bundle: a stale SW serving the precached index.html ran
          // pre-?view=note code and opened the player instead of the note
          // (owner-reported, 2026-07-14). Hard navigations to /learning hit
          // the network for fresh index.html; in-app moves are client-side
          // routing and never reach the SW navigation route.
          // `/keel` is Grafana, served by a separate Ingress on this same
          // host. Without it here the service worker answers the navigation
          // from its cache, the SPA router finds no such route, and the page
          // is the app's own 404 -- the request never reaches Grafana at all.
          // Measured 2026-09-07: the browser sat on https://insighta.one/keel/
          // and issued /api/v1/mandalas/list, which is the app booting.
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/keel(\/|$)/,
            /^\/mobile(\/|$)/,
            /^\/dial(\/|$)/,
            /^\/learning\//,
            // /morning-cards (stg watch screen, player lab): a device that visited before was
            // served the precached index.html of an older bundle without the new route and showed
            // the app's 404 (iPhone, 2026-11-13). Hard navigations fetch the current index.html.
            /^\/morning-cards(\/|$)/,
            /\.[^/]+$/,
          ],
          // 2026-04-22 (Phase 2 re-scoped): removed the `/api/*`
          // StaleWhileRevalidate runtime cache. Serving stale API
          // responses is incorrect for mandala-create / wizard-stream
          // / card endpoints — users were seeing stale recommendations
          // and creation responses. Fonts stay cached because they are
          // immutable binary assets.
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts',
                expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      mode === 'analyze' &&
        visualizer({
          open: true,
          filename: 'dist/stats.html',
          gzipSize: true,
          brotliSize: true,
        }),
    ].filter(Boolean),
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@app': path.resolve(__dirname, './src/app'),
        '@pages': path.resolve(__dirname, './src/pages'),
        '@widgets': path.resolve(__dirname, './src/widgets'),
        '@features': path.resolve(__dirname, './src/features'),
        '@entities': path.resolve(__dirname, './src/entities'),
        '@shared': path.resolve(__dirname, './src/shared'),
      },
    },
    optimizeDeps: {
      include: ['react-error-boundary', '@rive-app/react-canvas'],
    },
    build: {
      outDir: 'dist',
      sourcemap: mode !== 'production',
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'ui-vendor': [
              '@radix-ui/react-alert-dialog',
              '@radix-ui/react-avatar',
              '@radix-ui/react-collapsible',
              '@radix-ui/react-dialog',
              '@radix-ui/react-dropdown-menu',
              '@radix-ui/react-label',
              '@radix-ui/react-scroll-area',
              '@radix-ui/react-select',
              '@radix-ui/react-separator',
              '@radix-ui/react-slot',
              '@radix-ui/react-switch',
              '@radix-ui/react-toast',
              '@radix-ui/react-toggle-group',
              '@radix-ui/react-tooltip',
            ],
            'query-vendor': ['@tanstack/react-query'],
            'supabase-vendor': ['@supabase/supabase-js'],
            'i18n-vendor': ['i18next', 'react-i18next', 'i18next-browser-languagedetector'],
            'dnd-vendor': ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
            'motion-vendor': ['framer-motion'],
            'utils-vendor': [
              'date-fns',
              'class-variance-authority',
              'clsx',
              'tailwind-merge',
              'zod',
            ],
          },
        },
      },
    },
  };
});
