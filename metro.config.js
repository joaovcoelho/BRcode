const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

const projectRoot = __dirname;

/**
 * Do not pull vendor/vscode into the RN bundle. Host locators live in src/core.
 * UI must not import vs/*.
 */
const config = {
  resolver: {
    blockList: [
      /node_modules\/monaco-editor\/.*/,
      /vendor\/vscode\/.*/,
    ],
  },
};

module.exports = mergeConfig(getDefaultConfig(projectRoot), config);
