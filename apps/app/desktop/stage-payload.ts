import { rm } from 'node:fs/promises';

import { desktopPlatform } from '@visor/shared/build/desktop-runtime';

import { assertEmptyDirectory, extractBackendPayload } from './backend-payload';
import { stageDesktop } from './build-artifact';

const [into] = process.argv.slice(2);

if (!into) throw new Error('Usage: bun run desktop:payload /absolute/empty/directory');

if (desktopPlatform() !== 'macos-arm64') throw new Error('The backend payload is for macOS.');

await assertEmptyDirectory(into);

const staged = await stageDesktop();

try {
  await extractBackendPayload(staged.app, into);
} finally {
  await rm(staged.artifact, { recursive: true, force: true });
}

console.log(into);
