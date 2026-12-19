import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte()],
  build: {
    rollupOptions: {
      output: {
        // Keep the renderer cacheable across shader and simulation changes.
        manualChunks: { three: ['three'] },
      },
    },
  },
})
