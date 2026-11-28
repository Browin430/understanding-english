import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Electron 打包后用 file:// 协议加载 dist/index.html，
  // 必须用相对路径，否则 /assets/... 会解析到盘符根目录导致页面空白。
  base: './',
  server: {
    watch: {
      // electron-builder 的打包输出。dev server 的文件监视会在 win-unpacked.tmp 上挂句柄，
      // 导致打包时重命名该目录失败（EPERM），所以从监视中排除。
      ignored: ['**/release/**'],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    environment: 'node',
    exclude: [...configDefaults.exclude, '**/.cache/**', '**/release/**'],
  },
});
