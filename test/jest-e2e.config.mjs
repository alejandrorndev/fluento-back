import { baseConfig } from '../jest.config.mjs';

/** @type {import('jest').Config} */
export default {
  ...baseConfig,
  rootDir: '.',
  testRegex: '.e2e-spec.ts$',
  // Todas las suites comparten la base de pruebas: una a la vez.
  maxWorkers: 1,
};
