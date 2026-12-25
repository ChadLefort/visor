// oxlint-disable-next-line visor/comments -- how to run it on release day
// Writes the Homebrew casks for a published release, visor and visor-cli, into a checkout of the tap
// repository, ChadLefort/homebrew-visor, so `brew install --cask chadlefort/visor/visor` installs the
// app. Run it once the release is public, then commit and push the tap:
//
//   bun run release:cask [version] [tap checkout]
//
// The version defaults to apps/app/package.json's, and the tap to ../homebrew-visor beside this
// repository. The checksums come from the release's own `.sha256` files, through `gh`.
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { macDmgName } from '@visor/shared/build/desktop-runtime';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';
import type { TerminalPlatform } from '@visor/shared/build/terminal-package.node';
import * as z from 'zod/mini';

import { ROOT } from '../repo';
import { releaseSha256, visorCask, visorCliCask } from './homebrew-cask';

const [given, tapArg] = process.argv.slice(2);

const app = z
  .object({ version: z.string() })
  .safeParse(await Bun.file(join(ROOT, 'apps/app/package.json')).json());

if (!app.success) {
  throw new Error('apps/app/package.json has no version.');
}

const version = given ?? app.data.version;

const tap = resolve(tapArg ?? join(ROOT, '..', 'homebrew-visor'));
const casks = join(tap, 'Casks');

const terminalSha256 = (platform: TerminalPlatform) =>
  releaseSha256(version, terminalPackageName(version, platform));

const visor = visorCask({ version, sha256: releaseSha256(version, macDmgName(version)) });

const visorCli = visorCliCask({
  version,
  sha256: {
    'macos-arm64': terminalSha256('macos-arm64'),
    'linux-arm64': terminalSha256('linux-arm64'),
    'linux-x64': terminalSha256('linux-x64'),
  },
});

await mkdir(casks, { recursive: true });
await Bun.write(join(casks, 'visor.rb'), visor);
await Bun.write(join(casks, 'visor-cli.rb'), visorCli);

console.log(`Wrote visor and visor-cli in ${casks} for v${version}. Commit and push the tap.`);
