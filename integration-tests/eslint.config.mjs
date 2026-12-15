// @ts-check

import eslint from '@eslint/js'
import ts_eslint from 'typescript-eslint'
import { defineConfig, includeIgnoreFile } from 'eslint/config'
import wdio_eslint from 'eslint-plugin-wdio'
import eslintConfigPrettier from 'eslint-config-prettier/flat'
import { fileURLToPath } from 'node:url'

const gitignorePath = fileURLToPath(new URL('.gitignore', import.meta.url))

export default defineConfig([
  includeIgnoreFile(gitignorePath, { gitignoreResolution: true }),
  eslint.configs.recommended,
  ts_eslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        // Enable linting with type information
        projectService: {
          // Handle files not part of `tsconfig.json`
          allowDefaultProject: ['eslint.config.mjs'],
        },
      },
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
  },
  {
    rules: {
      // Allow usage of namespaces in test code
      '@typescript-eslint/no-namespace': 'off',
    },
  },
  wdio_eslint.configs['flat/recommended'],
  // Disable rules which conflict with Prettier
  eslintConfigPrettier,
])
