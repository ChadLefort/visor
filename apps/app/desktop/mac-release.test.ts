import { expect, test } from 'bun:test';

import { notarizeAndStaple, verifyMacRelease } from './mac-release';

test('notarizeAndStaple zips an app bundle before submitting and staples the app', async () => {
  const commands: string[][] = [];

  await notarizeAndStaple('/tmp/Visor.app', {
    profile: 'visor-profile',
    run: async (command) => {
      commands.push(command);
    },
  });

  expect(commands).toHaveLength(3);
  expect(commands[0]?.slice(0, 5)).toEqual([
    '/usr/bin/ditto',
    '-c',
    '-k',
    '--keepParent',
    '/tmp/Visor.app',
  ]);

  const zipPath = commands[0]?.[5] ?? '';

  expect(zipPath.endsWith('/Visor.zip')).toBe(true);
  expect(commands[1]).toEqual([
    '/usr/bin/xcrun',
    'notarytool',
    'submit',
    zipPath,
    '--keychain-profile',
    'visor-profile',
    '--wait',
  ]);
  expect(commands[2]).toEqual(['/usr/bin/xcrun', 'stapler', 'staple', '/tmp/Visor.app']);
});

test('notarizeAndStaple submits and staples a DMG directly', async () => {
  const commands: string[][] = [];

  await notarizeAndStaple('/tmp/Visor-0.1.0.dmg', {
    profile: 'visor-profile',
    run: async (command) => {
      commands.push(command);
    },
  });

  expect(commands).toEqual([
    [
      '/usr/bin/xcrun',
      'notarytool',
      'submit',
      '/tmp/Visor-0.1.0.dmg',
      '--keychain-profile',
      'visor-profile',
      '--wait',
    ],
    ['/usr/bin/xcrun', 'stapler', 'staple', '/tmp/Visor-0.1.0.dmg'],
  ]);
});

test('notarizeAndStaple asks Apple again after a dropped connection, and gives up after the third', async () => {
  const commands: string[] = [];

  const notarize = (step: string, failures: number) => {
    let left = failures;

    commands.length = 0;

    return notarizeAndStaple('/tmp/Visor-0.1.0.dmg', {
      profile: 'visor-profile',
      retryMs: 0,
      run: async (command) => {
        commands.push(command[2] ?? '');

        if (command[2] === step && left > 0) {
          left -= 1;
          throw new Error('/usr/bin/xcrun failed.');
        }
      },
    });
  };

  await notarize('submit', 2);
  expect(commands).toEqual(['submit', 'submit', 'submit', 'staple']);

  await notarize('staple', 1);
  expect(commands).toEqual(['submit', 'staple', 'staple']);

  await expect(notarize('submit', 3)).rejects.toThrow('/usr/bin/xcrun failed.');
  expect(commands).toEqual(['submit', 'submit', 'submit']);
});

test('verifyMacRelease requires stapler and spctl acceptance only when notarized', async () => {
  const commands: string[][] = [];

  const dryRun = await verifyMacRelease(
    { app: '/tmp/Visor.app', dmg: '/tmp/Visor-0.1.0.dmg' },
    {
      signed: true,
      notarized: false,
      run: async (command) => {
        commands.push(command);
      },
      assess: async () => ({ accepted: false, output: 'rejected (Unnotarized Developer ID)' }),
    },
  );

  expect(dryRun.app.accepted).toBe(false);
  expect(dryRun.dmg?.accepted).toBe(false);
  expect(commands).toEqual([
    ['/usr/bin/codesign', '--verify', '--deep', '--strict', '--verbose=2', '/tmp/Visor.app'],
    ['/usr/bin/codesign', '--verify', '--strict', '--verbose=2', '/tmp/Visor-0.1.0.dmg'],
  ]);

  await expect(
    verifyMacRelease(
      { app: '/tmp/Visor.app' },
      {
        signed: true,
        notarized: true,
        run: async () => {},
        assess: async () => ({ accepted: false, output: 'rejected' }),
      },
    ),
  ).rejects.toThrow('spctl rejected');
});
