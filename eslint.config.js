const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['dist/', 'android/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { 'no-control-regex': 'off' },
  },
  {
    // Os scripts da interface são carregados juntos na página e usam as funções uns dos outros.
    files: ['ui/*.js'],
    languageOptions: { sourceType: 'script', globals: globals.browser },
    rules: { 'no-undef': 'off', 'no-unused-vars': ['error', { vars: 'local', ignoreRestSiblings: true }] },
  },
];
