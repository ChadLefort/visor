import { cp, readdir, rm } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import { desktopPlatform } from '@visor/shared/build/desktop-runtime';

import { stagePayload } from './build-artifact';

const [into] = process.argv.slice(2);

if (!into) throw new Error('Usage: bun run desktop:payload /absolute/empty/directory');

if (desktopPlatform() !== 'macos-arm64') throw new Error('The backend payload is for macOS.');

if (!isAbsolute(into) || (await readdir(into)).length) {
  throw new Error('The backend payload goes into an empty directory, by absolute path.');
}

const { artifact, payload } = await stagePayload();

try {
  await cp(payload, into, { recursive: true, verbatimSymlinks: true });
} finally {
  await rm(artifact, { recursive: true, force: true });
}

console.log(into);
