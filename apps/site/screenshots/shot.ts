import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';

import type { Page } from 'playwright';

import type { FrameShots } from './frame';

/** Must match DEMO_NOW in apps/app/src/demo/clock.ts. */
export const DEMO_NOW = '2036-03-03T09:30:00Z';

export type Demo = {
  origin: string;
  repository: string;
  stop: () => Promise<void>;
  frame?: FrameShots;
};

export type Shot = {
  name: string;
  demo: 'seeded' | 'fresh' | 'site' | 'frame';
  screen?: 'frame';
  usesFrame?: boolean;
  now?: string;
  file?: string;
  path: (demo: Demo) => string;
  prepare?: (page: Page, demo: Demo) => Promise<void>;
  /**
   * GitHub and Jira fixtures and connection codes are stamped with the real time, so their pages
   * keep the real clock; the rest freeze at the demo's instant, where its calendar and todos are.
   */
  realClock?: boolean;
};

// oxlint-disable-next-line visor/comments -- a child blocks once its stdout pipe fills
// Reads on after the line it finds, so the server never blocks on a full pipe.
export const readLine = (stream: ReadableStream<Uint8Array>, pattern: RegExp) => {
  const found = Promise.withResolvers<RegExpExecArray>();
  const seen: string[] = [];
  let matched = false;

  void (async () => {
    const lines = createInterface({ input: Readable.from(stream), crlfDelay: Infinity });

    for await (const line of lines) {
      if (matched) continue;

      const match = pattern.exec(line);

      if (match) {
        matched = true;
        found.resolve(match);
      } else {
        seen.push(line);
      }
    }

    found.reject(new Error(`The server stopped before it served:\n${seen.join('\n')}`));
  })().catch(found.reject);

  return found.promise;
};

export const visible = (page: Page, text: string | RegExp) =>
  page.getByText(text).first().waitFor({ state: 'visible' });
