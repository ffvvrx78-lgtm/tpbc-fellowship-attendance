import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig(({ mode }) => {
  const isPages = mode === 'pages';
  const isLocalNode = mode === 'standalone';
  const useCloudflare = !isPages && !isLocalNode;

  return {
    base: isPages ? './' : '/',
    plugins: [
      react(),
      tailwindcss(),
      ...(useCloudflare ? [cloudflare({ viteEnvironment: { name: 'worker' } })] : []),
    ],
    ...(useCloudflare
      ? {
          environments: {
            worker: {
              build: { sourcemap: true },
            },
          },
        }
      : {}),
    server: {
      port: 5173,
      ...(isLocalNode
        ? {
            proxy: {
              '/api': {
                target: 'http://localhost:3000',
                changeOrigin: true,
              },
            },
          }
        : {}),
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
  };
});
