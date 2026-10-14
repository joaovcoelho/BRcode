module.exports = {
  preset: '@react-native/jest-preset',
  testPathIgnorePatterns: [
    '/node_modules/',
    '/vendor/',
    '/android/',
    '/ios/',
    '/__tests__/fixtures/',
  ],
  modulePathIgnorePatterns: [
    '<rootDir>/vendor/vscode/extensions',
    '<rootDir>/vendor/vscode/test',
    '<rootDir>/vendor/vscode/out',
    '<rootDir>/vendor/vscode/build',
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
