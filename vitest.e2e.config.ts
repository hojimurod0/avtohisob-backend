import { defineConfig } from 'vitest/config';

/** E2E: haqiqiy PostgreSQL va .env talab qilinadi (CI da ishlatilmaydi): `pnpm test:e2e`. */
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
  },
});
