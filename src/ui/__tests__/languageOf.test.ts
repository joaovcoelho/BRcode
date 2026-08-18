import {languageLabel, languageOf} from '../languageOf';

test('maps common extensions and falls back to plaintext', () => {
  expect(languageOf('app.py')).toBe('python');
  expect(languageOf('index.html')).toBe('html');
  expect(languageOf('main.js')).toBe('javascript');
  expect(languageOf('noext')).toBe('plaintext');
  expect(languageLabel('python')).toBe('Python');
  expect(languageLabel('plaintext')).toBe('Plain Text');
});
