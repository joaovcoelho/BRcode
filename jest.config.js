module.exports = {
  preset: '@react-native/jest-preset',
  testPathIgnorePatterns: ['/node_modules/', '/vendor/', '/android/', '/ios/'],
  modulePathIgnorePatterns: ['<rootDir>/vendor/'],
  haste: {
    throwOnModuleCollision: false,
  },
};
