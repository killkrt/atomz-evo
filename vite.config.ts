import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  // Relative paths: the build runs from any folder, such as the repository's
  // GitHub Pages address (/atomz-evo/).
  base: './',
  plugins: [react(), tailwindcss()],
  // The game's version, from package.json, shown on the title screen.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5173, strictPort: true },
  // The training and AI workers import ES modules (M6).
  worker: { format: 'es' },
});
