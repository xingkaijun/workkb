import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 移除构建产物中的 crossorigin 属性（Electron file:// 协议下会导致 CORS 失败）
function removeCrossOrigin() {
  return {
    name: 'remove-crossorigin',
    enforce: 'post' as const,
    transformIndexHtml(html: string) {
      return html.replace(/ crossorigin/g, '');
    }
  };
}

export default defineConfig({
  plugins: [react(), removeCrossOrigin()],
  root: 'src/renderer',
  base: './',
  server: {
    host: true,
    port: 15173,
    strictPort: true
  },
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    modulePreload: false
  }
});
