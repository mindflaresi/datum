import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

// Project site: https://mindflaresi.github.io/datum/
// Absolute /datum/ keeps assets working with or without a trailing slash.
export default defineConfig({
  base: '/datum/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3847,
    strictPort: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 3847,
    strictPort: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
