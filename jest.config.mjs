/**
 * Em .mjs, não .ts: config TypeScript exigiria `ts-node`, que o projeto não
 * usa em nenhum outro lugar (o runner de dev é o `tsx`).
 *
 * @type {import('jest').Config}
 */
const config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testMatch: ['**/*.spec.ts'],
  setupFiles: ['<rootDir>/test/setup.ts'],
  clearMocks: true,
  restoreMocks: true,
  testTimeout: 60_000,

  // Espelha `paths` do tsconfig.json — mantenha os dois em sincronia.
  moduleNameMapper: {
    '^@domain/(.*)$': '<rootDir>/src/domain/$1',
    '^@application/(.*)$': '<rootDir>/src/application/$1',
    '^@infrastructure/(.*)$': '<rootDir>/src/infrastructure/$1',
    '^@configurations/(.*)$': '<rootDir>/src/configurations/$1',
    '^@shared/(.*)$': '<rootDir>/src/domain/shared/$1',
  },

  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/**/*.spec.ts', '!src/**/*.d.ts'],
  coverageDirectory: 'coverage',
  coverageThreshold: {
    global: { branches: 80, functions: 80, lines: 80, statements: 80 },
  },
};

export { config as default };
