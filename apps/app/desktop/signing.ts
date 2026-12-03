// Sets up, shows or removes this Mac's local signing identity, which keeps macOS permissions for
// the apps `desktop:install` builds. See local-signing.ts.
//
//   bun run desktop:signing          make the identity, once
//   bun run desktop:signing show     its fingerprint, expiry and where it lives
//   bun run desktop:signing remove   delete it; later installs are signed ad hoc again
import { homedir } from 'node:os';

import { desktopPlatform } from '@visor/shared/build/desktop-runtime';

import { runLocalSigning } from './local-signing';

if (desktopPlatform() !== 'macos-arm64') throw new Error('Local signing is for macOS only.');

const home = homedir();

console.log(await runLocalSigning(process.argv.slice(2), home));
