import { join, resolve } from 'node:path'

import Vue from '@vitejs/plugin-vue'

import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    Vue(),
  ],
  resolve: {
    alias: {
      '@lemonneko/crop-empty-pixels': resolve(import.meta.dirname, '../../node_modules/@lemonneko/crop-empty-pixels/dist/index.js'),
      '@proj-airi/i18n': resolve(join(import.meta.dirname, '..', '..', 'packages', 'i18n', 'src')),
      '@proj-airi/stage-shared': resolve(join(import.meta.dirname, '..', '..', 'packages', 'stage-shared', 'src')),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
})
