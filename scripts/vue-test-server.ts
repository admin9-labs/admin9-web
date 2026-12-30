import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';

export default async function createVueTestServer() {
  const { createServer } = await import('vite');
  return createServer({
    appType: 'custom',
    configFile: false,
    css: { preprocessorMaxWorkers: 0 },
    optimizeDeps: { noDiscovery: true },
    ssr: { noExternal: ['lodash'], optimizeDeps: { include: ['lodash'] } },
    plugins: [vue()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    server: { middlewareMode: true, hmr: false, ws: false },
  });
}
