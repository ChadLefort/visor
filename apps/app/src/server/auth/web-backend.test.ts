import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';

import * as profilePaths from '~/server/database/profile-paths';
import * as control from '~/server/local-backend/control';

import { reuseWebBackend } from './web-backend';

afterEach(() => mock.restore());

it('reuses only a verified owner, without opening a browser or claiming a session by default', async () => {
  const messages: string[] = [];
  let claims = 0;

  const connect = async () => ({
    origin: 'http://127.0.0.1:3141',
    instanceId: 'fixture',
    pid: process.pid,
    claimSession: async () => {
      claims++;

      return { claim: 'fixture-private-claim', expiresAt: Date.now() + 30_000 };
    },
    shutdown: async () => {},
    share: async () => ({ state: 'off' as const }),
    unshare: async () => ({ state: 'off' as const }),
    sharingStatus: async () => ({ state: 'off' as const }),
    appearance: async () => DEFAULT_APPEARANCE,
    chooseTheme: async () => DEFAULT_APPEARANCE,
    instances: async () => {
      throw new Error('No instances check here.');
    },
    instanceList: async () => {
      throw new Error('No instance list here.');
    },
    signInInstance: async () => undefined,
    usage: async () => [],
    reportLaunch: async () => {},
    paneHost: async () => undefined,
    paneSeen: async () => {},
    mcpClients: async () => [],
    createMcpClient: async () => {
      throw new Error('unused');
    },
    revokeMcpClient: async () => false,
    newRelease: async () => undefined,
  });

  expect(
    await reuseWebBackend({ open: false }, { connect, log: (message) => messages.push(message) }),
  ).toBe(true);
  expect(claims).toBe(0);
  expect(messages.join('\n')).toContain('Reusing the existing Visor backend');
  await expect(reuseWebBackend({ open: true, development: true }, { connect })).rejects.toThrow(
    'Development cannot reuse an existing backend',
  );
  expect(claims).toBe(0);
  expect(await reuseWebBackend({ open: false }, { connect: async () => undefined })).toBe(false);
  await expect(
    reuseWebBackend(
      { open: false },
      {
        connect: async () => {
          throw new Error('unsafe owner');
        },
      },
    ),
  ).rejects.toThrow('unsafe owner');
});

it('delivers a joined owner claim through the private browser file, never a URL', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-web-join-'));
  let html = '';
  const messages: string[] = [];

  try {
    expect(
      await reuseWebBackend(
        { open: true },
        {
          connect: async () => ({
            origin: 'http://127.0.0.1:3141',
            instanceId: 'fixture',
            pid: process.pid,
            claimSession: async () => ({
              claim: 'fixture-private-claim',
              expiresAt: Date.now() + 30_000,
            }),
            shutdown: async () => {},
            share: async () => ({ state: 'off' as const }),
            unshare: async () => ({ state: 'off' as const }),
            sharingStatus: async () => ({ state: 'off' as const }),
            appearance: async () => DEFAULT_APPEARANCE,
            chooseTheme: async () => DEFAULT_APPEARANCE,
            instances: async () => {
              throw new Error('No instances check here.');
            },
            instanceList: async () => {
              throw new Error('No instance list here.');
            },
            signInInstance: async () => undefined,
            usage: async () => [],
            reportLaunch: async () => {},
            paneHost: async () => undefined,
            paneSeen: async () => {},
            mcpClients: async () => [],
            createMcpClient: async () => {
              throw new Error('unused');
            },
            revokeMcpClient: async () => false,
            newRelease: async () => undefined,
          }),
          browser: {
            directory: root,
            uid: process.getuid?.() ?? 0,
            openFile: async (path) => {
              html = await readFile(path, 'utf8');
            },
          },
          log: (message) => messages.push(message),
        },
      ),
    ).toBe(true);
    expect(html).toContain('method="post" action="http://127.0.0.1:3141/api/auth/local-launch"');
    expect(html).toContain('name="claim" value="fixture-private-claim"');
    expect(messages.join('\n')).not.toContain('fixture-private-claim');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('honors an explicit database even when a backend connector is injected', async () => {
  const previous = process.env.VISOR_DATABASE;
  let connected = false;

  process.env.VISOR_DATABASE = '/fixture/explicit.sqlite';

  try {
    expect(
      await reuseWebBackend(
        { open: false },
        {
          connect: async () => {
            connected = true;

            return undefined;
          },
        },
      ),
    ).toBe(false);
    expect(connected).toBe(false);
  } finally {
    if (previous === undefined) delete process.env.VISOR_DATABASE;
    else process.env.VISOR_DATABASE = previous;
  }
});

it('finds the backend of a profile whose .config is a symlink', async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-web-home-'));
  const connect = spyOn(control, 'connectBackend').mockResolvedValue(undefined);

  spyOn(profilePaths, 'sharedProfilePaths').mockReturnValue(profilePaths.sharedProfilePaths(home));

  try {
    await mkdir(join(home, 'dotfiles/visor'), { recursive: true });
    await symlink(join(home, 'dotfiles'), join(home, '.config'));
    await reuseWebBackend({ open: false });

    expect(connect).toHaveBeenCalledWith({ root: await realpath(join(home, 'dotfiles/visor')) });

    connect.mockClear();
    await rm(join(home, '.config'));

    expect(await reuseWebBackend({ open: false })).toBe(false);
    expect(connect).not.toHaveBeenCalled();
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
