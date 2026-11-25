import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { MAX_UPLOAD_BYTES, withFiles } from '@visor/shared/uploads';

import { createUploadRoutes } from './route';
import { createUploads, removeMessageUploads } from './uploads';

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

const open = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-uploads-'));

  folders.push(folder);

  // Laid out like a profile, whose files sit in its uploads folder.
  return createUploads(join(folder, 'uploads'));
};

const encoded = (text: string) => Buffer.from(text).toString('base64');

test('a file is kept under its own id with a plain name, and goes with its conversation', async () => {
  const uploads = await open();
  const saved = await uploads.save({ name: '../../etc/passwd', data: encoded('hello') });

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

test("a terminal's uploads sit apart, add up, and clear without touching a conversation's", async () => {
  const uploads = await open();
  const chat = await uploads.save({ name: 'notes.txt', data: encoded('hello') });

  await uploads.save({ name: 'photo-1.jpg', data: encoded('12345678'), terminal: true });
  await uploads.save({ name: 'video-1.mp4', data: encoded('123'), terminal: true });

  const routes = createUploadRoutes(uploads);

  expect(await (await routes.request('/uploads/terminal')).json()).toEqual({ files: 2, bytes: 11 });
  expect((await routes.request('/uploads/terminal/clear', { method: 'POST' })).status).toBe(200);
  expect(await uploads.terminalUsage()).toEqual({ files: 0, bytes: 0 });
  expect(uploads.file(chat.id)).toBe(chat.path);
});

test('an empty or oversized file is refused', async () => {
  const uploads = await open();

  await expect(uploads.save({ name: 'a', data: '' })).rejects.toThrow('25 MB');
  await expect(
    uploads.save({ name: 'a', data: Buffer.alloc(MAX_UPLOAD_BYTES + 1).toString('base64') }),
  ).rejects.toThrow('25 MB');
});

test('a PDF shows as itself, while a page is sandboxed so it never runs as the app', async () => {
  const uploads = await open();
  const pdf = await uploads.save({ name: 'report.pdf', data: encoded('%PDF-1.4') });
  const page = await uploads.save({ name: 'page.html', data: encoded('<script>1</script>') });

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
