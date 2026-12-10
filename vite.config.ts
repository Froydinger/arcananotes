import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from 'vite-plugin-pwa';
import arcNotesManifest from './public/manifest.json';

const FALLBACK_SUPABASE_URL = 'https://cleqowfvjqnuybfdwrqc.supabase.co';
const FALLBACK_SUPABASE_PUBLISHABLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNsZXFvd2Z2anFudXliZmR3cnFjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM3OTA0NTgsImV4cCI6MjA4OTM2NjQ1OH0.n7vjwhpe56AAbp_Cb3j-wloLyMzmX6GLDgds362gobU';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const supabaseUrl = env.VITE_SUPABASE_URL || env.SUPABASE_URL || FALLBACK_SUPABASE_URL;
  const supabasePublishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || FALLBACK_SUPABASE_PUBLISHABLE_KEY;

  return {
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(supabasePublishableKey),
    },
    server: {
      host: "::",
      port: 8080,
    },
    plugins: [
      react(),
      mode === 'development' &&
      componentTagger(),
      {
        name: 'arc-notes-legacy-manifest',
        apply: 'build',
        // Older installs may still request Vite PWA’s previous manifest URL.
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'manifest.webmanifest',
            source: JSON.stringify(arcNotesManifest),
          });
        },
      } satisfies Plugin,
      VitePWA({
        registerType: 'autoUpdate',
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg}', 'manifest.webmanifest'],
          // Force immediate update check and cache invalidation
          skipWaiting: true,
          clientsClaim: true,
          // More aggressive cache strategy to ensure updates
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days instead of 1 year
                }
              }
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days instead of 1 year
                }
              }
            }
          ],
          // Add navigation fallback for SPA
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/_/, /\/[^/?]+\.[^/]+$/, /^\/~oauth/],
        },
        // Force immediate reload when update is available
        devOptions: {
          enabled: false
        },
        // The HTML points to the public manifest. Do not inject a second manifest link.
        includeAssets: [
          'manifest.json',
          'arc-notes-archie-favicon-v1.svg',
          'arc-notes-archie-favicon-v1.png',
          'arc-notes-archie-apple-v1.png',
          'arc-notes-archie-192-v1.png',
          'arc-notes-archie-512-v1.png',
        ],
        manifest: false,
      })
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    optimizeDeps: {
      include: [
        'react-markdown',
        '@lovable.dev/cloud-auth-js',
      ],
    },
  };
});
