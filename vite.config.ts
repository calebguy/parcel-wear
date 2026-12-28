import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig(({ mode }) => {
  const local = mode === 'demo' || mode === 'test';
  return {
    plugins: [
      react(),
      cloudflare(
        local
          ? {
              configPath: mode === 'demo' ? 'demo/wrangler.jsonc' : 'tests/local/wrangler.jsonc',
              persistState: { path: `.wrangler/${mode}-state` },
              remoteBindings: false,
              inspectorPort: false,
            }
          : undefined,
      ),
    ],
  };
});
