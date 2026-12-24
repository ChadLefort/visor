import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createLocalFixture } from './local.fixture';
import { createOwnerPhoto } from './owner-photo';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

test('a photo is kept private beside the profile, and only real images are', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-photo-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  const photo = createOwnerPhoto(join(root, 'state.sqlite'));

  expect(await photo.read()).toBeUndefined();

  await photo.write(PNG);

  expect(await photo.read()).toEqual({ bytes: PNG, type: 'image/png' });
  expect((await stat(join(root, 'owner-photo'))).mode & 0o777).toBe(0o600);

  // An SVG could carry script, and a big file has no business as an avatar.
  await expect(photo.write(new TextEncoder().encode('<svg onload="x"/>'))).rejects.toThrow();
  await expect(photo.write(new Uint8Array(1_000_001).fill(0xff))).rejects.toThrow();

  await photo.write(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '));

  expect((await photo.read())?.type).toBe('image/webp');

  await photo.remove();

  expect(await photo.read()).toBeUndefined();
});

test('a new name, photo or password tells whoever shares them, until it stops listening', async () => {
  const fixture = await createLocalFixture();

  cleanups.push(fixture.close);

  const { headers } = await fixture.login();
  let told = 0;

  const stop = fixture.auth.watchLinkedFields(() => {
    told += 1;
  });

  await fixture.auth.rename('Rick Adventure');
  await fixture.auth.photo.write(PNG);
  await fixture.auth.photo.remove();
  await fixture.auth.setPassword(headers, 'fixture-password-one');
  await fixture.auth.changePassword(headers, 'fixture-password-one', 'fixture-password-two');
  expect(told).toBe(5);

  stop();
  await fixture.auth.rename('Morty');
  expect(told).toBe(5);
});

test('renaming changes the display name everywhere the session shows it, never the username', async () => {
  const fixture = await createLocalFixture();

  cleanups.push(fixture.close);

  const { headers } = await fixture.login();

  await fixture.auth.rename('Rick Adventure');

  expect((await fixture.auth.session(headers))?.owner).toMatchObject({
    username: 'fixture.owner',
    name: 'Rick Adventure',
  });
  await expect(fixture.auth.rename(' padded ')).rejects.toThrow();
  await expect(fixture.auth.rename('x'.repeat(101))).rejects.toThrow();
});
