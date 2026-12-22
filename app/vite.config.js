import { defineConfig } from 'vite';

// base './'：產物可放在主站任意子路徑鏡像（相對路徑資產），不綁死網域根目錄。
// outDir ../city3d-build：與舊 city3d/ 並存，驗證通過才切換鏡像指向，不覆蓋舊版。
export default defineConfig({
  base: './',
  build: {
    outDir: '../city3d-build',
    emptyOutDir: true,
    sourcemap: true,
    chunkSizeWarningLimit: 900, // three 本體約 600kB minified，獨立 chunk 預期超限
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'] },
      },
    },
  },
  server: { host: true },
});
