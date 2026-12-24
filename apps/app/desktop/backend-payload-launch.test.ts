import { expect } from 'bun:test';
import { mkdir, mkdtemp, realpath, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { eventually } from '@visor/testing/eventually.fixture';

import { freePort } from '../src/lib/ports.server';
import { capture } from '../src/lib/processes/capture';
import { sharedProfilePaths } from '../src/server/database/profile-paths';
import { connectBackend } from '../src/server/local-backend/control';
import { bundledKeeper, ensureBackend, spawnDaemon } from '../src/server/local-backend/launch';
import { appBundle, bundleEnvironment } from '../src/server/runtime/app-bundle';
import { extractBackendPayload } from './backend-payload';
import { stagedMacApp } from './backend-payload.fixture';
import { compileLauncher } from './compile-launcher';
import { SYSTEM_PATH } from './identity';
import { macTest } from './mac-app.fixture';

const SOURCE = join(import.meta.dir, '../src/server/local-backend');

const source = (path: string) => JSON.stringify(join(import.meta.dir, '..', path));

// oxlint-disable-next-line visor/comments -- TanStack Start's pages build only through Vite
// The server bundle the backend loads, without the web app's pages: the API, its sign-in and the
// runtime are the real ones.
const SERVER_ENTRY = `import { isApiPath } from ${JSON.stringify(join(import.meta.dir, '../../../packages/shared/src/navigation/web-shell.ts'))};
import { getRuntime } from ${source('src/server/runtime/runtime.server.ts')};

export { isApiPath };
export { rejectUntrustedRequest } from ${source('src/server/auth/request-policy.ts')};
export { clientAssetResponse } from ${source('src/lib/http/client-assets.server.ts')};
export { framePageResponse } from ${source('src/server/frame/page.ts')};
export { securityHeaders } from ${source('src/lib/http/response.server.ts')};
export {
  bindRuntimeListener,
  closeRuntime,
  enableRuntimeRestart,
  getRuntimeConfig,
  onRuntimeClose,
  runtimeEnded,
} from ${source('src/server/runtime/runtime.server.ts')};

export const startRuntime = (options) =>
  getRuntime({ ...options, overrides: { releases: undefined } });

export default {
  fetch: async (request, options) =>
    isApiPath(new URL(request.url).pathname)
      ? (await getRuntime()).api.fetch(request, options.context.clientAddress)
      : new Response('No pages here.', { status: 404 }),
};
`;

// oxlint-disable-next-line visor/comments -- compiling the backend ahead of time takes minutes
// Stands in for the compiled backend: a program that becomes the same daemon, run by Bun.
const BACKEND_PROGRAM = `import { join } from 'node:path';

const args = process.argv.slice(2);
const resources = args[args.indexOf('--resources') + 1];
const bun = join(resources, '../../MacOS/bun');

process.execve!(
  bun,
  [bun, '--no-env-file', join(resources, 'server/shared-backend.js'), ...args],
  process.env,
);
`;

const stageBackend = async (app: string) => {
  const server = join(app, 'Contents/Resources/app/server');

  const build = await Bun.build({
    entrypoints: [join(SOURCE, 'cli.ts'), join(SOURCE, 'daemon.ts')],
    target: 'bun',
    outdir: server,
    splitting: true,
    naming: { entry: '[name].js', chunk: 'chunks/[name]-[hash].js' },
  });

  if (!build.success) throw new Error('The fixture backend did not build.');

  await rename(join(server, 'cli.js'), join(server, 'backend-cli.js'));
  await rename(join(server, 'daemon.js'), join(server, 'shared-backend.js'));
  await Bun.write(join(server, 'server.js'), SERVER_ENTRY);
  await compileLauncher(join(import.meta.dir, 'launcher.c'), join(app, 'Contents/MacOS/launcher'));

  const program = join(dirname(app), 'backend.ts');

  await Bun.write(program, BACKEND_PROGRAM);

  const compiled = await Bun.build({
    entrypoints: [program],
    target: 'bun',
    compile: {
      outfile: join(app, 'Contents/Resources/app', DESKTOP_RUNTIME.daemonProgram),
      aot: true,
      runtime: false,
    },
  });

  if (!compiled.success) throw new Error('The fixture backend did not compile.');
};

const nativeApp = async (root: string) => {
  const staged = join(root, 'staged');
  const contents = join(root, 'Native.app/Contents');

  await Promise.all([mkdir(staged), mkdir(contents, { recursive: true })]);

  const app = await stagedMacApp(staged, {
    'Contents/MacOS/bun': await Bun.file(process.execPath).bytes(),
  });

  await stageBackend(app);
  await extractBackendPayload(app, contents);
  await compileLauncher(join(import.meta.dir, 'launcher.c'), join(contents, 'MacOS/VisorMac'));
  await Bun.write(
    join(contents, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleExecutable</key><string>VisorMac</string></dict></plist>
`,
  );

  return contents;
};

const olderApp = async (root: string) => {
  const resources = join(root, 'Older.app/Contents/Resources/app');

  await mkdir(resources, { recursive: true });
  await Bun.write(
    join(resources, '../build.json'),
    JSON.stringify({ visorBuild: { version: '0.1.0', commit: 'abc123def' } }),
  );

  return resources;
};

const keptBackend = (contents: string, profile: string, env: Record<string, string>) => {
  const resources = join(contents, 'Resources/app');

  return ensureBackend(
    {
      root: profile,
      resourcesPath: resources,
      daemonPath: join(resources, DESKTOP_RUNTIME.daemonProgram),
    },
    {
      spawn: async (options) =>
        spawnDaemon({
          environment: Promise.resolve({ ...env, ...bundleEnvironment(appBundle(resources)) }),
          ...(await bundledKeeper(join(contents, 'MacOS/bun'))),
        })(options),
    },
  );
};

const parentCommand = async (pid: number) => {
  const parent = (await capture(['/bin/ps', '-o', 'ppid=', '-p', String(pid)])).stdout.trim();

  return (await capture(['/bin/ps', '-o', 'comm=', '-p', parent])).stdout.trim();
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

const signIn = async (origin: string, claim: unknown) => {
  const response = await fetch(`${origin}/api/auth/local-launch`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ claim }),
    redirect: 'error',
  });

  return {
    status: response.status,
    cookie: response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; '),
  };
};

const signedIn = async (origin: string, cookie: string) =>
  (
    (await (await fetch(`${origin}/api/session`, { headers: { cookie } })).json()) as {
      authenticated?: boolean;
    }
  ).authenticated;

macTest(
  "a native app joins or starts the payload's backend and signs in with its one-time claim",
  async () => {
    // oxlint-disable-next-line visor/comments -- a Unix socket path has at most 104 bytes on macOS
    // A short path, since the profile's control socket must fit the system's limit.
    const root = await realpath(await mkdtemp('/tmp/visor-payload-'));
    const home = join(root, 'home');
    const profile = sharedProfilePaths(home).root;
    let backend: ReturnType<typeof Bun.spawn> | undefined;
    let keptPid: number | undefined;

    try {
      await mkdir(home, { mode: 0o700 });

      const contents = await nativeApp(root);
      const resources = join(contents, 'Resources/app');
      const env = { HOME: home, TMPDIR: root, PATH: SYSTEM_PATH };

      // oxlint-disable-next-line visor/comments -- a backend `launch` spawns gets the OS account's home, not this one
      // Started here, so it runs in the temporary HOME.
      backend = Bun.spawn(
        [
          join(contents, 'MacOS/bun'),
          '--aot-program-file',
          join(resources, DESKTOP_RUNTIME.daemonProgram),
          DESKTOP_RUNTIME.ownerEnvironmentReady,
          '--root',
          profile,
          '--resources',
          resources,
          '--port',
          String(freePort()),
        ],
        {
          cwd: root,
          env: { ...env, ...bundleEnvironment(appBundle(resources)) },
          stdout: 'ignore',
        },
      );
      await eventually(async () => Boolean(await connectBackend({ root: profile })), {
        interval: 100,
        message: "The payload's backend never answered.",
      });

      const cli = (...args: string[]) =>
        capture(
          [
            join(contents, 'MacOS/bun'),
            '--no-env-file',
            join(resources, DESKTOP_RUNTIME.cli),
            ...args,
          ],
          { env },
        );

      const launched = await cli('launch', '--root', profile);

      expect(launched.code, launched.stderr).toBe(0);

      const { origin, claim } = JSON.parse(launched.stdout) as { origin: string; claim: string };
      const session = await signIn(origin, claim);

      expect(session.status).toBe(200);
      expect(await signedIn(origin, session.cookie)).toBe(true);
      expect((await signIn(origin, claim)).status).toBe(401);

      const older = await cli('launch', '--root', profile, '--resources', await olderApp(root));

      expect(older.code).toBe(1);
      expect(JSON.parse(older.stdout)).toEqual({
        error: { code: 'newer-backend', message: expect.stringContaining('0.2.0 (abc123def)') },
      });

      expect((await cli('stop', '--root', profile)).stdout).toContain('stopped');
      expect(await backend.exited).toBe(0);

      const kept = await keptBackend(contents, profile, env);

      keptPid = kept.pid;
      expect(kept.origin).toBe(origin);
      expect(await parentCommand(kept.pid)).toEndWith('/MacOS/VisorMac');

      const relaunched = await cli('launch', '--root', profile);

      const again = await signIn(
        origin,
        (JSON.parse(relaunched.stdout) as { claim: string }).claim,
      );

      expect(await signedIn(origin, again.cookie)).toBe(true);
      expect((await cli('stop', '--root', profile)).stdout).toContain('stopped');
      await eventually(() => !alive(kept.pid), { message: 'The kept backend never stopped.' });
    } finally {
      backend?.kill('SIGKILL');

      if (keptPid && alive(keptPid)) process.kill(keptPid, 'SIGKILL');

      await rm(root, { recursive: true, force: true });
    }
  },
  120_000,
);
