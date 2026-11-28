import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths: the build runs from any folder, such as the repository's
  // GitHub Pages address (/atomz-evo/).
  base: './',
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
});
