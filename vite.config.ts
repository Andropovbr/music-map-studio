import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1' },
  test: { include: ['tests/unit/**/*.test.ts'] },
})
