export default {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.ts', '**/?(*.)+(spec|test).ts'],
  collectCoverageFrom: [
    'src/users/service/jws.service.ts',
    'src/users/repository/signing-key.repository.ts',
    'src/services/upload.service.ts',
  ],
  coverageThreshold: {
    './src/users/service/jws.service.ts': {
      branches: 100,
      functions: 100,
      lines: 100,
      statements: 100,
    },
    './src/users/repository/signing-key.repository.ts': {
      branches: 66.66,
      functions: 100,
      lines: 100,
      statements: 100,
    },
    './src/services/upload.service.ts': {
      branches: 100,
      functions: 100,
      lines: 100,
      statements: 100,
    },
  },
  testTimeout: 30000,
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        useESM: true,
      },
    ],
  },
  globals: {
    'ts-jest': {
      useESM: true,
    },
  },
  coverageReporters: ['text', 'html', 'lcov']
};
