import { chmod, mkdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { bundleLayout, DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import type { DesktopPlatform } from '@visor/shared/build/desktop-runtime';

// Builds straight into the app, so a release's visor never replaces the checkout's own.
const build = async (source: string, outdir: string, env: NodeJS.ProcessEnv) => {
  const child = Bun.spawn([process.execPath, 'apps/cli/tooling/build.ts', '--bundle', outdir], {
    cwd: source,
    env,
    stdout: 'inherit',
    stderr: 'inherit',
  });

  if ((await child.exited) !== 0) throw new Error('Building the visor CLI failed.');
};

// Setup links bin/visor into ~/.local/bin, so it resolves its own path; it may run with no PATH.
const visorLauncher = (platform: DesktopPlatform) => {
  const layout = bundleLayout(platform);
  const bun = relative(join(layout.app, DESKTOP_RUNTIME.tools), layout.bun);
  const realpath = platform === 'macos-arm64' ? '/bin/realpath' : '/usr/bin/realpath';

  return `#!/bin/sh
here=$(${realpath} "$0") || exit 1
here=\${here%/*}
exec "$here/${bun}" --no-install "$here/../${DESKTOP_RUNTIME.visorBundle}/visor.js" "$@"
`;
};

export const bundleManagedClis = async (
  source: string,
  output: string,
  env: NodeJS.ProcessEnv,
  platform: DesktopPlatform,
  bundle = build,
) => {
  const bin = join(output, DESKTOP_RUNTIME.tools);
  const visor = join(bin, 'visor');

  await mkdir(bin, { recursive: true });
  await bundle(source, join(output, DESKTOP_RUNTIME.visorBundle), env);
  await Bun.write(visor, visorLauncher(platform));
  await chmod(visor, 0o755);
};
