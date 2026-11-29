import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {},
  preload: {
    build: {
      lib: { formats: ['cjs'] },
      rollupOptions: { output: { entryFileNames: 'index.cjs' } },
    },
  },
  renderer: {
    plugins: [{
      name: 'archlab-dev-csp',
      transformIndexHtml(html, { server }) {
        return server
          ? html.replace("connect-src 'none'", "connect-src 'self' ws://localhost:* ws://127.0.0.1:*")
          : html;
      },
    }],
    build: { rolldownOptions: { checks: { moduleLevelDirective: false } } },
  },
});
