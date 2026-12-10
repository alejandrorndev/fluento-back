// Jest en modo ESM: los paquetes de Nest 12 solo publican ESM, así que Jest se
// ejecuta con `node --experimental-vm-modules` (ver scripts en package.json).
// @swc/jest transpila TypeScript conservando decoradores y su metadata.

/** @type {import('jest').Config} */
export const baseConfig = {
  moduleFileExtensions: ['ts', 'js', 'json'],
  extensionsToTreatAsEsm: ['.ts'],
  testEnvironment: 'node',
  transform: {
    '^.+\\.ts$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', decorators: true },
          transform: { legacyDecorator: true, decoratorMetadata: true },
          target: 'es2023',
        },
        module: { type: 'es6' },
        sourceMaps: 'inline',
      },
    ],
  },
  // Los imports relativos terminan en `.js` (ESM); en pruebas apuntan al `.ts`.
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
};

/** @type {import('jest').Config} */
export default {
  ...baseConfig,
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  collectCoverageFrom: ['**/*.ts', '!main.ts', '!seed/main.ts'],
  coverageDirectory: '../coverage',
};
