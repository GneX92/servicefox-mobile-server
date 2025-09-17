// @ts-check

import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // Replace .eslintignore
  { ignores: ['dist/**', 'node_modules/**', '.eslintrc.cjs'] },
  // Base recommended rules
  eslint.configs.recommended,
  // TypeScript recommended config
  tseslint.configs.recommended,
  // Project-specific overrides
  {
    files: ['tests/**/*.{ts,tsx,js,jsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      // Allow ts-nocheck in test files; tests may intentionally bypass TS
      '@typescript-eslint/ban-ts-comment': 'off',
      // Ignore unused vars in tests entirely
      '@typescript-eslint/no-unused-vars': 'off',
      'no-unused-vars': 'off',
    },
  },
);
