import { desktopPlatform } from '@visor/shared/build/desktop-runtime';

import { attachBackendPayload } from './attach-payload';
import { assertNativeAppBundle } from './backend-payload';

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
await attachBackendPayload(app, from);

console.log(app);
