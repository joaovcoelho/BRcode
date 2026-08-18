const fs = require('fs');
const path = require('path');
const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

const projectRoot = __dirname;
const debuggerApiShim = path.join(
  projectRoot,
  'src/core/vscode-shims/empty.js',
);

/**
 * Allow Core to load VS Code InstantiationService + vs/base/common.
 * Keep workbench/electron/editor out of the RN bundle.
 */
const config = {
  resolver: {
    blockList: [
      /node_modules\/monaco-editor\/.*/,
      /vendor\/vscode\/extensions\/.*/,
      /vendor\/vscode\/test\/.*/,
      /vendor\/vscode\/out\/.*/,
      /vendor\/vscode\/build\/.*/,
      /vendor\/vscode\/src\/vs\/(workbench|code|server|editor|contrib)\//,
      /vendor\/vscode\/src\/vs\/platform\/(?!instantiation\/).*/,
      /vendor\/vscode\/src\/vs\/base\/node\//,
      /vendor\/vscode\/src\/vs\/base\/parts\/sandbox\//,
    ],
    resolveRequest: (context, moduleName, platform) => {
      let name = moduleName;
      const origin = context.originModulePath || '';
      if (origin.includes(`${path.sep}vendor${path.sep}vscode${path.sep}`)) {
        if (name.endsWith('debuggerApi.js') || name.endsWith('debuggerApi')) {
          return {type: 'sourceFile', filePath: debuggerApiShim};
        }
        if (name.endsWith('.js')) {
          const mapped = name.replace(/\.js$/, '');
          const fromDir = path.dirname(origin);
          const asTs = path.resolve(fromDir, mapped.endsWith('.ts') ? mapped : `${mapped}.ts`);
          if (fs.existsSync(asTs)) {
            return {type: 'sourceFile', filePath: asTs};
          }
          name = mapped;
        }
      }
      return context.resolveRequest(context, name, platform);
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(projectRoot), config);
