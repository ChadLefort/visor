import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { framePageResponse } from './page';

let directory: string;
let root: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'visor-frame-page-'));
  root = join(directory, 'dist');
  await mkdir(join(root, 'assets'), { recursive: true });
  await writeFile(join(root, 'index.html'), '<!doctype html><title>Frame</title>');
  await writeFile(join(root, 'assets/app-1a2b3c.js'), 'console.info("frame");'.repeat(100));
  await writeFile(join(directory, 'secret.txt'), 'outside');
  await symlink(join(directory, 'secret.txt'), join(root, 'assets/link.txt'));
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

const get = (path: string, init?: RequestInit, at = root) =>
  framePageResponse(new Request(`http://127.0.0.1:4310${path}`, init), at);

describe('the frame page', () => {
  test('serves index.html revalidated on every load', async () => {
    const response = await get('/frame/');

    expect(response?.status).toBe(200);
    expect(response?.headers.get('cache-control')).toBe('no-cache');
    expect(response?.headers.get('content-type')).toContain('text/html');
    expect(await response?.text()).toContain('<title>Frame</title>');
  });

  test('serves the same page for a camera view', async () => {
    const response = await get('/frame/camera/camera.front_door');

    expect(response?.status).toBe(200);
    expect(response?.headers.get('cache-control')).toBe('no-cache');
    expect(await response?.text()).toContain('<title>Frame</title>');
  });

  test('caches hashed assets for good', async () => {
    const response = await get('/frame/assets/app-1a2b3c.js');

    expect(response?.status).toBe(200);
    expect(response?.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(response?.headers.get('content-type')).toContain('javascript');
  });

  test('redirects the bare path and leaves other paths alone', async () => {
    const response = await get('/frame');

    expect(response?.status).toBe(308);
    expect(response?.headers.get('location')).toBe('/frame/');
    expect(await get('/framework')).toBeUndefined();
    expect(await get('/')).toBeUndefined();
  });

  test('serves only files inside the build', async () => {
    // oxlint-disable-next-line visor/comments
    // The URL itself already leaves the frame's directory, dots encoded or not.
    expect(await get('/frame/../secret.txt')).toBeUndefined();
    expect(await get('/frame/%2e%2e/secret.txt')).toBeUndefined();

    for (const path of [
      '/frame/..%2fsecret.txt',
      '/frame/assets/link.txt',
      '/frame/assets/',
      '/frame/missing.js',
    ]) {
      expect((await get(path))?.status).toBe(404);
    }

    expect((await get('/frame/%E0%A4%A'))?.status).toBe(400);
    expect((await get('/frame/', { method: 'POST' }))?.status).toBe(405);
  });

  test('says the page is not built when the directory is missing', async () => {
    const response = await get('/frame/', undefined, join(directory, 'missing'));

    expect(response?.status).toBe(404);
    expect(await response?.text()).toContain('not built');
  });
});
