import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { desktopPlatform } from '@visor/shared/build/desktop-runtime';

import {
  assertNativeAppBundle,
  extractBackendPayload,
  installBackendPayload,
} from './backend-payload';
import { stageDesktop } from './build-artifact';

const USAGE =
  'Usage: bun run mac:payload /absolute/path/to/VisorMac.app [--from /absolute/payload/directory]';

const parseArguments = (args: readonly string[]) => {
  const [app, flag, from, extra] = args;

  if (!app || app.startsWith('-') || extra !== undefined) throw new Error(USAGE);

  if (flag === undefined) return { app };

  if (flag !== '--from' || !from || from.startsWith('-')) throw new Error(USAGE);

  return { app, from };
};

const { app, from } = parseArguments(process.argv.slice(2));

if (desktopPlatform() !== 'macos-arm64') throw new Error('The backend payload is for macOS.');

await assertNativeAppBundle(app);

if (from) {
  await installBackendPayload(from, app);
} else {
  const payload = await realpath(await mkdtemp(`${tmpdir()}/visor-native-payload-`));
  const staged = await stageDesktop();

  try {
    await extractBackendPayload(staged.app, payload);
    await installBackendPayload(payload, app);
  } finally {
    await rm(staged.artifact, { recursive: true, force: true });
    await rm(payload, { recursive: true, force: true });
  }
}

console.log(app);
