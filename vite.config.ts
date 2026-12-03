import { defineConfig } from 'vite';

// GitHub Pages serves the site from /<repo>/, so production builds use that base path.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/ProjectObsidianViper/' : '/',
  server: { port: 5173, open: false },
  build: { chunkSizeWarningLimit: 2000, target: 'es2020' },
}));
