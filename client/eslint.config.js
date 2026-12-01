import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // Solo src/api/ habla con Supabase (AGENTS.md).
      'no-restricted-imports': ['error', {
        paths: [{ name: '@supabase/supabase-js', message: 'Solo client/src/api/*.ts llama a Supabase.' }],
        patterns: [{ group: ['**/api/supabase'], message: 'Usa las funciones de src/api/, no el cliente de Supabase directo.' }],
      }],
    },
  },
  {
    files: ['src/api/**/*.ts', 'src/pruebas/supabase.test.ts', 'src/pruebas/api-*.test.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
