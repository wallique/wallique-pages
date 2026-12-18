import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  // the editor imports the default policy texts from ../legal/pages.json
  server: { fs: { allow: ['..'] } }
})
