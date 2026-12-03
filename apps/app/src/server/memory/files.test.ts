import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { entriesOf, joinEntries } from '@visor/shared/agents/memory';

import { createMemoryFiles } from './files';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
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

test('a link a chat leaves in the memory directory is never followed, to read or to write', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-memory-links-'));
  const secret = join(directory, '..', `${directory.split('/').at(-1)}-secret.json`);

  directories.push(directory, secret);
  await writeFile(secret, '{"token":"secret"}');
  await symlink(secret, join(directory, 'SOUL.md'));
  await symlink(secret, join(directory, 'MEMORY.md.tmp'));

  const files = createMemoryFiles(directory);

  expect(await files.read('soul')).toBe('');

  await files.update('memory', () => 'Likes tea.');
  expect(await readFile(secret, 'utf8')).toBe('{"token":"secret"}');
  expect(await files.read('memory')).toBe('Likes tea.');
  expect((await readdir(directory)).filter((name) => name.endsWith('.tmp'))).toEqual([
    'MEMORY.md.tmp',
  ]);
});

test('a memory file that fails to read is never overwritten, and a missing one starts empty', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-memory-unreadable-'));
  const memory = join(directory, 'MEMORY.md');

  directories.push(directory);
  await writeFile(memory, 'Has a dog named Fig.\n');
  await chmod(memory, 0o000);

  const files = createMemoryFiles(directory);

  expect(await files.read('memory')).toBe('');
  await expect(
    files.update('memory', (text) => joinEntries([...entriesOf(text), 'Likes tea.'])),
  ).rejects.toMatchObject({ code: 'EACCES' });
  await chmod(memory, 0o600);
  expect(await readFile(memory, 'utf8')).toBe('Has a dog named Fig.\n');

  await files.update('user', (text) => joinEntries([...entriesOf(text), 'Likes tea.']));
  expect(await readFile(join(directory, 'USER.md'), 'utf8')).toBe('Likes tea.\n');
});

test('changes saved at once all land, one after another', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-memory-queue-'));

  directories.push(directory);

  const files = createMemoryFiles(directory);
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
  const directory = await mkdtemp(join(tmpdir(), 'pi-memory-projects-'));

  directories.push(directory);

  const files = createMemoryFiles(directory);

  await files.update('projects', () => 'Never push the default branch.');
  await files.update('/work/turret', () => 'Tests run with bun.');
  await files.update('/home/turret', () => 'Deploys from main.');

  expect(await files.read('projects')).toBe('Never push the default branch.');
  expect(await files.read('/work/turret')).toBe('Tests run with bun.');
  expect(await files.read('/home/turret')).toBe('Deploys from main.');
  expect(await files.read('memory')).toBe('');
  expect(await readFile(join(directory, 'PROJECTS.md'), 'utf8')).toBe(
    'Never push the default branch.\n',
  );

  const kept = await readdir(join(directory, 'projects'));

  expect(kept).toHaveLength(2);
  expect(kept.every((name) => /^turret-[0-9a-f]{8}$/.test(name))).toBe(true);
  expect(files.path('/work/../etc')).toStartWith(join(directory, 'projects'));

  await expect(files.update('/work/turret', () => 'x'.repeat(2201))).rejects.toThrow(
    "turret's memory is limited to 2200 characters",
  );
  expect(() => files.path('elsewhere')).toThrow('No memory has that name.');
});
