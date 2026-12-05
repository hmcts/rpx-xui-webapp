// Accessibility lint for Angular templates, run on its own with `yarn lint:templates:a11y`.
// It is not part of `yarn lint` or any pipeline stage: findings are warnings for authors and reviewers,
// so the command reports without failing. Pass `--max-warnings 0` to make a local run fail on any finding.
// Do not add `--fix`: it would edit application templates.
import angularTemplate from '@angular-eslint/eslint-plugin-template';
import angularTemplateParser from '@angular-eslint/template-parser';
import tsEslint from 'typescript-eslint';

const accessibilityRules = Object.fromEntries(
  Object.keys(angularTemplate.configs.accessibility.rules).map((rule) => [rule, 'warn'])
);

export default [
  {
    // Inline `template:` strings in components are extracted and linted as templates too.
    files: ['src/**/*.component.ts'],
    languageOptions: { parser: tsEslint.parser, parserOptions: { ecmaVersion: 2022, sourceType: 'module' } },
    // No TypeScript rules are enabled; the plugin is loaded only so disable directives in components name known rules.
    plugins: { '@angular-eslint/template': angularTemplate, '@typescript-eslint': tsEslint.plugin },
    processor: '@angular-eslint/template/extract-inline-html',
    linterOptions: { reportUnusedDisableDirectives: 'off' },
  },
  {
    files: ['src/**/*.html'],
    languageOptions: { parser: angularTemplateParser },
    plugins: { '@angular-eslint/template': angularTemplate },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: accessibilityRules,
  },
];
