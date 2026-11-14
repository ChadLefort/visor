import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { capture } from '@/server/processes/capture';
import { searchPath } from '@/server/setup/search-path';

const TIMEOUT_MS = 120_000;

/** The external tools speech runs, found on the path or where Homebrew and uv install them. */
export type Tools = { ffmpeg: string; whisper: string; piper: string };

export const findTools = (): Partial<Tools> => {
  const find = (name: string) => Bun.which(name, { PATH: searchPath() }) ?? undefined;

  return { ffmpeg: find('ffmpeg'), whisper: find('whisper-cli'), piper: find('piper') };
};

export const TOOL_HINTS = {
  ffmpeg: 'ffmpeg (brew install ffmpeg)',
  whisper: 'whisper-cli (brew install whisper-cpp)',
  piper: 'piper (uv tool install piper-tts)',
} as const;

/** Runs a tool to completion and returns what it printed, or throws its last error line. */
export const run = async (command: string[], input?: string, signal?: AbortSignal) => {
  const { code, stdout, stderr } = await capture(command, { input, signal, timeout: TIMEOUT_MS });

  if (code !== 0) throw new Error(stderr.trim().split('\n').at(-1) || `${command[0]} failed`);

  return stdout;
};

/** A scratch folder for one piece of work, removed once it's done. */
export const scratch = async <T>(work: (dir: string) => Promise<T>) => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-speech-'));

  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
