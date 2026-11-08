import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

// The UI imports the pure domain layer from the backend (../../src/domain)
// so forecasts in local mock mode use exactly the same maths as production.
export default defineConfig({
  plugins: [react()],
  base: './', // Forge Custom UI serves assets from a relative path
  resolve: {
    alias: { '@domain': fileURLToPath(new URL('../../src/domain', import.meta.url)) },
  },
  server: { fs: { allow: ['../..'] } },
  build: { outDir: 'build', emptyOutDir: true },
});
