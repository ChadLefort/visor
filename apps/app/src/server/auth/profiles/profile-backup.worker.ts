// Runs the profile copy off the main thread, so the profile lock keeps refreshing while it runs.
import { Database } from 'bun:sqlite';

declare const self: Worker;

export type BackupRequest = { source: string; destination: string };

export type BackupAnswer = { ok: true } | { ok: false; error: string };

self.onmessage = ({ data }: MessageEvent<BackupRequest>) => {
  try {
    const source = new Database(data.source, { readonly: true, strict: true });

    try {
      source.query('VACUUM main INTO ?').run(data.destination);
    } finally {
      source.close(true);
    }

    self.postMessage({ ok: true } satisfies BackupAnswer);
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    } satisfies BackupAnswer);
  }
};
