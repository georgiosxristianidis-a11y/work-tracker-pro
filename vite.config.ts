import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import {defineConfig, Plugin} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function watchPackageJson(): Plugin {
  return {
    name: 'watch-package-json',
    configureServer(server) {
      const pkgPath = path.resolve(__dirname, 'package.json');
      server.watcher.add(pkgPath);
      server.watcher.on('change', (file) => {
        if (path.resolve(file) === pkgPath) {
          server.restart();
        }
      });
    },
  };
}

// Emits /version.json so a deploy can be matched to the exact commit it was built from.
function emitVersionFile(version: string): Plugin {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '';
  return {
    name: 'emit-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version, commit }) + '\n',
      });
    },
  };
}

function preloadEpilogueFont(): Plugin {
  return {
    name: 'preload-epilogue-font',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle) return;
        const fontFile = Object.keys(ctx.bundle).find(
          (file) => file.includes('epilogue-latin-wght-normal') && file.endsWith('.woff2')
        );
        if (!fontFile) return;
        return [
          {
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: `/${fontFile}`,
              as: 'font',
              type: 'font/woff2',
              crossorigin: '',
            },
            injectTo: 'head-prepend',
          },
        ];
      },
    },
  };
}

export default defineConfig(() => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));
  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [
      react(), 
      tailwindcss(),
      preloadEpilogueFont(),
      watchPackageJson(),
      emitVersionFile(pkg.version),
      VitePWA({
        registerType: 'autoUpdate',
        workbox: {
          // Only the default Epilogue face is precached; optional fonts from the Fonts
          // screen load on demand and land in font-cache below.
          globPatterns: ['**/*.{js,css,html,svg,png}', '**/epilogue-latin-wght-normal*.woff2'],
          globIgnores: [
            '**/vendor-pdf*.js',
            '**/vendor-charts*.js',
            '**/vendor-supabase*.js',
            '**/html2canvas*.js',
            '**/jsQR*.js',
            '**/purify.es*.js',
            '**/FinancialDashboardView*.js',
            '**/DevicePairModal*.js',
            '**/DevicePairingController*.js',
            '**/cloud-sync-runner*.js',
            '**/particle-celebration*.js',
            '**/logo-export.png',
          ],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024, // 6 MB to guarantee heavy charts cache in airplane mode
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.endsWith('.woff2'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'font-cache',
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year; file names carry content hashes
                },
              },
            },
            {
              urlPattern: ({ url }) =>
                /vendor-(pdf|charts|supabase)|html2canvas|jsQR|purify\.es|FinancialDashboardView|DevicePair|cloud-sync-runner|particle-celebration/.test(
                  url.pathname
                ),
              handler: 'CacheFirst',
              options: {
                cacheName: 'heavy-chunks-cache',
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
                },
              },
            },
          ],
        },
        manifest: {
          name: 'Work Tracker Pro',
          short_name: 'Work Pro',
          theme_color: '#1a1a1a',
          background_color: '#f4f1ea',
          display: 'standalone',
          orientation: 'portrait',
          icons: [
            { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          ]
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      modulePreload: {
        polyfill: false,
        resolveDependencies(_filename, deps) {
          return deps.filter(
            (dep) =>
              !dep.includes('vendor-pdf') &&
              !dep.includes('vendor-charts') &&
              !dep.includes('vendor-supabase') &&
              !dep.includes('vendor-motion') &&
              !dep.includes('html2canvas') &&
              !dep.includes('DevicePairModal') &&
              !dep.includes('DevicePairingController') &&
              !dep.includes('cloud-sync-runner') &&
              !dep.includes('FinancialDashboardView') &&
              !dep.includes('jsQR')
          );
        },
      },
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/') ||
              id.includes('node_modules/zustand/') ||
              id.includes('preload-helper')
            ) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/motion')) {
              return 'vendor-motion';
            }
            if (id.includes('node_modules/@supabase/')) {
              return 'vendor-supabase';
            }
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-') || id.includes('node_modules/victory')) {
              return 'vendor-charts';
            }
            if (id.includes('node_modules/jspdf') || id.includes('node_modules/jspdf-autotable') || id.includes('node_modules/html2canvas') || id.includes('node_modules/canvg')) {
              return 'vendor-pdf';
            }
          }
        }
      }
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâ€”file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      fs: {
        allow: [path.resolve(__dirname, '..')],
      },
    },
  };
});
