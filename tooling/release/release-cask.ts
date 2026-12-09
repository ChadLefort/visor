// Writes the Homebrew cask for a published release into a checkout of the tap repository,
// ChadLefort/homebrew-visor, so `brew install --cask chadlefort/visor/visor` installs it. Run it
// once the release is public, then commit and push the tap:
//
//   bun run release:cask [version] [tap checkout]
//
// The version defaults to apps/app/package.json's, and the tap to ../homebrew-visor beside this
// repository. The checksum comes from the release's own `.sha256` beside the DMG, through `gh`.
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import * as z from 'zod/mini';

import { ROOT } from '../repo';
import { releaseSha256, visorCask } from './homebrew-cask';

const [given, tapArg] = process.argv.slice(2);

const app = z
  .object({ version: z.string() })
  .safeParse(await Bun.file(join(ROOT, 'apps/app/package.json')).json());

if (!app.success) {
  throw new Error('apps/app/package.json has no version.');
}

const version = given ?? app.data.version;

const tap = resolve(tapArg ?? join(ROOT, '..', 'homebrew-visor'));
const cask = join(tap, 'Casks', 'visor.rb');

await mkdir(join(tap, 'Casks'), { recursive: true });
await Bun.write(cask, visorCask({ version, sha256: releaseSha256(version) }));

console.log(`Wrote ${cask} for v${version}. Commit and push the tap to publish it.`);
