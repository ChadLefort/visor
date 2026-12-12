import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { signingEnvironment, signingFromEnvironment, signMacApp } from './app-signing';
import type { CodesignRun } from './codesign';

const app = '/fixture/Visor.app';

const identity = {
  hash: 'F7758154FA66B9D6161CF4E5BA40D7D4EFEB32C2',
  keychain: '/fixture/signing.keychain-db',
};

const preserved = '--preserve-metadata=identifier,entitlements,flags,runtime';
const frameworks = join(app, 'Contents/Frameworks');
const binaries = join(app, 'Contents/MacOS');

const recorder = (failure?: string) => {
  const calls: string[][] = [];

  const run: CodesignRun = async (args) => {
    calls.push(args);

    return failure && !args.includes('--verify')
      ? { code: 1, stderr: failure }
      : { code: 0, stderr: '' };
  };

  return { run, calls };
};

test('without an identity only the outer bundle is signed, ad hoc, as before', async () => {
  const { run, calls } = recorder();

  await signMacApp(app, { run });

  expect(calls).toEqual([
    ['--force', '--sign', '-', app],
    ['--verify', '--deep', '--strict', app],
  ]);
});

test('with an identity every part the build signed is signed with it, inside out', async () => {
  const { run, calls } = recorder();

  const signed = (path: string) => [
    '--force',
    '--sign',
    identity.hash,
    '--keychain',
    identity.keychain,
    preserved,
    path,
  ];

  const verified = (path: string, deep = false) => [
    '--verify',
    ...(deep ? ['--deep'] : []),
    '--strict',
    path,
  ];

  const helpers = ['', ' (Alerts)', ' (GPU)', ' (Plugin)', ' (Renderer)'].map((variant) =>
    join(frameworks, `bun Helper${variant}.app`),
  );

  const framework = join(frameworks, 'Chromium Embedded Framework.framework');

  await signMacApp(app, { identity, run });

  expect(calls).toEqual([
    signed(framework),
    verified(framework, true),
    ...helpers.flatMap((helper) => [signed(helper), verified(helper)]),
    signed(join(binaries, 'notifier')),
    verified(join(binaries, 'notifier')),
    signed(join(binaries, 'Visor')),
    verified(join(binaries, 'Visor')),
    signed(join(binaries, 'visor-backend')),
    verified(join(binaries, 'visor-backend')),
    // The outer bundle takes its identifier from its Info.plist, as it does ad hoc.
    ['--force', '--sign', identity.hash, '--keychain', identity.keychain, app],
    verified(app, true),
  ]);
  expect(calls.flat()).not.toContain(join(binaries, 'bun'));
});

test.each([
  ['errSecInternalComponent', 'its keychain is locked'],
  ['F775...: no identity found', 'its keychain or certificate is missing'],
  ['CSSMERR_TP_CERT_EXPIRED: certificate has expired', 'its certificate has expired'],
])('a failure signing with the identity stops with its cause (%s)', async (stderr, cause) => {
  const { run, calls } = recorder(stderr);
  const signing = signMacApp(app, { identity, run });

  await expect(signing).rejects.toThrow(`Signing with Visor Local Signing failed because ${cause}`);
  await expect(signing).rejects.toThrow('bun run desktop:signing remove');
  // Nothing falls back to ad hoc.
  expect(calls.flat()).not.toContain('-');
});

test('the identity reaches the stage through its environment', () => {
  expect(signingFromEnvironment(signingEnvironment(identity))).toEqual(identity);
  expect(signingFromEnvironment(signingEnvironment())).toBeUndefined();
  expect(() => signingFromEnvironment({ VISOR_LOCAL_SIGNING_IDENTITY: identity.hash })).toThrow(
    'together',
  );
  expect(() =>
    signingFromEnvironment({
      ...signingEnvironment(identity),
      VISOR_LOCAL_SIGNING_KEYCHAIN: 'relative',
    }),
  ).toThrow('together');
});
