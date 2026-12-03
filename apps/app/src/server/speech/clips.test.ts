import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createClips } from './clips';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

test('a saved clip can be replayed with its metadata and original audio', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-clips-'));

  directories.push(directory);

  const clips = createClips(directory);
  const clip = { id: 'a'.repeat(32), seconds: 2, waveform: 'abcd' };
  const audio = new Uint8Array([1, 2, 3]);

  expect(await clips.read(clip.id)).toBeUndefined();
  expect(clips.audio(clip.id)).toBeUndefined();
  await clips.save(clip, audio);
  expect(await clips.read(clip.id)).toEqual(clip);
  expect(await Bun.file(clips.audio(clip.id)!).bytes()).toEqual(audio);
  await expect(clips.read('../escape')).rejects.toThrow();
});
