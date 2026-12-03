export default {
  // Fallow owns whole-project reachability, including native entry points and test fixtures.
  deadCode: false,
  blocking: 'error',
  rules: {
    // The React Compiler keeps a value built in render the same until its inputs change, so the
    // rule turns itself off where it finds the compiler, as lint's pass does (tooling/lint/doctor-rules.ts).
    // React Doctor 0.8.3 doesn't find it in @vitejs/plugin-react's `compiler` option.
    'react-doctor/no-effect-with-fresh-deps': 'off',
  },
  ignore: {
    // Security scans can read ignored files before filtering results. Audit only an allowlisted copy.
    files: [
      '.env',
      '.env.*',
      '**/.env',
      '**/.env.*',
      '.research/**',
      '.data/**',
      '.tools/**',
      '.tanstack/**',
      '**/dist/**',
      '.output/**',
      'apps/app/src/routeTree.gen.ts',
    ],
  },
};
