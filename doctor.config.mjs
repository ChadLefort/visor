export default {
  // Fallow owns whole-project reachability, including native entry points and test fixtures.
  deadCode: false,
  blocking: 'error',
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
