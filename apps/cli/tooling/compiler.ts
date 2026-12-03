import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '../../..');

// oxlint-disable-next-line visor/comments
/**
 * Native Bun compilation silently skips recoverable diagnostics. Its compiler lint rules expose them.
 * `cwd` is the directory whose lint config applies, so a visor outside this repository lints its own.
 */
export const checkCompiler = async (
  directories = ['packages/cli-shared/src', 'apps/cli/src'],
  cwd = root,
) => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      '--no-script',
      'lint',
      '--max-warnings',
      '0',
      ...directories,
    ],
    {
      cwd,
      env: { ...process.env, npm_lifecycle_event: 'lint' },
      stdout: 'inherit',
      stderr: 'inherit',
    },
  );

  if ((await child.exited) !== 0) throw new Error('React Compiler preflight failed.');
};

if (import.meta.main) await checkCompiler();
