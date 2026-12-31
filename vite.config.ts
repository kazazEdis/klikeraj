import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import type {PreviewServer, ViteDevServer} from 'vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vitest/config';
import {offline, pages} from './scripts/offline.ts';

// Mirror Cloudflare Pages' literal permanent redirects in dev and preview.
function redirects(server: ViteDevServer | PreviewServer) {
  const routes = new Map<string, string>();
  // Pages redirects directory URLs to their trailing-slash form.
  for (const path of pages) {
    if (path.endsWith('/inventory-tracker/'))
      routes.set(path.slice(0, -1), path);
  }
  for (const line of readFileSync('public/_redirects', 'utf8').split('\n')) {
    const [from, to, status] = line.trim().split(/\s+/);
    if (status === '301') routes.set(from, to);
  }
  server.middlewares.use((request, response, next) => {
    const url = new URL(request.url || '/', 'http://localhost');
    const target = routes.get(url.pathname);
    if (!target) return next();
    response.writeHead(301, {Location: target + url.search});
    response.end();
  });
}

export default defineConfig({
  root: 'site',
  publicDir: '../public',
  envDir: '..',
  plugins: [
    react(),
    offline(),
    {
      name: 'pages-redirects',
      configureServer: redirects,
      configurePreviewServer: redirects,
    },
  ],
  server: {port: 3000},
  build: {
    outDir: '../build',
    emptyOutDir: true,
    rolldownOptions: {input: pages.map((path) => resolve('site' + path + 'index.html'))},
  },
  test: {environment: 'jsdom', globals: true},
});
