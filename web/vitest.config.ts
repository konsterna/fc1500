import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    globals: false, environment: 'node', include: ['tests/**/*.test.ts', 'src/**/*.test.ts'], clearMocks: true, restoreMocks: true,
    // src/main.ts is excluded from coverage: it is the thin imperative
    // shell (DOM wiring only, no logic). All logic lives in pure
    // modules and is unit-tested; the shell is exercised by the
    // browser smoke test in CI-era issues, not by unit coverage.
    coverage: {
      provider: 'v8', enabled: true, reporter: ['text', 'json-summary'], include: ['src/**/*.ts'], exclude: ['src/**/*.test.ts', 'src/**/types.ts', 'src/main.ts'],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 }
    }
  }
});
