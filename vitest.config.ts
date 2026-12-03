import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    root: './',
    // e2e (test/*.e2e-spec.ts) haqiqiy bazani talab qiladi — `pnpm test:e2e` bilan alohida (vitest.e2e.config.ts).
    include: ['src/**/*.spec.ts', 'scripts/**/*.spec.mjs'],
  },
});
