import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Preserve the existing Render publish directory and public API configuration.
  build: { outDir: 'build' },
  envPrefix: ['VITE_', 'REACT_APP_API_URL'],
  server: { port: 3000, strictPort: true },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setupTests.js'],
    environmentOptions: { jsdom: { url: 'http://localhost:3000/' } },
  },
});
