import { baseConfig } from '../jest.config.mjs';

/** @type {import('jest').Config} */
export default {
  ...baseConfig,
  rootDir: '.',
  testRegex: '.e2e-spec.ts$',
};
