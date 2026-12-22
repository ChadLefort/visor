import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { BackendSignInSchema } from '@visor/shared/auth/backend-sign-in';

import * as lanAddress from '~/server/sharing/lan-address';
import { sharingTlsFiles } from '~/server/sharing/rules';
import type { SharingOptions, SharingStatus } from '~/server/sharing/sharing-schemas';

import { parseBackendArguments } from './arguments';
import { BackendCliError, runBackendCli } from './commands';
import * as control from './control';
import type { BackendClient } from './control';
import * as launch from './launch';

const roots: string[] = [];

afterEach(async () => {
  mock.restore();

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

test('CLI documents and validates its complete argument contract', () => {
  expect(parseBackendArguments(['--help'])).toEqual({ help: true });
  expect(parseBackendArguments(['share', '--help'])).toEqual({ help: true });
  expect(parseBackendArguments(['mcp', 'token', 'create', '--help'])).toEqual({ help: true });
  expect(
    parseBackendArguments([
      'start',
      '--root',
      '/private/profile',
      '--resources',
      '/Applications/Visor.app/Contents/Resources/app',
    ]),
  ).toEqual({
    help: false,
    command: 'start',
    root: '/private/profile',
    resourcesPath: '/Applications/Visor.app/Contents/Resources/app',
  });

  for (const args of [
    [],
    ['kill'],
    ['start', '--port', '3141'],
    ['start', '--root'],
    ['start', '--root', 'relative'],
    ['start', '--root', '/one', '--root', '/two'],
    ['status', '--execution-enabled', 'true'],
    ['start', '--share', '--share'],
    ['start', '--share', 'true'],
    ['start', '--address', '10.0.1.20'],
    ['status', '--share'],
    ['share', '--share'],
    ['share', '--address', '127.0.0.1'],
    ['share', '--address', '10.0.1.20', '--address', '10.0.1.21'],
    ['share', '--hostname', 'bad.example'],
    ['share', '--certificate', 'relative.pem'],
    ['share', '--key', '/key.pem\n'],
    ['share', '--key', '--certificate'],
    ['unshare', '--address', '10.0.1.20'],
    ['appearance', '--theme'],
    ['appearance', '--share'],
    ['status', '--theme', 'nord'],
  ]) {
    expect(() => parseBackendArguments(args)).toThrow();
  }
});

test('bundled CLI status works from installed paths with spaces without starting a backend', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-cli-')));

  try {
    const resources = join(root, 'Visor.app/Contents/Resources/app');
    const profile = join(root, 'private profile');

    await mkdir(join(resources, 'server'), { recursive: true });
    await mkdir(profile, { mode: 0o700 });
    await chmod(profile, 0o700);

    // As the app stages it: the daemon shares the arguments module, so it lands in a chunk.
    const build = await Bun.build({
      entrypoints: [join(import.meta.dir, 'cli.ts'), join(import.meta.dir, 'daemon.ts')],
      target: 'bun',
      outdir: join(resources, 'server'),
      splitting: true,
      naming: { entry: '[name].js', chunk: 'chunks/[name]-[hash].js' },
    });

    expect(build.success).toBe(true);
    await rename(join(resources, 'server/cli.js'), join(resources, 'server/backend-cli.js'));

    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        join(resources, 'server/backend-cli.js'),
        'status',
        '--root',
        profile,
      ],
      {
        env: { HOME: root, PATH: '/usr/bin:/bin' },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const [out, error, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code).toBe(0);
    expect(error).toBe('');
    expect(out).toContain('backend is not running');
    expect(await Bun.file(join(profile, 'state.sqlite')).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const cliFixture = async (status: SharingStatus = { state: 'off' }) => {
  const client: BackendClient = {
    origin: 'http://127.0.0.1:3141',
    instanceId: 'fixture',
    pid: process.pid,
    claimSession: mock(async () => ({ claim: 'unused', expiresAt: Date.now() + 1000 })),
    shutdown: mock(async () => {}),
    share: mock(async (_options: SharingOptions): Promise<SharingStatus> => ({
      state: 'advertising',
      url: 'https://visor.local:3141',
    })),
    unshare: mock(async (): Promise<SharingStatus> => ({ state: 'off' })),
    sharingStatus: mock(async () => status),
    appearance: mock(async () => DEFAULT_APPEARANCE),
    chooseTheme: mock(async (theme: string) => ({ ...DEFAULT_APPEARANCE, theme })),
    instances: mock(async () => ({
      self: {
        name: 'Studio',
        url: 'https://studio.home.example',
        sharing: 'advertising as visor-studio.local',
        group: 'leads the group',
      },
      members: [
        {
          name: 'Lab Mac',
          url: 'https://visor-lab.local:3141',
          roles: [],
          reachable: true,
          trust: "the group's certificate authority",
          link: 'accepted',
          build: '0.1.0 (abc123def)',
        },
      ],
      nearby: [{ name: 'Mac Mini', url: 'https://visor-mini.local:3141', linked: true }],
    })),
    usage: mock(async () => []),
    instanceList: async () => {
      throw new Error('No instance list here.');
    },
    signInInstance: async () => undefined,
    reportLaunch: async () => {},
    paneHost: async () => undefined,
    paneSeen: async () => {},
    mcpClients: async () => [],
    createMcpClient: async () => {
      throw new Error('unused');
    },
    revokeMcpClient: async () => false,
  };

  const root = await mkdtemp(join(tmpdir(), 'visor-cli-profile-'));

  roots.push(root);

  const log = mock((_message: string) => {});

  return {
    client,
    root,
    ensure: spyOn(launch, 'ensureBackend').mockImplementation(async () => client),
    connect: spyOn(control, 'connectBackend').mockImplementation(
      async (): Promise<BackendClient | undefined> => client,
    ),
    discover: spyOn(lanAddress, 'discoverLanAddress').mockImplementation(async () => '10.0.1.20'),
    log,
    dependencies: { log },
  };
};

const ownTlsFiles = async (root: string) => {
  const tls = sharingTlsFiles(root);

  await mkdir(tls.folder, { recursive: true });
  await writeFile(tls.certificate, 'certificate');
  await writeFile(tls.privateKey, 'key');

  return tls;
};

test('session prints the running backend and a one-time claim, and never starts one', async () => {
  const { root, ensure, connect, log, dependencies } = await cliFixture();

  await runBackendCli(['session', '--root', root], dependencies);

  expect(BackendSignInSchema.parse(JSON.parse(log.mock.lastCall?.[0] ?? ''))).toEqual({
    origin: 'http://127.0.0.1:3141',
    claim: 'unused',
  });

  connect.mockResolvedValue(undefined);

  await expect(runBackendCli(['session', '--root', root], dependencies)).rejects.toThrow(
    'Visor backend is not running.',
  );
  expect(ensure).not.toHaveBeenCalled();
});

test('session says why Visor would not sign this computer in', async () => {
  const { client, root, dependencies } = await cliFixture();

  client.claimSession = async () => {
    throw new Error('This device is not authorized for private owner launch.');
  };

  await expect(runBackendCli(['session', '--root', root], dependencies)).rejects.toThrow(
    BackendCliError,
  );
  await expect(runBackendCli(['session', '--root', root], dependencies)).rejects.toThrow(
    'not authorized',
  );
});

test('instances prints the check of each linked instance from the running backend', async () => {
  const { root, connect, log, dependencies } = await cliFixture();

  await runBackendCli(['instances', '--root', root], dependencies);

  const printed = String(log.mock.calls[0]?.[0]);

  expect(printed).toContain('This instance: Studio  https://studio.home.example');
  expect(printed).toContain("TLS verified by:  the group's certificate authority");
  expect(printed).toContain('signed call:      accepted');
  expect(printed).toContain('Mac Mini  https://visor-mini.local:3141  (linked)');

  connect.mockResolvedValue(undefined);

  await expect(runBackendCli(['instances', '--root', root], dependencies)).rejects.toThrow(
    'not running',
  );
});

test('plain start stays local-only and start --share uses profile defaults after starting', async () => {
  const { client, root, ensure, connect, discover, log, dependencies } = await cliFixture();
  const tls = await ownTlsFiles(root);

  expect(parseBackendArguments(['start', '--share', '--root', '/private/profile'])).toEqual({
    help: false,
    command: 'start',
    share: true,
    root: '/private/profile',
  });
  expect(parseBackendArguments(['share'])).toEqual({ help: false, command: 'share', sharing: {} });

  await runBackendCli(['start', '--root', root], dependencies);

  expect(ensure).toHaveBeenCalledTimes(1);
  expect(client.sharingStatus).not.toHaveBeenCalled();
  expect(client.share).not.toHaveBeenCalled();
  expect(discover).not.toHaveBeenCalled();

  await runBackendCli(['start', '--root', root, '--share'], dependencies);

  expect(ensure).toHaveBeenCalledTimes(2);
  expect(connect).not.toHaveBeenCalled();
  expect(client.share).toHaveBeenCalledWith(
    { address: '10.0.1.20', certificateFile: tls.certificate, privateKeyFile: tls.privateKey },
    true,
  );
  expect(log).toHaveBeenLastCalledWith(
    'Visor LAN sharing: advertising at https://visor.local:3141.',
  );
});

test('start --share keeps existing advertising without rediscovering the LAN', async () => {
  const { client, root, discover, log, dependencies } = await cliFixture({
    state: 'advertising',
    url: 'https://existing.local:3141',
  });

  await runBackendCli(['start', '--share', '--root', root], dependencies);

  expect(client.share).not.toHaveBeenCalled();
  expect(client.unshare).not.toHaveBeenCalled();
  expect(discover).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledWith(
    'Visor LAN sharing: advertising at https://existing.local:3141.',
  );
});

test('share requires a running backend and accepts overrides without discovery', async () => {
  const { client, root, ensure, connect, discover, dependencies } = await cliFixture();
  const certificate = join(root, 'cert.pem');
  const key = join(root, 'key.pem');

  await writeFile(certificate, 'certificate');
  await writeFile(key, 'key');

  await runBackendCli(
    [
      'share',
      '--root',
      root,
      '--address',
      '10.0.2.2',
      '--certificate',
      certificate,
      '--key',
      key,
      '--hostname',
      'custom.local',
    ],
    dependencies,
  );

  expect(ensure).not.toHaveBeenCalled();
  expect(discover).not.toHaveBeenCalled();
  expect(client.share).toHaveBeenCalledWith(
    {
      address: '10.0.2.2',
      hostname: 'custom.local',
      certificateFile: certificate,
      privateKeyFile: key,
    },
    false,
  );

  connect.mockResolvedValue(undefined);

  await expect(runBackendCli(['share', '--root', root], dependencies)).rejects.toThrow(
    'Start the private backend',
  );
  expect(client.share).toHaveBeenCalledTimes(1);
});

test('share uses defaults when no overrides are supplied', async () => {
  const { client, root, discover, dependencies } = await cliFixture();
  const tls = await ownTlsFiles(root);

  await runBackendCli(['share', '--root', root], dependencies);

  expect(discover).toHaveBeenCalledTimes(1);
  expect(client.share).toHaveBeenCalledWith(
    { address: '10.0.1.20', certificateFile: tls.certificate, privateKeyFile: tls.privateKey },
    false,
  );
});

test('certificate files named on the command line have to be there', async () => {
  const { client, root, dependencies } = await cliFixture();

  await expect(
    runBackendCli(
      ['share', '--root', root, '--certificate', join(root, 'c.pem'), '--key', join(root, 'k.pem')],
      dependencies,
    ),
  ).rejects.toThrow(/LAN sharing failed.*Supply readable TLS/);
  expect(client.share).not.toHaveBeenCalled();
});

test("without the owner's own files, share asks the backend to use the certificate Visor makes", async () => {
  const { client, root, dependencies } = await cliFixture();

  await runBackendCli(['share', '--root', root, '--hostname', 'visor-studio.local'], dependencies);

  expect(client.share).toHaveBeenCalledWith(
    { address: '10.0.1.20', hostname: 'visor-studio.local' },
    false,
  );
});

test('sharing failures leave the backend running and report actionable recovery', async () => {
  for (const failure of ['discovery', 'control']) {
    const { client, root, ensure, discover, log, dependencies } = await cliFixture();

    if (failure === 'discovery') discover.mockRejectedValue(new Error('offline'));

    if (failure === 'control') {
      client.share = mock(async () => {
        throw new Error('Disable the current LAN sharing resource before enabling another.');
      });
    }

    await expect(runBackendCli(['start', '--share', '--root', root], dependencies)).rejects.toThrow(
      failure === 'discovery'
        ? /backend is running, but LAN sharing failed.*offline.*share --address/
        : /LAN sharing failed\. Disable the current LAN sharing resource.*owner password/,
    );
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(client.shutdown).not.toHaveBeenCalled();
    expect(client.unshare).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();

    mock.restore();
  }
});

test("appearance prints the owner's appearance as JSON, or chooses a theme first, from a running backend", async () => {
  const { client, root, ensure, connect, log, dependencies } = await cliFixture();

  expect(parseBackendArguments(['appearance', '--theme', 'nord'])).toEqual({
    help: false,
    command: 'appearance',
    theme: 'nord',
  });

  await runBackendCli(['appearance', '--root', root], dependencies);

  expect(ensure).not.toHaveBeenCalled();
  expect(JSON.parse(log.mock.lastCall?.[0] ?? '')).toEqual(DEFAULT_APPEARANCE);

  await runBackendCli(['appearance', '--theme', 'nord', '--root', root], dependencies);

  expect(client.chooseTheme).toHaveBeenCalledWith('nord');
  expect(JSON.parse(log.mock.lastCall?.[0] ?? '')).toEqual({
    ...DEFAULT_APPEARANCE,
    theme: 'nord',
  });

  connect.mockResolvedValue(undefined);

  await expect(runBackendCli(['appearance', '--root', root], dependencies)).rejects.toThrow(
    'Visor backend is not running.',
  );
});
