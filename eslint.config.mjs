import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    '.next/**',
    '.inspection/**',
    '.data/**',
    'src/generated/**',
    'coverage/**',
    'contracts/recognition/**',
    'next-env.d.ts',
    // Original arcade presentation; checked separately in CI.
    'public/arcade/maw/client.js',
  ]),
]);
