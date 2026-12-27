import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => {
  const projectRoot = fileURLToPath(new URL('../', import.meta.url));
  const env = loadEnv(mode, projectRoot, '');

  return {
    envDir: projectRoot,
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      proxy: {
        '/api': env.VITE_API_BASE_URL || 'http://localhost:4000',
        '/ws': {
          target: env.VITE_API_BASE_URL || 'http://localhost:4000',
          ws: true,
        },
      },
    },
  };
});
