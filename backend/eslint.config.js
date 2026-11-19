import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-namespace': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['error', 'warn'] }],
      // Security: raw unsafe SQL is banned. Use Prisma queries or tagged $queryRaw only.
      'no-restricted-properties': [
        'error',
        { property: '$queryRawUnsafe', message: 'Unsafe raw SQL is banned (SQL injection risk).' },
        { property: '$executeRawUnsafe', message: 'Unsafe raw SQL is banned (SQL injection risk).' },
      ],
    },
  },
  {
    files: ['src/scripts/**', 'scripts/**'],
    rules: { 'no-console': 'off' },
  },
);
