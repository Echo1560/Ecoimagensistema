/// <reference types="vitest/config" />
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `base` relativo: funciona en GitHub Pages (/<repo>/) y en servidor local.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    // Solo `src/estilo.test.ts` lee una hoja, y como texto.
    css: { include: [/index\.css\?raw$/] },
    // Los *.spec.ts de e2e/ son de Playwright (npm run test:e2e), no de Vitest.
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
  },
})
