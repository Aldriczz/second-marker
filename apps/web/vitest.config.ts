import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@contract': `${import.meta.dirname}/lib/api-schema.ts`,
      '@': import.meta.dirname,
    },
  },
  test: { include: ['{lib,components}/**/*.test.{ts,tsx}'] },
});
