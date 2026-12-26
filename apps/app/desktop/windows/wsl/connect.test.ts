import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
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

const signIn = () => ({ origin: server.url.origin, claim: 'once', expiresAt: 1 });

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

const connect = async () => {
  const steps: string[] = [];

  const visor = await connectVisor({
    wsl: distro.wsl,
    target: {
      kind: 'ready',
      distro: 'Ubuntu',
      user: 'sam',
      home: distro.home,
      arch: 'x64',
      builds: (await readdir(join(distro.home, '.local/share/visor-windows'))).toSorted(),
    },
    build: packed.build,
    downloads: join(distro.root, 'downloads'),
    onStep: ({ kind }) => steps.push(kind),
    signal: new AbortController().signal,
  });

  return { visor, steps };
};

const calls = async () => (await file('calls').text()).trim().split('\n');

test('installs, clears the older copy before launching, and waits for Visor through a clock jump', async () => {
  const { visor, steps } = await connect();

  expect(visor).toMatchObject({ distro: 'Ubuntu', origin: server.url.origin, claim: 'once' });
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
