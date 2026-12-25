import next from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import tseslint from 'typescript-eslint';

const unused = {
  '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
};

export default [
  { ignores: ['**/.venv/**', '**/dist/**', '**/.next/**', '**/next-env.d.ts', 'apps/web/lib/api-schema.ts', 'playwright-report/**', 'test-results/**'] },
  ...[...next, ...nextTypescript].map((config) => ({ ...config, files: ['apps/web/**/*.{ts,tsx}'] })),
  { files: ['apps/web/**/*.{ts,tsx}'], settings: { next: { rootDir: 'apps/web' } }, rules: unused },
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: ['apps/api/**/*.ts', 'scripts/**/*.ts', 'e2e/**/*.ts'],
  })),
  {
    files: ['apps/api/**/*.ts', 'scripts/**/*.ts', 'e2e/**/*.ts'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      ...unused,
      // A forgotten await in a transaction would commit before the work is done.
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  {
    // Response bodies in tests are not typed.
    files: ['apps/api/test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },
];
