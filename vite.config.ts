import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { nitro } from 'nitro/vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

// Propagate ONLY the verified public STAGING URL and sb_publishable_* key into Vite's
// NEXT_PUBLIC_STAGING_* env when unset in the runtime. Never exposes sb_secret_*, service_role,
// PG DSN, or Production values, and never modifies the public Production client vars.
const _stagingUrl = (process.env.STAGING_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
const _stagingPubKey = (process.env.STAGING_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
const _prodUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
if (
  !process.env.NEXT_PUBLIC_STAGING_SUPABASE_URL &&
  _stagingUrl === 'https://rolpapzbszmfdhrfqkfy.supabase.co' &&
  _stagingUrl !== _prodUrl
) {
  process.env.NEXT_PUBLIC_STAGING_SUPABASE_URL = _stagingUrl
}
if (
  !process.env.NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY &&
  _stagingPubKey.startsWith('sb_publishable_')
) {
  process.env.NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY = _stagingPubKey
}

const _stagingPgDsn = (process.env.STAGING_PG_DSN ?? '').trim()
const _collectorToken = (process.env.ONZE_INTERNAL_COLLECTOR_TOKEN ?? '').trim()
const _weakCollector = new Set(['changeme', 'demo', 'example', 'test', 'token', 'secret', 'onze-ci'])
if (
  _stagingUrl === 'https://rolpapzbszmfdhrfqkfy.supabase.co' &&
  _stagingUrl !== _prodUrl &&
  _stagingPubKey.startsWith('sb_publishable_') &&
  _stagingPgDsn.includes('rolpapzbszmfdhrfqkfy') &&
  !_stagingPgDsn.includes('nbstkcvovldxjqddvrvn') &&
  _collectorToken.length >= 16 &&
  !_weakCollector.has(_collectorToken.toLowerCase())
) {
  if (!process.env.ONZE_ADMIN_STORAGE_MODE) {
    process.env.ONZE_ADMIN_STORAGE_MODE = 'staging'
  }
  if (!process.env.ONZE_ADMIN_USE_ATOMIC_RPCS) {
    process.env.ONZE_ADMIN_USE_ATOMIC_RPCS = '1'
  }
}

export default defineConfig({
  plugins: [
    tanstackStart(),
    nitro({
      routeRules: {
        '/**': {
          headers: {
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
            'Strict-Transport-Security': 'max-age=63072000',
            'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
          },
        },
      },
    }),
    tailwindcss(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'ONZE CI — Le football autrement',
        short_name: 'ONZE CI',
        description: 'La plateforme indépendante du football ivoirien.',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        background_color: '#F8F8F8',
        theme_color: '#00A651',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2}'],
        navigateFallback: null,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname === '/api/published-content',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'onze-ci-published-snapshot',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 4, maxAgeSeconds: 300 },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/media/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'onze-ci-published-media',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 80, maxAgeSeconds: 604800 },
            },
          },
          {
            urlPattern: ({ request, url }) =>
              request.destination === 'image' && !url.pathname.startsWith('/api/media/'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'onze-ci-images',
              expiration: { maxEntries: 40, maxAgeSeconds: 604800 },
            },
          },
        ],
      },
      devOptions: { enabled: true, type: 'module' },
    }),
  ],
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  resolve: {
    alias: { '@': new URL('./src', import.meta.url).pathname },
  },
  server: { host: '0.0.0.0', port: 3000, allowedHosts: true },
})
