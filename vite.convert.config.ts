import { defineConfig } from 'vite';
import path from 'node:path';

// Nástroj pro hromadný převod programů (scripts/convert.ts) → tools/convert.mjs pro Node.
export default defineConfig({
  publicDir: false,
  build: {
    ssr: path.resolve(__dirname, 'scripts/convert.ts'),
    outDir: 'tools',
    emptyOutDir: true,
    copyPublicDir: false,
    rollupOptions: { output: { entryFileNames: 'convert.mjs', format: 'es' } },
  },
});
