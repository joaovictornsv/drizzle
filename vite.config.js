import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Two pages: the game at / and the free videos page at /videos/.
// The videos page doesn't import the game, so it gets its own small bundle.
export default defineConfig({
  build: {
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        videos: resolve(import.meta.dirname, 'videos/index.html'),
      },
    },
  },
});
