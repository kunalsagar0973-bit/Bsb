import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const VIRTUAL_FIREBASE_ID = 'virtual:varkyro-firebase-config';
const RESOLVED_VIRTUAL_FIREBASE_ID = `\0${VIRTUAL_FIREBASE_ID}`;
const PUBLIC_FIREBASE_KEYS = [
  'apiKey',
  'authDomain',
  'projectId',
  'storageBucket',
  'messagingSenderId',
  'appId',
] as const;

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'varkyro-firebase-config',
        resolveId(id: string) {
          if (id === VIRTUAL_FIREBASE_ID) {
            return RESOLVED_VIRTUAL_FIREBASE_ID;
          }
          return null;
        },
        load(id: string) {
          if (id !== RESOLVED_VIRTUAL_FIREBASE_ID) {
            return null;
          }
          const configPath = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
          if (!fs.existsSync(configPath)) {
            return 'export default null;';
          }
          try {
            const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
            const sanitized: Record<string, string> = {};
            for (const key of PUBLIC_FIREBASE_KEYS) {
              const value = raw[key];
              if (typeof value === 'string' && value.trim()) {
                sanitized[key] = value.trim();
              }
            }
            if (!sanitized.apiKey || !sanitized.projectId) {
              return 'export default null;';
            }
            return `export default ${JSON.stringify(sanitized)};`;
          } catch {
            return 'export default null;';
          }
        },
      },
      react(),
      tailwindcss(),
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
          const internalPdfDir = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(internalPdfDir)) {
            fs.rmSync(internalPdfDir, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // Allow disabling HMR in hosted preview environments via DISABLE_HMR=true.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
