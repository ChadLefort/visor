import { afterEach, beforeEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createManagedCli, ManagedError, managedProvider } from './managed-cli';

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'managed-cli-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

// A stand-in CLI that records its arguments and stdin, then prints the given reply.
const fakeCli = async (reply: string) => {
  const path = join(directory, 'cli');

  await writeFile(
    path,
    `#!/bin/sh\necho "$@" > "${directory}/args"\ncat > "${directory}/stdin"\necho '${reply}'\n`,
  );
  await chmod(path, 0o755);

  return path;
};

test('sends one JSON request and returns the result', async () => {
  const cli = createManagedCli(
    await fakeCli(
      '{"ok":true,"result":{"container":{"project":"bookshop-proj-5011"},"services":[{"service":"web","port":3001,"origin":"http://proj-5011.app.example.localhost"}]}}',
    ),
  );

  expect(
    await cli.start({ workspace: '/w', services: ['web'], host: 'proj-5011', mode: 'container' }),
  ).toEqual({
    container: { project: 'bookshop-proj-5011' },
    services: [{ service: 'web', port: 3001, origin: 'http://proj-5011.app.example.localhost' }],
  });
  expect(await Bun.file(join(directory, 'args')).text()).toBe('managed start\n');
  expect(JSON.parse(await Bun.file(join(directory, 'stdin')).text())).toEqual({
    workspace: '/w',
    services: ['web'],
    host: 'proj-5011',
    mode: 'container',
  });
});

test('turns CLI errors and missing answers into managed errors', async () => {
  const failing = createManagedCli(await fakeCli('{"ok":false,"error":"No free port left."}'));

  await expect(failing.stop('/w')).rejects.toThrow(new ManagedError('No free port left.'));

  const silent = createManagedCli(await fakeCli('not json'));

  await expect(silent.status('/w')).rejects.toThrow('gave no answer');
  await expect(createManagedCli(join(directory, 'missing')).services('/repo')).rejects.toThrow(
    ManagedError,
  );
});

test('names the source repository so visor picks its catalog', async () => {
  const cli = createManagedCli(await fakeCli('{"ok":true,"result":[]}'));

  expect(await cli.services('/repo')).toEqual([]);
  expect(await Bun.file(join(directory, 'args')).text()).toBe('managed services\n');
  expect(await Bun.file(join(directory, 'stdin')).json()).toEqual({ sourceRepo: '/repo' });
});

test('asks visor which provider serves a repository, since visor decides', async () => {
  const cli = await fakeCli('{"ok":true,"result":{"id":"monorepo","generic":false}}');

  expect(await managedProvider('/repo', cli)).toEqual({ id: 'monorepo', generic: false });
  expect(await Bun.file(join(directory, 'args')).text()).toBe('managed provider\n');
  expect(await Bun.file(join(directory, 'stdin')).json()).toEqual({ sourceRepo: '/repo' });

  // An older visor without the command refuses it.
  const older = await fakeCli('{"ok":false,"error":"Usage: managed <services|prepare>"}');

  await expect(managedProvider('/repo', older)).rejects.toThrow(ManagedError);
});

test('remove sends the workspace and returns its removal acknowledgement', async () => {
  const cli = createManagedCli(await fakeCli('{"ok":true,"result":{"removed":true}}'));

  expect(await cli.remove('/w')).toEqual({ removed: true });
  expect(await Bun.file(join(directory, 'args')).text()).toBe('managed remove\n');
  expect(await Bun.file(join(directory, 'stdin')).json()).toEqual({ workspace: '/w' });
});

test('status retains the Compose project and proxy origin from the CLI', async () => {
  const result = {
    running: true,
    phone: [{ service: 'web-client', port: 3100, urls: ['http://10.0.1.2:3100'] }],
    services: [{ service: 'web', port: 3001, origin: 'http://proj-5011.app.example.localhost' }],
    container: { project: 'bookshop-proj-5011' },
  };

  const cli = createManagedCli(await fakeCli(JSON.stringify({ ok: true, result })));

  expect(await cli.status('/w')).toEqual(result);
  expect(await Bun.file(join(directory, 'stdin')).json()).toEqual({ workspace: '/w' });
});

test('phone sends the workspace and service and parses every network URL', async () => {
  const result = {
    service: 'web-client',
    port: 3100,
    urls: ['http://10.0.1.2:3100', 'http://10.0.0.2:3100'],
  };

  const cli = createManagedCli(await fakeCli(JSON.stringify({ ok: true, result })));

  expect(await cli.phone('/worktree', 'web-client')).toEqual(result);
  expect(await Bun.file(join(directory, 'args')).text()).toBe('managed phone\n');
  expect(await Bun.file(join(directory, 'stdin')).json()).toEqual({
    workspace: '/worktree',
    service: 'web-client',
  });
});

test('phone surfaces the CLI error and rejects malformed phone and status replies', async () => {
  const failing = createManagedCli(
    await fakeCli(JSON.stringify({ ok: false, error: 'Start web-api first.' })),
  );

  await expect(failing.phone('/w', 'web-client')).rejects.toThrow(
    new ManagedError('Start web-api first.'),
  );

  const malformed = createManagedCli(
    await fakeCli(
      JSON.stringify({
        ok: true,
        result: {
          service: 'web-client',
          port: 3100,
          urls: ['javascript:alert(1)'],
        },
      }),
    ),
  );

  await expect(malformed.phone('/w', 'web-client')).rejects.toThrow(ManagedError);
  await expect(malformed.status('/w')).rejects.toThrow(ManagedError);
});

test('normalizes a host or container status without phone servers', async () => {
  const cli = createManagedCli(
    await fakeCli('{"ok":true,"result":{"running":false,"services":[]}}'),
  );

  expect(await cli.status('/w')).toEqual({ running: false, services: [], phone: [] });
});

test('rejects malformed catalogs and lifecycle results', async () => {
  const cli = createManagedCli(await fakeCli('{"ok":true,"result":{}}'));

  await expect(cli.services('/repo')).rejects.toThrow(ManagedError);
  await expect(
    cli.prepare({
      sourceRepo: '/repo',
      root: '/trees',
      name: 'ticket',
      branch: 'ticket',
      setupFiles: [],
    }),
  ).rejects.toThrow(ManagedError);
  await expect(cli.start({ workspace: '/w', services: [] })).rejects.toThrow(ManagedError);
  await expect(cli.stop('/w')).rejects.toThrow(ManagedError);
  await expect(cli.remove('/w')).rejects.toThrow(ManagedError);
});

test('visor managed runs without what only the backend reads, like which visor it runs', async () => {
  const path = join(directory, 'cli');
  const names = ['VISOR_CLI_PATH', 'VISOR_CLI_ENTRY', 'VISOR_CLI_OUT'] as const;
  const before = names.map((name) => process.env[name]);

  await writeFile(
    path,
    `#!/bin/sh\ncat > /dev/null\nprintf '%s|%s|%s|%s' "\${VISOR_CLI_PATH-unset}" "\${VISOR_CLI_ENTRY-unset}" "\${VISOR_CLI_OUT-unset}" "\${PATH:+path}" > "${directory}/env"\necho '{"ok":true,"result":[]}'\n`,
  );
  await chmod(path, 0o755);

  try {
    for (const name of names) process.env[name] = `/owner/${name}`;

    await createManagedCli(path).services('/repo');
  } finally {
    names.forEach((name, index) => {
      const value = before[index];

      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
  }

  expect(await Bun.file(join(directory, 'env')).text()).toBe('unset|unset|unset|path');
});
