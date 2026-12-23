import { defineConfig } from 'vite';

// GitHub Pages serves this repo under /adobeweb/
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/adobeweb/' : '/',
  build: {
    target: 'es2022',
  },
}));
