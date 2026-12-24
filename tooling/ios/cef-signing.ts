import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { CEF_FRAMEWORK } from '@visor/app/desktop/framework-signing';

const APP_ENTITLEMENTS = resolve(
  import.meta.dir,
  '../../apps/macos/VisorMac/VisorMac.entitlements',
);

const HELPER_ENTITLEMENTS = join(import.meta.dir, 'cef/helper.entitlements');

type ChromiumSigning = {
  identity: string;
  // oxlint-disable-next-line visor/comments -- signMacRelease signs the rest again and keeps the entitlements it finds
  /** Without it only the helpers are signed, ad hoc, for a release that signs the whole app itself. */
  everything: boolean;
  // oxlint-disable-next-line visor/comments -- macOS refuses code under the hardened runtime a device it has no entitlement for, without asking
  /** Without it macOS refuses the app the microphone and camera and never asks, as a test needs. */
  devices: boolean;
  run: (command: string[]) => Promise<unknown>;
};

export const signChromium = async (
  app: string,
  helperApps: string[],
  { identity, everything, devices, run }: ChromiumSigning,
) => {
  const sign = async (target: string, signer: string, entitlements?: string) => {
    const args = ['codesign', '--force', '--sign', signer, '--options', 'runtime'];

    // oxlint-disable-next-line visor/comments -- Apple's notary service and codesign set this
    // Notarization rejects code without a secure timestamp; ad hoc signatures can't carry one.
    if (signer !== '-') args.push('--timestamp');

    if (entitlements) args.push('--entitlements', entitlements);

    await run([...args, target]);
  };

  if (!everything) {
    for (const helperApp of helperApps) await sign(helperApp, '-', HELPER_ENTITLEMENTS);

    return;
  }

  const frameworks = join(app, 'Contents/Frameworks');
  const framework = join(frameworks, CEF_FRAMEWORK);
  const libraries = join(framework, 'Libraries');

  for (const file of await readdir(libraries)) {
    if (file.endsWith('.dylib')) await sign(join(libraries, file), identity);
  }

  await sign(framework, identity);
  await sign(join(frameworks, 'libVisorCEF.dylib'), identity);

  for (const helperApp of helperApps) await sign(helperApp, identity, HELPER_ENTITLEMENTS);

  await sign(app, identity, devices ? APP_ENTITLEMENTS : HELPER_ENTITLEMENTS);
  await run(['codesign', '--verify', '--deep', '--strict', app]);
};
