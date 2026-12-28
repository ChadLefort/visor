import { expect } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';
import { eventually } from '@visor/testing/eventually.fixture';

import { autoLaunchColors } from '~/desktop/launch-colors-schema';

import { savedChoice } from '../window/saved';
import type { Wsl, WslCall, WslResult } from '../wsl/command';
import type { Distro } from '../wsl/distros';
import { buildFolder } from '../wsl/linux-build';
import type { SetupAction } from './actions';
import { runSetup } from './flow';
import type { SetupEntry, SetupOptions, SetupWindow } from './flow';
import { offeredActions, setupScreen } from './screens';
import type { SetupView } from './screens';

const PACKAGE = 'a build';

const build = {
  version: '0.2.0',
  sha256: {
    x64: new Bun.CryptoHasher('sha256').update(PACKAGE).digest('hex'),
    arm64: 'f'.repeat(64),
  },
};

const OWN_BUILD = buildFolder(build, 'x64');

const answer = (stdout = '', exitCode = 0): WslResult => ({ exitCode, stdout, stderr: '' });

type PretendDistro = Pick<Distro, 'wsl'> & {
  user?: string;
  builds?: string[];
  broken?: string;
  avahi?: boolean;
};

export const pretendPc = async (distros?: Record<string, PretendDistro>) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-setup-'));
  const downloads = join(root, 'downloads');

  const server = Bun.serve({
    port: 0,
    fetch: ({ url }) =>
      new URL(url).pathname === AUTH_ENDPOINTS.authMethods
        ? Response.json({ password: true, passkey: false, oidc: null })
        : new Response('', { status: 404 }),
  });

  await mkdir(downloads);
  await Bun.write(join(downloads, terminalPackageName(build.version, 'linux-x64')), PACKAGE);

  const pc = {
    root,
    origin: server.url.origin,
    did: [] as string[],
    looks: 0,
    distros,
    needsRestart: false,
    installing: Promise.resolve(),
    version: '2.5.1.0',
    updates: true,
    allows: true,
    online: true,
    canMirror: true,
    asksToMirror: false,
    mirrors: true,
    mirrored: false,
    freed: Promise.resolve(),
    keepsRunOnce: true,
    restarts: true,
    bootedAt: 0,
    launches: (): WslResult | Promise<WslResult> =>
      answer(
        JSON.stringify({ origin: server.url.origin, claim: 'once', expiresAt: 1, started: false }),
      ),
    saved: savedChoice(root),
    startAgain: () => {
      pc.bootedAt = Date.now() + 1;
      pc.needsRestart = false;
    },
    remove: async () => {
      await server.stop(true);
      await rm(root, { recursive: true, force: true });
    },
  };

  const look = ({ user, builds = [OWN_BUILD], broken, avahi }: PretendDistro) =>
    broken === undefined
      ? answer(
          [
            `uid=${user ? 1000 : 0}`,
            `user=${user ?? 'root'}`,
            `home=/home/${user ?? 'root'}`,
            'machine=x86_64',
            'libc=glibc 2.39',
            `network=${pc.mirrored ? 'mirrored' : 'nat'}`,
            `avahi=${avahi ? '/usr/bin/avahi-publish' : ''}`,
            ...builds.map((folder) => `build=${folder}`),
          ].join('\n'),
        )
      : answer(broken, -1);

  const installUbuntu = async () => {
    pc.did.push('install Ubuntu');
    await pc.installing;

    if (!pc.needsRestart) pc.distros = { ...pc.distros, Ubuntu: { wsl: 2, builds: [] } };

    return answer();
  };

  const inside = (name: string, { input }: WslCall) => {
    const distro = pc.distros?.[name];
    const script = typeof input === 'string' ? input : '';

    if (!distro) return answer('', -1);

    if (script.includes('uname')) {
      pc.looks += 1;

      return look(distro);
    }

    if (script.includes('durable launch')) {
      pc.did.push(`launch ${name}`);

      return pc.launches();
    }

    if (script.includes('durable stop')) pc.did.push(`stop ${name}`);

    if (script.includes('avahi-utils')) {
      pc.did.push(`install Avahi in ${name}`);
      distro.avahi = pc.online;

      return answer('', pc.online ? 0 : 1);
    }

    if (script.includes('useradd')) {
      pc.did.push('make a user');
      distro.user = 'sam';
    }

    return answer();
  };

  const wsl: Wsl = {
    run: async (call) => {
      const { args, signal } = call;
      const [command, second = '', third = ''] = args;

      const work = async () => {
        switch (command) {
          case '--list':
            return pc.distros && Object.keys(pc.distros).length
              ? answer(
                  Object.entries(pc.distros)
                    .map(([name, distro], at) => `${at ? ' ' : '*'} ${name} Stopped ${distro.wsl}`)
                    .join('\n'),
                )
              : answer('', -1);
          case '--version':
            return pc.distros ? answer(`WSL version: ${pc.version}`) : answer('', -1);
          case '--update':
            pc.did.push('update WSL');

            if (pc.updates) pc.version = '2.5.1.0';

            return answer();
          case '--shutdown':
            pc.did.push('shut down WSL');
            pc.mirrored = pc.asksToMirror && pc.mirrors;

            return answer();
          case '--install':
            return installUbuntu();
          case '--set-version':
            pc.distros = { ...pc.distros, [second]: { ...pc.distros?.[second], wsl: 2 } };

            return answer(third);
          default:
            return inside(second, call);
        }
      };

      const result = await work();

      signal?.throwIfAborted();

      return result;
    },
    hold: () => ({ ended: new Promise(() => {}), tell: () => {}, release: () => {} }),
  };

  const options: SetupOptions = {
    wsl,
    build,
    downloads,
    launcher: 'launcher.exe',
    saved: pc.saved,
    openExternal: (url) => pc.did.push(`open ${url}`),
    system: {
      installWsl: async () => {
        if (!pc.allows) return false;

        pc.distros = {};
        pc.needsRestart = true;

        return true;
      },
      canMirrorNetwork: () => pc.canMirror,
      openPorts: async () => {
        if (pc.allows) pc.did.push('open the ports');

        return pc.allows;
      },
      mirrorNetwork: async () => {
        pc.did.push('mirror the network');
        pc.asksToMirror = true;
      },
      visorPortsFreed: () => pc.freed,
      openAfterRestart: async () => {
        if (!pc.keepsRunOnce) throw new Error('refused');
      },
      restart: async () => {
        if (!pc.restarts) throw new Error('refused');

        pc.did.push('restart');
      },
      bootedAt: () => pc.bootedAt,
      userName: () => 'Sam',
    },
  };

  return Object.assign(pc, { open: (entry?: SetupEntry) => openSetup(options, entry) });
};

export type PretendPc = Awaited<ReturnType<typeof pretendPc>>;

const openSetup = (options: SetupOptions, entry: SetupEntry = { kind: 'start' }) => {
  const closed = new AbortController();
  const listeners = new Set<(action: SetupAction) => void>();
  const shown: SetupView[] = [];
  const colors = autoLaunchColors('dark');
  let pressedAt = 0;

  const window: SetupWindow = {
    show: (view) => shown.push(view),
    onAction: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    closed: closed.signal,
  };

  const latest = () => shown.at(-1) ?? { kind: 'opening' as const };

  return {
    shown,
    result: runSetup(entry, window, options),
    close: () => closed.abort(),
    sees: (expected: Record<string, unknown>) =>
      eventually(() => shown.length > pressedAt && Bun.deepMatch(expected, latest()), {
        timeout: 4000,
        message: `Expected ${JSON.stringify(expected)}.`,
      }).catch((error: unknown) => {
        expect(latest()).toMatchObject(expected);

        throw error;
      }),
    press: (action: SetupAction) => {
      const offered = offeredActions(setupScreen(latest(), colors).html);

      if (!offered.has(action.action)) throw new Error(`${action.action} isn't on the screen.`);

      pressedAt = shown.length;

      for (const listener of listeners) listener(action);
    },
  };
};
