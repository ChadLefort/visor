import { afterEach, expect, spyOn, test } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEVVM_MISSING } from '@visor/shared/vms/vm-protocol';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { captureLogs } from '~/server/logging/logging.fixture';
import { noProjectFiles } from '~/server/project-files/project-files.fixture';

import { createVmRoutes } from './route';
import { actOnVm, allowHost, listVms, sendToVm } from './vm-cli';
import { createVms } from './vms';

const { lines, logAt } = captureLogs();

test('nothing runs to list the VMs while devvm isn’t installed', async () => {
  using _which = spyOn(Bun, 'which').mockReturnValue(null);
  using spawned = spyOn(Bun, 'spawn');

  await expect(listVms()).rejects.toThrow(DEVVM_MISSING);
  expect(spawned).not.toHaveBeenCalled();
});

let root = '';

const { VISOR_CLI_PATH } = process.env;

afterEach(async () => {
  if (VISOR_CLI_PATH === undefined) delete process.env.VISOR_CLI_PATH;
  else process.env.VISOR_CLI_PATH = VISOR_CLI_PATH;

  if (root) await rm(root, { recursive: true });

  root = '';
});

const answering = async (...lines: string[]) => {
  if (root) await rm(root, { recursive: true });

  root = await mkdtemp(join(tmpdir(), 'vm-cli-'));

  const binary = join(root, 'visor');

  await Bun.write(binary, ['#!/bin/sh', `cat > '${root}/asked'`, ...lines, ''].join('\n'));
  await chmod(binary, 0o755);
  process.env.VISOR_CLI_PATH = binary;

  return () => Bun.file(join(root, 'asked')).json();
};

test('what devvm warns about when a command succeeds goes to the log, without secrets', async () => {
  await answering(
    "echo 'devvm: The disk is nearly full. token=abcdef123456' >&2",
    `echo '{"ok":true,"result":{"stopped":true}}'`,
  );
  await logAt('warning');

  expect(await actOnVm('stop', '/code/shop')).toEqual({ stopped: true });
  expect(lines.join('\n')).toContain('The disk is nearly full.');
  expect(lines.join('\n')).not.toContain('abcdef123456');
});

const vmsApi = () => {
  const vms = createVms({
    projectFiles: noProjectFiles,
    tickets: { grantOf: async () => undefined },
    chatInVm: async () => undefined,
    wake: async () => {},
    deleteVm: async () => ({ removed: true }),
  });

  const api = new Hono<ApiEnv>()
    .use(async (c, next) => {
      c.set('authorized', async () => true);
      await next();
    })
    .route('/', createVmRoutes(vms));

  return (path: string, body: object) =>
    api.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
};

test('a rebuild is confirmed only when the client says the owner has', async () => {
  const folder = '/code/shop';
  const asked = await answering(`echo '{"ok":false,"error":"Rebuilding it deletes data."}'`);
  const post = vmsApi();

  await post('/vms/rebuild', { folder });
  expect(await asked()).toEqual({ folder, confirmed: false });

  await post('/vms/rebuild', { folder, confirmed: true });
  expect(await asked()).toEqual({ folder, confirmed: true });
});

test('allowing a host answers what is still blocked', async () => {
  const folder = '/code/shop';

  await answering(
    `if [ "$2" = allow ]; then echo '{"ok":true,"result":{"allowed":true}}'; else`,
    `echo '{"ok":true,"result":{"hosts":[{"host":"b.example.com","port":443,"count":2,"lastAt":"2026-12-28T10:00:00Z"}]}}'; fi`,
  );

  const post = vmsApi();
  const allowed = await post('/vms/allow', { folder, host: 'a.example.com', port: 443 });

  expect(await allowed.json()).toEqual({ hosts: [{ host: 'b.example.com', port: 443 }] });
});

test('a host to allow and a branch to send go to the visor CLI as they were asked', async () => {
  const folder = '/code/shop';
  const commit = 'a'.repeat(40);
  const allowed = await answering(`echo '{"ok":true,"result":{"allowed":true}}'`);

  await allowHost(folder, { host: 'example.com', port: 443 });
  expect(await allowed()).toEqual({ folder, host: 'example.com', port: 443 });

  const sent = await answering(`echo '{"ok":true,"result":{"commit":"${commit}"}}'`);

  expect(await sendToVm({ folder, from: 'main', branch: 'main' })).toEqual({ commit });
  expect(await sent()).toEqual({ folder, from: 'main', branch: 'main' });
});
