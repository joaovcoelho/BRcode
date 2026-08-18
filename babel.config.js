module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // vendor InstantiationService uses TS `declare` fields; RN's Flow strip runs first
  plugins: [
    ['@babel/plugin-transform-flow-strip-types', {allowDeclareFields: true}],
  ],
};
