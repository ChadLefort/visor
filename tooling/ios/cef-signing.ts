import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export const CEF_FRAMEWORK = 'Chromium Embedded Framework.framework';

const APP_ENTITLEMENTS = resolve(
  import.meta.dir,
  '../../apps/macos/VisorMac/VisorMac.entitlements',
);

const HELPER_ENTITLEMENTS = join(import.meta.dir, 'cef/helper.entitlements');

type ChromiumSigning = {
  identity: string;
  // oxlint-disable-next-line visor/comments -- without it only the helpers are signed, ad hoc, as signMacRelease signs the whole app again and keeps the entitlements it finds
  everything: boolean;
  // oxlint-disable-next-line visor/comments -- without it macOS refuses the app the microphone and camera under the hardened runtime and never asks, as a test needs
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

    // oxlint-disable-next-line visor/comments -- notarization rejects code without a secure timestamp, and ad hoc signatures can't carry one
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
