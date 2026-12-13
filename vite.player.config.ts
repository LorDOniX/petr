import { defineConfig } from 'vite';
import path from 'node:path';

// Přehrávač pro export samostatné hry: jeden soubor public/petr-player.js (bez editoru).
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'public',
    emptyOutDir: false,
    copyPublicDir: false,
    lib: {
      entry: path.resolve(__dirname, 'src/player.ts'),
      name: 'PetrPlayer',
      formats: ['iife'],
      fileName: () => 'petr-player.js',
    },
    chunkSizeWarningLimit: 2000,
  },
});
