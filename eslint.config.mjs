import tseslint from 'typescript-eslint'
export default [
  { ignores: ['**/dist/**', '**/.cloudflare/**', '.cf/**', '.local/**', 'test-results/**'] },
  ...tseslint.configs.recommended,
]
