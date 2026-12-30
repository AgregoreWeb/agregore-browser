import { fileURLToPath } from 'node:url'
import { FlatCompat } from '@eslint/eslintrc'
import tseslint from 'typescript-eslint'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

// Bridge the eslintrc-era `standard` config into flat config so we keep
// standard's exact style (contributor continuity) while layering TS rules on top.
const compat = new FlatCompat({ baseDirectory: __dirname })

export default tseslint.config(
  // Carry over the old `standard.ignore` block from package.json, plus build output.
  {
    ignores: [
      '**/bundle.js',
      '**/bundle-markdown.js',
      '**/bundle-json.js',
      '**/bundle-gemini.js',
      '**/extension-agregore-*/**',
      '**/version.js',
      'dist/**',
      'build/**',
      'release/**',
      'node_modules/**'
    ]
  },

  // `standard` base rules (eslintrc -> flat via FlatCompat).
  ...compat.extends('standard'),

  // Turn off base ESLint rules that conflict with the TS parser, but retarget
  // them from *.ts to our *.js files (eslintRecommended only ships for .ts).
  {
    ...tseslint.configs.eslintRecommended,
    files: ['**/*.{js,mjs,cjs}']
  },

  {
    files: ['**/*.{js,mjs,cjs}'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module'
      }
    },
    rules: {
      // TS-aware replacement for standard's no-unused-vars.
      // Options mirror eslint-config-standard exactly (args: "none") so we
      // preserve standard's behavior — no new unused-arg errors for contributors.
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          args: 'none',
          caughtErrors: 'none',
          ignoreRestSiblings: true,
          vars: 'all'
        }
      ],

      // Flag explicit `any` — tsc catches implicit any, this catches deliberate ones.
      // warn for now so the existing 6 usages don't block; ratchet to error once cleaned.
      '@typescript-eslint/no-explicit-any': 'warn',

      // Allow empty constructors/methods (common for stub/DI patterns).
      '@typescript-eslint/no-empty-function': 'off'
    }
  },

  // CommonJS entry points need sourceType: commonjs.
  {
    files: ['**/*.cjs'],
    languageOptions: {
      parserOptions: {
        sourceType: 'commonjs'
      }
    }
  }
)
