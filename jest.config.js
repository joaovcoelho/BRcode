module.exports = {
  preset: '@react-native/jest-preset',
  globalSetup: '<rootDir>/scripts/jest-global-setup.js',
  // Each worker holds ~0.5 GB; half the cores keeps memory use moderate.
  maxWorkers: '50%',
  testPathIgnorePatterns: [
    '/node_modules/',
    '/vendor/',
    '/android/',
    '/ios/',
    '/__tests__/fixtures/',
    '<rootDir>/build/',
    '<rootDir>/site/',
  ],
  modulePathIgnorePatterns: [
    '<rootDir>/vendor/vscode/extensions',
    '<rootDir>/vendor/vscode/test',
    '<rootDir>/vendor/vscode/out',
    '<rootDir>/vendor/vscode/build',
    '<rootDir>/build/',
    '<rootDir>/site/',
  ],
  moduleNameMapper: {
    'observableInternal/logging/debugger/debuggerApi(\\.js)?$':
      '<rootDir>/src/core/vscode-shims/empty.js',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  // Overriding `haste` replaces the preset's; keep its platforms or `./Platform` self-resolves.
  haste: {
    defaultPlatform: 'android',
    platforms: ['android', 'ios', 'native'],
    throwOnModuleCollision: false,
  },
};
