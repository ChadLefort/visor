import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { withFiles } from '@visor/shared/composer/uploads';

import { createUploadRoutes } from './route';
import { createUploads, removeMessageUploads } from './uploads';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const open = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-uploads-'));

  directories.push(directory);

  return createUploads(join(directory, 'uploads'));
};

test('a file is kept under its own id with a plain name, and goes with its conversation', async () => {
  const uploads = await open();
  const saved = await uploads.save({ name: '../../etc/passwd', body: 'hello' });

  expect(saved.name).toBe('passwd');
  expect(saved.size).toBe(5);
  expect(saved.path).toBe(join(dirname(saved.path), 'passwd'));
  expect(await readFile(saved.path, 'utf8')).toBe('hello');
  expect(uploads.file(saved.id)).toBe(saved.path);
  expect(uploads.file('../x')).toBeUndefined();

  await removeMessageUploads(uploads, [
    { role: 'assistant', text: withFiles('', [saved]) },
    { role: 'user', text: withFiles('Here.', [saved]) },
  ]);
  expect(uploads.file(saved.id)).toBeUndefined();
});

test('a file can take the id its copy in a VM has, but never one that is taken', async () => {
  const uploads = await open();
  const saved = await uploads.save({ name: 'notes.txt', body: 'hello' });
  const other = await uploads.save({ name: 'other.txt', body: 'hi' });
  const copy = 'b'.repeat(32);

  expect(await uploads.rename(saved.id, other.id)).toBe(false);
  expect(await uploads.rename(saved.id, '../../elsewhere')).toBe(false);
  expect(await uploads.rename(saved.id, copy)).toBe(true);
  expect(uploads.file(saved.id)).toBeUndefined();
  expect(uploads.file(copy)).toEndWith(`${copy}/notes.txt`);
});

test("a terminal's uploads sit apart, add up, and clear without touching a conversation's", async () => {
  const uploads = await open();
  const chat = await uploads.save({ name: 'notes.txt', body: 'hello' });

  await uploads.save({ name: 'photo-1.jpg', body: '12345678', terminal: true });
  await uploads.save({ name: 'video-1.mp4', body: '123', terminal: true });

  const routes = createUploadRoutes(uploads);

  expect(await (await routes.request('/uploads/terminal')).json()).toEqual({ files: 2, bytes: 11 });
  expect((await routes.request('/uploads/terminal/clear', { method: 'POST' })).status).toBe(200);
  expect(await uploads.terminalUsage()).toEqual({ files: 0, bytes: 0 });
  expect(uploads.file(chat.id)).toBe(chat.path);
});

test('a file of any size streams in as the request body, and an empty one is refused', async () => {
  const uploads = await open();
  const routes = createUploadRoutes(uploads);
  const bytes = new Uint8Array(30 * 1024 * 1024).fill(7);

  const sent = await routes.request('/uploads?name=clip.mov&terminal=1', {
    method: 'POST',
    body: bytes,
  });

  const saved = (await sent.json()) as { id: string; size: number; path: string };

  expect(saved.size).toBe(bytes.length);
  expect(new Uint8Array(await Bun.file(saved.path).arrayBuffer())).toEqual(bytes);
  expect(await uploads.terminalUsage()).toEqual({ files: 1, bytes: bytes.length });

  await expect(uploads.save({ name: 'a', body: '' })).rejects.toThrow('That file is empty.');
});

test('a PDF shows as itself, while a page is sandboxed so it never runs as the app', async () => {
  const uploads = await open();
  const pdf = await uploads.save({ name: 'report.pdf', body: '%PDF-1.4' });
  const page = await uploads.save({ name: 'page.html', body: '<script>1</script>' });

  const routes = createUploadRoutes(uploads);
  const get = (id: string) => routes.request(`/uploads/${id}`);

  const shown = await get(pdf.id);
  const sandboxed = await get(page.id);

  expect(shown?.headers.get('content-type')).toBe('application/pdf');
  expect(shown?.headers.get('content-security-policy')).not.toContain('sandbox');
  expect(sandboxed?.headers.get('content-security-policy')).toStartWith('sandbox');

  const removed = await routes.request(`/uploads/${page.id}/remove`, { method: 'POST' });

  expect(removed?.status).toBe(200);
  expect((await get(page.id))?.status).toBe(404);
});
