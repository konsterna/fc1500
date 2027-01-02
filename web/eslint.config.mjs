import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import functional from 'eslint-plugin-functional';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { functional },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-ignore': true, 'ts-expect-error': true, 'ts-nocheck': true, 'ts-check': false }],
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { allowDefaultCaseForExhaustiveSwitch: false, requireDefaultForNonUnion: true }],
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
      '@typescript-eslint/strict-boolean-expressions': ['error', { allowString: false, allowNumber: false, allowNullableObject: false, allowNullableBoolean: false, allowNullableString: false, allowNullableNumber: false, allowAny: false }],
      'prefer-const': 'error', 'no-var': 'error', 'no-param-reassign': 'error',
      'functional/no-let': 'error',
      'functional/immutable-data': ['error', { ignoreImmediateMutation: true }],
      'functional/prefer-readonly-type': ['error', { allowLocalMutation: false, ignoreClass: false }],
      'functional/no-loop-statements': 'error', 'functional/no-classes': 'error',
      'functional/no-this-expressions': 'error', 'functional/no-throw-statements': 'error',
      '@typescript-eslint/no-floating-promises': 'error', '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error', '@typescript-eslint/only-throw-error': 'error', 'no-console': 'error'
    }
  },
  // Test files (carve-out conditions: ADR 0008): assertions fail
  // by throwing, and fixtures are built by incremental mutation
  // before the pure subject under test is invoked, so the two
  // functional rules that ban exactly those mechanics are off.
  // The full type-checked rule set still applies to test files.
  { files: ['**/*.test.ts', '**/*.spec.ts'], rules: { 'functional/no-throw-statements': 'off', 'functional/immutable-data': 'off' } },
  // The imperative shell - src/main.ts, src/deviceview.ts,
  // src/workbench.ts, src/sourceeditor.ts and src/panels/**
  // (carve-out conditions: ADR 0008): the canvas
  // 2D context is stateful by specification (fillStyle and
  // globalAlpha are properties, not methods), so immutable-data
  // cannot apply to it; and the shell holds the session and the
  // panels' state in mutable holders that key events, timers
  // and the display loop both drive, which no-let and
  // prefer-readonly-type cannot express. Every other strict
  // rule still applies to the shell, and all logic lives in the
  // pure modules these rules do cover.
  {
    files: ['src/main.ts', 'src/deviceview.ts', 'src/workbench.ts',
      'src/sourceeditor.ts', 'src/sound.ts', 'src/panels/**/*.ts'],
    rules: {
      'functional/immutable-data': 'off',
      'functional/no-let': 'off',
      'functional/prefer-readonly-type': 'off',
    },
  },
  { ignores: ['dist/**', 'node_modules/**', 'eslint.config.mjs', 'public/**'] }
);
