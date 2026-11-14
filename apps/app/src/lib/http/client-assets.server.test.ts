import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { clientAssetResponse } from './client-assets.server';

let directory = '';
let client = '';

const get = (path: string, root = client) =>
  clientAssetResponse(new Request(`http://127.0.0.1:4310${path}`), root);

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'pi-client-assets-'));
  client = join(directory, 'client');
  await mkdir(join(client, 'assets'), { recursive: true });
  await writeFile(join(client, 'assets/app.js'), 'built');
  await writeFile(join(directory, 'secret.txt'), 'private');
  await symlink(join(directory, 'secret.txt'), join(client, 'assets/leak.js'));
  await symlink(join(client, 'assets/app.js'), join(client, 'assets/alias.js'));
  await symlink(client, join(directory, 'linked-client'));
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

test('serves built assets with their type and a long cache', async () => {
  const response = await get('/assets/app.js');

  expect(response?.status).toBe(200);
  expect(await response?.text()).toBe('built');
  expect(response?.headers.get('content-type')).toContain('javascript');
  expect(response?.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  expect(response?.headers.get('content-security-policy')).toBeTruthy();
});

test('never follows a symlink out of the client build', async () => {
  const response = await get('/assets/leak.js');

  expect(response?.status).toBe(404);
  expect(await response?.text()).toBe('Not found.');
});

test('serves a symlink that stays inside the build, and a build reached through one', async () => {
  expect(await (await get('/assets/alias.js'))?.text()).toBe('built');
  expect(await (await get('/assets/app.js', join(directory, 'linked-client')))?.text()).toBe(
    'built',
  );
});

test('answers missing and escaping paths with not found', async () => {
  expect((await get('/assets/missing.js'))?.status).toBe(404);
  expect((await get('/assets/%2e%2e%2f%2e%2e%2fsecret.txt'))?.status).toBe(404);
  expect((await get('/assets/%zz'))?.status).toBe(400);
  expect(await get('/index.html')).toBeUndefined();
});
