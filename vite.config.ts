import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig(({ mode }) => {
  const local = ['demo', 'test', 'pr-preview'].includes(mode);
  const configs: Record<string, string> = {
    demo: 'demo/wrangler.jsonc',
    test: 'tests/local/wrangler.jsonc',
    'pr-preview': 'preview/wrangler.jsonc',
  };
  return {
    build: mode === 'pr-preview' ? { outDir: 'dist-preview' } : undefined,
    plugins: [
      react(),
      cloudflare(
        local
          ? {
              configPath: configs[mode],
              persistState: { path: `.wrangler/${mode}-state` },
              remoteBindings: false,
              inspectorPort: false,
            }
          : undefined,
      ),
    ],
  };
});
