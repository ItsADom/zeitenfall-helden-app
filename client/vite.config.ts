import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared/src'),
    },
  },
  build: {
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
