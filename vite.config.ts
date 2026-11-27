import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    // Django trusts only this origin for CSRF (FRONTEND_URL), so fail loudly
    // instead of silently moving to 5174 when the port is taken.
    strictPort: true,
    open: true,
    // The Django API (backend/) runs on 8000; proxying keeps it same-origin,
    // so session and CSRF cookies work without CORS.
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/media': 'http://127.0.0.1:8000',
    },
  },
});
