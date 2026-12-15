// @ts-check

import eslint from '@eslint/js'
import ts_eslint from 'typescript-eslint'
import { defineConfig, includeIgnoreFile } from 'eslint/config'
import eslintConfigPrettier from 'eslint-config-prettier/flat'
import { fileURLToPath } from 'node:url'

/** @type {string} */
// ESLint seems to be unable to determine the type of this Node.js function
// eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment
const gitignorePath = fileURLToPath(new URL('.gitignore', import.meta.url))

export default defineConfig([
  includeIgnoreFile(gitignorePath, { gitignoreResolution: true }),
  {
    // Only cover extension TypeScript source; integration-tests have dedicated ESLint config
    files: ['eslint.config.mjs', 'typescript-src/**/*.ts'],
    extends: [
      eslint.configs.recommended,
      ts_eslint.configs.recommendedTypeChecked,
      {
        languageOptions: {
          parserOptions: {
            // Enable linting with type information
            projectService: {
              allowDefaultProject: [
                'eslint.config.mjs',
                // Handle common-src specially because it has no enclosing project but is just included by the others
                // Otherwise typescript-eslint reports "common.ts was not found by the project service"
                'typescript-src/common-src/common.ts',
              ],
            },
          },
        },
        linterOptions: {
          reportUnusedDisableDirectives: 'error',
          reportUnusedInlineConfigs: 'error',
        },
        rules: {
          // Disallow direct usage of `console`; instead use `safeConsole` from `/common-src/common.ts`
          'no-console': 'error',
        },
      },
      // Disable rules which conflict with Prettier
      eslintConfigPrettier,
    ],
  },
])
