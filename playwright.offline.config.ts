import { defineConfig } from '@playwright/test'
import developmentConfig from './playwright.config'

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/offline-package.spec.ts',
  outputDir: './test-results-offline',
  use: {
    baseURL: 'http://127.0.0.1:8765/',
    serviceWorkers: 'block',
  },
  projects: developmentConfig.projects,
})
