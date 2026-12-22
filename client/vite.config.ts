import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';

// The source maps move out of dist (public) into dist-karten, where the server
// uses them to say which source line a reported error came from
// (server/src/clientFehler.ts).
const DIST = path.resolve(__dirname, 'dist');
const KARTEN = path.resolve(__dirname, 'dist-karten');
const kartenBeiseite: Plugin = {
  name: 'karten-beiseite',
  apply: 'build',
  closeBundle() {
    fs.rmSync(KARTEN, { recursive: true, force: true });
    fs.mkdirSync(KARTEN);
    const assets = path.join(DIST, 'assets');
    for (const f of fs.readdirSync(assets)) if (f.endsWith('.map')) fs.renameSync(path.join(assets, f), path.join(KARTEN, f));
  },
};

export default defineConfig({
  plugins: [react(), kartenBeiseite],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared/src'),
    },
  },
  build: {
    sourcemap: 'hidden', // no reference in the files; see kartenBeiseite
    rollupOptions: {
      output: {
        // React and the router change rarely, the app with every release: in a
        // file of their own they stay in the browser's cache across releases.
        manualChunks: (id) =>
          /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/.test(id) ? 'react' : undefined,
      },
    },
  },
  server: {
    // 5180 bleibt der Normalfall (5173 ist auf dieser Maschine für einen
    // anderen Prozess reserviert); PORT erlaubt eine zweite Instanz daneben,
    // ohne dass sich beide um den Port streiten.
    port: Number(process.env.PORT) || 5180,
    proxy: {
      '/api': 'http://localhost:3001',
      '/ws': { target: 'ws://localhost:3001', ws: true },
    },
  },
});
