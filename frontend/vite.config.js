import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { documentTools } from './document-tools.js';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), documentTools()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:8080', changeOrigin: true } },
  },
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return undefined;
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react-vendor';
          if (/\/node_modules\/(react-router|react-router-dom)\//.test(id)) return 'router-vendor';
          if (id.includes('/node_modules/@fortawesome/')) return 'icons-vendor';
          return undefined;
        },
      },
    },
  },
});
