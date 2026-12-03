import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, open: false },
  build: { chunkSizeWarningLimit: 2000, target: 'es2020' },
});
