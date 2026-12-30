import react from '@vitejs/plugin-react';
import {defineConfig} from 'vitest/config';
import {offline, pages} from './scripts/offline.ts';

export default defineConfig({
  plugins: [react(), offline()],
  server: {port: 3000},
  build: {
    outDir: 'build',
    rolldownOptions: {input: pages.map((path) => '.' + path + 'index.html')},
  },
  test: {environment: 'jsdom', globals: true},
});
