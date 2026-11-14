import { isAbsolute, join } from 'node:path';

import { bundleLayout, DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

import { type CodesignRun, signCode, type SigningIdentity, verifySignature } from './codesign';
import { CEF_FRAMEWORK } from './framework-signing';
import { MAC_HELPER_BUNDLES } from './helper-bundles';
import { LOCAL_SIGNING_FIX, LOCAL_SIGNING_NAME } from './local-signing';

// How the checkout install hands its identity to the stage, which runs in a process of its own.
const IDENTITY_VARIABLE = 'VISOR_LOCAL_SIGNING_IDENTITY';
const KEYCHAIN_VARIABLE = 'VISOR_LOCAL_SIGNING_KEYCHAIN';

export const signingEnvironment = (identity?: SigningIdentity) =>
  identity ? { [IDENTITY_VARIABLE]: identity.hash, [KEYCHAIN_VARIABLE]: identity.keychain } : {};

export const signingFromEnvironment = (
  env: Record<string, string | undefined>,
): SigningIdentity | undefined => {
  const hash = env[IDENTITY_VARIABLE];
  const keychain = env[KEYCHAIN_VARIABLE];

  if (hash === undefined && keychain === undefined) return undefined;

  if (!hash || !/^[0-9A-F]{40}$/.test(hash) || !keychain || !isAbsolute(keychain))
    throw new Error(
      `${IDENTITY_VARIABLE} and ${KEYCHAIN_VARIABLE} must name an identity together.`,
    );

  return { hash, keychain };
};

// Each keeps the identifier, entitlements and flags the build gave it when it was signed ad hoc.
const PRESERVED = '--preserve-metadata=identifier,entitlements,flags,runtime';

// The code the build signed ad hoc or the linker signed, inside out. Bun keeps its own signature:
// the app records its exact bytes, and they only change with Bun itself.
const nestedCode = (app: string) => {
  const frameworks = join(app, 'Contents/Frameworks');
  const binaries = join(app, bundleLayout('macos-arm64').binaries);

  return [
    { path: join(frameworks, CEF_FRAMEWORK), what: 'the Chromium framework', deep: true },
    ...MAC_HELPER_BUNDLES.map((name) => ({
      path: join(frameworks, name),
      what: 'the helper bundle',
      deep: false,
    })),
    { path: join(binaries, DESKTOP_RUNTIME.helpers.notifier), what: 'the notifier', deep: false },
    {
      path: join(binaries, DESKTOP_RUNTIME.helpers.background),
      what: "the login item's program",
      deep: false,
    },
  ];
};

const CAUSES: [RegExp, string][] = [
  [/errSecInternalComponent|User interaction is not allowed/, 'its keychain is locked'],
  [/no identity found/, 'its keychain or certificate is missing'],
  [/expired/i, 'its certificate has expired'],
];

const signingFailure = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const cause = CAUSES.find(([pattern]) => pattern.test(message))?.[1];

  return new Error(
    `Signing with ${LOCAL_SIGNING_NAME} failed${cause ? ` because ${cause}` : ''}. ${message} ${LOCAL_SIGNING_FIX}`,
    { cause: error },
  );
};

/**
 * Seals the built app: with `identity`, everything the build signed ad hoc is signed again with it
 * first, so macOS sees the same app after every build. Without one, the outer bundle is signed ad
 * hoc as before. macOS grants notifications only to a signature that names the bundle and binds
 * its Info.plist, which signing the outer bundle does.
 */
export const signMacApp = async (
  app: string,
  { identity, run }: { identity?: SigningIdentity; run?: CodesignRun } = {},
) => {
  try {
    if (identity) {
      for (const { path, what, deep } of nestedCode(app)) {
        await signCode(path, what, { identity, flags: [PRESERVED], run });
        await verifySignature(path, what, { deep, run });
      }
    }

    await signCode(app, 'the application bundle', { identity, run });
    await verifySignature(app, 'the application bundle', { deep: true, run });
  } catch (error) {
    throw identity ? signingFailure(error) : error;
  }
};
