import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readlink, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';

import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import { eventually } from '@visor/testing/eventually.fixture';

import { connectVisor } from './connect';
import { packBuild } from './linux-build.fixture';
import { standInDistro } from './stand-in.fixture';

const OLDER = '0.1.0-aaaaaaaaaaaa';
const NEWER = '0.3.0-bbbbbbbbbbbb';

let distro: Awaited<ReturnType<typeof standInDistro>>;
let packed: Awaited<ReturnType<typeof packBuild>>;
let server: Bun.Server<undefined>;
let asked = 0;

const file = (name: string) => Bun.file(join(distro.root, name));

const reply = (value: unknown) => file('reply').write(JSON.stringify(value));

const signIn = () => ({
  origin: server.url.origin,
  claim: 'once',
  expiresAt: 1,
  started: false,
});

const startedHere = () => reply({ ...signIn(), started: true });

beforeEach(async () => {
  asked = 0;
  distro = await standInDistro();
  server = Bun.serve({
    port: 0,
    fetch: ({ url }) => {
      asked += 1;

      if (asked === 1) {
        setSystemTime(Date.now() + 64_000);

        return new Response('not up yet', { status: 502 });
      }

      if (asked === 2) return Response.json({ another: 'program' });

      return new URL(url).pathname === AUTH_ENDPOINTS.authMethods
        ? Response.json({ password: true, passkey: false, oidc: null })
        : new Response('', { status: 404 });
    },
  });

  packed = await packBuild(
    distro.root,
    `cd ${distro.root}
    echo "$2 $(ls home/.local/share/visor-windows | tr '\\n' ' ')$(ls hold.pid)" >>calls
    [ "$2" != stop ] || { [ ! -e refuse-stop ]; exit; }
    echo 'a warning'
    [ "$2" != session ] || { echo '{"origin":"http://127.0.0.1:3141","claim":"twice"}'; exit; }
    [ ! -e slow ] || { touch launching; while [ -e slow ]; do sleep 0.05; done; }
    cat reply
    ! grep -q error reply`,
  );
  await mkdir(join(distro.root, 'downloads'));
  await Bun.write(
    join(distro.root, 'downloads', 'Visor-Terminal-0.2.0-linux-x64.tar.gz'),
    Bun.file(packed.path),
  );

  for (const build of [OLDER, NEWER]) {
    await mkdir(join(distro.home, '.local/share/visor-windows', build), { recursive: true });
  }

  await reply(signIn());
});

afterEach(async () => {
  setSystemTime();
  await server.stop(true);
  await distro.remove();
});

const connect = async (
  signal = new AbortController().signal,
  wsl = distro.wsl,
  takeUpdateFailure?: () => string,
) => {
  const steps: string[] = [];

  const visor = await connectVisor({
    wsl,
    target: {
      kind: 'ready',
      distro: 'Ubuntu',
      user: 'sam',
      home: distro.home,
      arch: 'x64',
      builds: (await readdir(join(distro.home, '.local/share/visor-windows'))).toSorted(),
      network: { mirrored: false, avahi: false },
    },
    build: packed.build,
    downloads: join(distro.root, 'downloads'),
    onStep: ({ kind }) => steps.push(kind),
    takeUpdateFailure,
    signal,
  });

  return { visor, steps };
};

const calls = async () => (await file('calls').text()).trim().split('\n');

test('installs, clears the older copy before launching, and waits for Visor through a clock jump', async () => {
  const { visor, steps } = await connect();

  expect(visor).toMatchObject({ distro: 'Ubuntu', origin: server.url.origin });
  expect(await visor.claimSession()).toEqual({ claim: 'once' });
  expect(visor.profile).toStartWith(String.raw`\\wsl.localhost\Ubuntu\ `.trim());
  expect(visor.profile).toEndWith(String.raw`\home\.config\visor`);
  expect(steps).toEqual(['installing', 'starting']);
  expect(await calls()).toEqual([`launch ${packed.folder} ${NEWER} hold.pid`]);
  expect(asked).toBe(3);

  expect((await connect()).steps).toEqual(['starting']);
});

test("the terminal's visor follows an update, and one that is not Visor's own stays", async () => {
  const builds = join(distro.home, '.local/share/visor-windows');
  const link = join(distro.home, '.local/bin/visor');

  await mkdir(join(link, '..'));

  for (const [target, after] of [
    [join(builds, OLDER, 'visor'), join(builds, packed.folder, 'visor')],
    [join(builds, NEWER, 'visor'), join(builds, NEWER, 'visor')],
    ['/opt/visor/visor', '/opt/visor/visor'],
  ] as const) {
    await mkdir(join(builds, OLDER), { recursive: true });
    await Bun.write(join(builds, NEWER, 'visor'), '');
    await symlink(target, link);
    await connect();
    expect(await readlink(link)).toBe(after);
    await rm(link);
  }
});

test('lets the distro sleep only after Visor stopped', async () => {
  const { visor } = await connect();

  await file('refuse-stop').write('');
  await expect(visor.stop()).rejects.toMatchObject({ code: 'stop-failed' });
  expect(await distro.holding()).toBe(true);

  await file('refuse-stop').delete();
  await visor.stop();
  await eventually(async () => !(await distro.holding()));
  expect(await Promise.race([visor.ended.then(() => 'ended'), Bun.sleep(0)])).toBeUndefined();
});

test('a window that takes long to load asks for a new sign-in', async () => {
  const { visor } = await connect();
  const now = performance.now();
  const clock = spyOn(performance, 'now').mockReturnValue(now + 20_000);

  try {
    expect(await visor.claimSession()).toMatchObject({ claim: 'twice' });
  } finally {
    clock.mockRestore();
  }
});

test('a cancelled launch stops the Visor it started, and leaves one that already ran', async () => {
  const cancelled = async () => {
    const cancel = new AbortController();

    await file('slow').write('');

    const connecting = connect(cancel.signal);

    await eventually(() => file('launching').exists());
    cancel.abort();
    await file('launching').delete();
    await file('slow').delete();
    await expect(connecting).rejects.toBe(cancel.signal.reason);
    await eventually(async () => !(await distro.holding()));

    return (await calls()).map((call) => call.split(' ')[0]);
  };

  await startedHere();
  expect(await cancelled()).toEqual(['launch', 'stop']);

  await reply({ ...signIn(), started: false });
  expect(await cancelled()).toEqual(['launch', 'stop', 'launch']);
});

test('a distro that stops while Visor is downloaded is not taken for one that stopped later', async () => {
  const installed: boolean[] = [];

  await connect(undefined, {
    ...distro.wsl,
    hold: (...held) => {
      installed.push(
        existsSync(join(distro.home, '.local/share/visor-windows', packed.folder, 'visor')),
      );

      return distro.wsl.hold(...held);
    },
  });
  expect(installed).toEqual([true]);
});

test('says so when the distro stops under a running Visor', async () => {
  const { visor } = await connect();

  process.kill(Number(await file('hold.pid').text()));
  await visor.ended;
});

test('passes on why Visor did not start, and lets the distro sleep', async () => {
  await reply({ error: { code: 'newer-backend', message: 'Visor 9 already runs.' } });
  await expect(connect()).rejects.toMatchObject({
    code: 'newer-backend',
    detail: 'Visor 9 already runs.',
  });
  await eventually(async () => !(await distro.holding()));

  await reply('nothing Visor would say');
  await expect(connect()).rejects.toMatchObject({ code: 'start-failed' });
});

test('the backend it launches can read why an update stopped, and nothing older', async () => {
  const failure = join(distro.home, '.local/share/visor-windows/.update-failure');

  await connect(undefined, distro.wsl, () => 'Its installer stopped.');
  expect(await Bun.file(failure).text()).toBe('Its installer stopped.');

  await connect();
  expect(existsSync(failure)).toBe(false);
});

test('hears the backend ask for an update, and tells it why one failed', async () => {
  const { visor } = await connect();
  const builds = join(distro.home, '.local/share/visor-windows');
  const heard = Promise.withResolvers<void>();

  await Bun.$`echo hello >> ${join(builds, '.requests')}`;
  await Bun.$`echo update >> ${join(builds, '.requests')}`;
  visor.onUpdateAsked(heard.resolve);
  await heard.promise;

  const progress = join(builds, '.update-progress');

  visor.updateDownloaded(43);
  await eventually(
    async () => existsSync(progress) && (await Bun.file(progress).text()) === '43\n',
  );

  await visor.refuseUpdate('GitHub didn’t answer. Try "again".');
  expect(await Bun.file(join(builds, '.update-failure')).text()).toBe(
    'GitHub didn’t answer. Try "again".',
  );

  await visor.stop();
  await eventually(() => !existsSync(join(builds, '.requests')) && !existsSync(progress));
});
