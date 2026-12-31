const reactNativeConfig = require('@react-native/eslint-config/flat');

module.exports = [
  ...reactNativeConfig,
  {
    // ponytail: eslint-plugin-ft-flow calls context.getAllComments (removed in ESLint 9) and the repo has no Flow code; drop when the plugin supports ESLint 9.
    files: ['**/*.js'],
    rules: {
      'ft-flow/define-flow-type': 'off',
      'ft-flow/use-flow-type': 'off',
    },
  },
  {
    ignores: [
      '**/vendor/',
      '**/android/',
      '**/ios/',
      '**/build/',
      '**/node_modules/',
      'site/',
      // Bundled from the vendor source.
      'src/host/generated/',
    ],
  },
];
