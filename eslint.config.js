import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    // `.runs` holds files the agent and the verifier write while they work:
    // traces, and a generated test per run. They are git-ignored output, not
    // source. A run that is cut short leaves its folder behind, and that must
    // not break the lint step.
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/.runs/**',
    ],
  },

  js.configs.recommended,

  // TypeScript everywhere, with the strict rule set that uses type information.
  // It catches things like a forgotten `await` or an `any` that leaks in.
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: {
          // Config files that belong to no tsconfig.
          allowDefaultProject: ['vitest.config.ts'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Express 5 handles async route handlers, so passing one is fine.
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { arguments: false, attributes: false } },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  // Node code: API, runner, shared helpers, config files.
  {
    files: ['apps/api/**', 'apps/demo-shop/src/**', 'packages/**', 'scripts/**', '*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },

  // The small script that sets the theme before the page is drawn.
  {
    files: ['apps/web/public/*.js'],
    languageOptions: { globals: globals.browser, sourceType: 'script' },
  },

  // Browser code.
  {
    files: ['apps/web/src/**/*.{ts,tsx}', 'apps/demo-shop/client/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },

  // The agent must not know which bug is planted. Only the runner (which
  // starts the shop) and tests may import the demo shop. Everything else in
  // the agent package (the agent loop, the LLM code, the verifier) may not.
  {
    files: ['packages/agent/src/**/*.ts'],
    ignores: ['**/*.test.ts', 'packages/agent/src/runner/**', 'packages/agent/src/test/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@reprolab/demo-shop', '@reprolab/demo-shop/*', '**/demo-shop/**'],
              message:
                'Agent code must not import the demo shop: it would learn the bug flags. Only the runner starts the shop.',
            },
          ],
        },
      ],
    },
  },

  // Mongoose schemas are written as plain objects. That is Mongoose's own
  // documented style, but this rule reads it as "object used as a class".
  {
    files: ['apps/api/src/models.ts', 'apps/demo-shop/src/server/db.ts'],
    rules: { '@typescript-eslint/no-unsafe-class-instance-assignment': 'off' },
  },

  // Tests may use `!` and loose casts on values they have just checked.
  {
    files: ['**/*.test.ts', '**/test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
);
