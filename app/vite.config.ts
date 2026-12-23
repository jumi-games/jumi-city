import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: '../city3d-build',
    emptyOutDir: true,
    sourcemap: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
  },
  server: { host: true },
});
