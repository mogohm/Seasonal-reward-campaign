import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['.next/**', '.next-demo/**', '.data/**', 'node_modules/**', 'next-env.d.ts', 'prototype/**', 'playwright-report/**', 'test-results/**']),
  {
    rules: {
      // Screens load their data on mount through the gateway (no data library); the loading setState inside
      // those effects is intentional.
      'react-hooks/set-state-in-effect': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // The production target must never import the internal demo (forced outcome) code.
      'no-restricted-imports': ['error', { patterns: [{ group: ['@/demo/*', '**/demo/*'], message: 'Demo code is isolated: only *.demo.ts(x) routes and src/demo may import it.' }] }],
    },
  },
  { files: ['src/demo/**', 'src/app/**/*.demo.ts', 'src/app/**/*.demo.tsx', 'tests/**'], rules: { 'no-restricted-imports': 'off' } },
  // The demo must never reach the database or server services.
  { files: ['src/demo/**', 'src/app/**/*.demo.ts', 'src/app/**/*.demo.tsx'], rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['@/server/*', '@/server/**', 'pg'], message: 'The isolated demo must not import server/database code.' }] }] } },
]);
