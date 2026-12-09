export type PackageManager = 'bun' | 'npm' | 'pnpm' | 'yarn';

export const LOCKFILES: readonly { file: string; manager: PackageManager }[] = [
  { file: 'bun.lock', manager: 'bun' },
  { file: 'bun.lockb', manager: 'bun' },
  { file: 'pnpm-lock.yaml', manager: 'pnpm' },
  { file: 'yarn.lock', manager: 'yarn' },
  { file: 'package-lock.json', manager: 'npm' },
];

// oxlint-disable-next-line visor/comments -- Corepack packageManager field format
/** The manager a package.json's `packageManager` field names, as in `pnpm@9.1.0`. */
export const declaredPackageManager = (declaration: unknown): PackageManager | undefined => {
  const name = typeof declaration === 'string' ? declaration.split('@')[0] : undefined;

  return LOCKFILES.find(({ manager }) => manager === name)?.manager;
};
