import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { entriesOf, joinEntries } from '@visor/shared/memory';

import { createMemoryFiles } from './files';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

test('entries are separated by a blank line, and one never splits on its own', () => {
  expect(entriesOf('Prefers mornings.\n\nLikes short replies.\n\n\nReviews after lunch.')).toEqual([
    'Prefers mornings.',
    'Likes short replies.',
    'Reviews after lunch.',
  ]);

  expect(joinEntries(['Two lines\nof one fact.', 'A gap\n\ninside one.'])).toBe(
    'Two lines\nof one fact.\n\nA gap\ninside one.',
  );
});

test('a link a chat leaves in the memory folder is never followed, to read or to write', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-memory-links-'));
  const secret = join(folder, '..', `${folder.split('/').at(-1)}-secret.json`);

  folders.push(folder, secret);
  await writeFile(secret, '{"token":"secret"}');
  await symlink(secret, join(folder, 'SOUL.md'));
  await symlink(secret, join(folder, 'MEMORY.md.tmp'));

  const files = createMemoryFiles(folder);

  expect(await files.read('soul')).toBe('');

  await files.update('memory', () => 'Likes tea.');
  expect(await readFile(secret, 'utf8')).toBe('{"token":"secret"}');
  expect(await files.read('memory')).toBe('Likes tea.');
  expect((await readdir(folder)).filter((name) => name.endsWith('.tmp'))).toEqual([
    'MEMORY.md.tmp',
  ]);
});

test('a memory file that fails to read is never overwritten, and a missing one starts empty', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-memory-unreadable-'));
  const memory = join(folder, 'MEMORY.md');

  folders.push(folder);
  await writeFile(memory, 'Has a dog named Fig.\n');
  await chmod(memory, 0o000);

  const files = createMemoryFiles(folder);

  expect(await files.read('memory')).toBe('');
  await expect(
    files.update('memory', (text) => joinEntries([...entriesOf(text), 'Likes tea.'])),
  ).rejects.toMatchObject({ code: 'EACCES' });
  await chmod(memory, 0o600);
  expect(await readFile(memory, 'utf8')).toBe('Has a dog named Fig.\n');

  await files.update('user', (text) => joinEntries([...entriesOf(text), 'Likes tea.']));
  expect(await readFile(join(folder, 'USER.md'), 'utf8')).toBe('Likes tea.\n');
});

test('changes saved at once all land, one after another', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-memory-queue-'));

  folders.push(folder);

  const files = createMemoryFiles(folder);
  const facts = ['Has a dog named Fig.', 'Likes tea.', 'Walks at noon.'];

  await Promise.all(
    facts.map((fact) => files.update('user', (text) => joinEntries([...entriesOf(text), fact]))),
  );
  await expect(
    files.update('user', () => {
      throw new Error('Too long.');
    }),
  ).rejects.toThrow('Too long.');

  expect(entriesOf(await files.read('user')).sort()).toEqual([...facts].sort());
  await files.update('user', (text) => joinEntries([...entriesOf(text), 'Reads at night.']));
  expect(entriesOf(await files.read('user'))).toHaveLength(4);
});

test("every project's memory has its own file, apart from the bot's and the shared one", async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-memory-projects-'));

  folders.push(folder);

  const files = createMemoryFiles(folder);

  await files.update('projects', () => 'Never push the default branch.');
  await files.update('/work/turret', () => 'Tests run with bun.');
  await files.update('/home/turret', () => 'Deploys from main.');

  expect(await files.read('projects')).toBe('Never push the default branch.');
  expect(await files.read('/work/turret')).toBe('Tests run with bun.');
  expect(await files.read('/home/turret')).toBe('Deploys from main.');
  expect(await files.read('memory')).toBe('');
  expect(await readFile(join(folder, 'PROJECTS.md'), 'utf8')).toBe(
    'Never push the default branch.\n',
  );

  // Two projects of one name stay apart, each in a folder named for it.
  const kept = await readdir(join(folder, 'projects'));

  expect(kept).toHaveLength(2);
  expect(kept.every((name) => /^turret-[0-9a-f]{8}$/.test(name))).toBe(true);
  expect(files.path('/work/../etc')).toStartWith(join(folder, 'projects'));

  await expect(files.update('/work/turret', () => 'x'.repeat(2201))).rejects.toThrow(
    "turret's memory is limited to 2200 characters",
  );
  expect(() => files.path('elsewhere')).toThrow('No memory has that name.');
});
