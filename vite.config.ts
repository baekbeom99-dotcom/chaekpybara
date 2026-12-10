import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/chaekpybara/' : '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'images/opening-poster.png',
        'images/capy-reading.jpg',
        'images/capy-away.jpg',
        'images/capy-shh.jpg',
        'images/capy-celebrate.jpg',
        'images/pwa-192.png',
        'images/pwa-512.png',
      ],
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,svg,wasm,task}'],
      },
      manifest: {
        name: '2026 독서의 달 · 책피바라',
        short_name: '책피바라',
        description: '태블릿 독서 자세·소음 인식 및 포인트 키오스크',
        theme_color: '#eef4f8',
        background_color: '#eef4f8',
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone'],
        orientation: 'landscape',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'images/pwa-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'images/pwa-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
