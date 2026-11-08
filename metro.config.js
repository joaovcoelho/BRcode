const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

const projectRoot = __dirname;

/**
 * Do not pull vendor/vscode into the RN bundle, except VS Code's markdown parser (marked.js,
 * one self-contained file) which the UI renders READMEs with. Host locators live in src/core.
 */
const config = {
  resolver: {
    blockList: [
      /node_modules\/monaco-editor\/.*/,
      /vendor\/vscode\/(?!src\/vs\/base\/common\/marked\/marked\.js$).*/,
    ],
  },
};

module.exports = mergeConfig(getDefaultConfig(projectRoot), config);
