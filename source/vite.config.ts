import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base: './' keeps every asset path relative, so the same build works at
// https://<user>.github.io/<repo>/ without touching the config again.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', assetsDir: 'assets', target: 'es2020', chunkSizeWarningLimit: 2000 }
})
