import type { Page } from '@playwright/test';
import type { CodeChanges } from '@visor/shared/code/code';
import { expect, fakeBackend, test as base } from '@visor/testing/browser/browser.fixture';

export const PATH = 'src/app.ts';

export const OTHER = 'src/other.ts';

export const ORIGINAL = [
  'const first = 1;',
  'const second = 2;',
  'const third = 3;',
  'const fourth = 4;',
  'const fifth = 5;',
  'const sixth = 6;',
  'const seventh = 7;',
  '',
].join('\n');

export const ONLY_SECOND = ORIGINAL.replace('second = 2', 'second = 22');

export const ONLY_FOURTH = ORIGINAL.replace('fourth = 4', 'fourth = 44');

export const AGENT = ONLY_SECOND.replace('fourth = 4', 'fourth = 44');

type Save = { path: string; text: string; revision?: string; format?: boolean };

const encoder = new TextEncoder();

const fakeDisk = () => {
  const files = new Map([
    [PATH, { text: ORIGINAL, revision: 1 }],
    [OTHER, { text: 'other\n', revision: 1 }],
  ]);

  const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const saves: Save[] = [];
  const counts = { streams: 0, revisions: 1, trees: 0 };

  const options: { reformat: (text: string) => string; held?: Promise<void> } = {
    reformat: (text) => text,
  };

  const tell = (changes: Partial<CodeChanges>) => {
    const event = `event: change\ndata: ${JSON.stringify({ changed: [], removed: [], ...changes })}\n\n`;

    for (const stream of streams) stream.enqueue(encoder.encode(event));
  };

  const write = (path: string, text: string) => {
    counts.revisions += 1;
    files.set(path, { text, revision: counts.revisions });
  };

  const body = (path: string) => {
    const file = files.get(path);

    return file && { path, size: file.text.length, text: file.text, revision: `r${file.revision}` };
  };

  const save = async (request: Request) => {
    const saved = (await request.json()) as Save;

    saves.push(saved);
    await options.held;

    const current = body(saved.path);

    if (!current) return Response.json({ error: 'Not listed.' }, { status: 400 });

    if (saved.revision && saved.revision !== current.revision) {
      return Response.json({ error: 'This file changed on disk.' }, { status: 409 });
    }

    write(saved.path, saved.format ? options.reformat(saved.text) : saved.text);
    tell({ changed: [saved.path] });

    return Response.json(body(saved.path));
  };

  const stream = () => {
    counts.streams += 1;

    let held: ReadableStreamDefaultController<Uint8Array> | undefined;

    return new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          held = controller;
          streams.add(controller);
          controller.enqueue(encoder.encode('event: ping\ndata:\n\n'));
        },
        cancel: () => {
          if (held) streams.delete(held);
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    );
  };

  const read = (url: URL) => {
    const found = body(url.searchParams.get('path') ?? '');

    return found ? Response.json(found) : Response.json({ error: 'Not listed.' }, { status: 400 });
  };

  const create = async (request: Request) => {
    const { path } = (await request.json()) as { path: string };

    write(path, '');

    return Response.json(body(path));
  };

  const handleRequest = (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/code/changes') return stream();

    if (url.pathname === '/api/code/file') {
      return request.method === 'POST' ? save(request) : read(url);
    }

    if (url.pathname === '/api/code/new') return create(request);

    if (url.pathname === '/api/code/head') return Response.json({ unavailable: 'Not in HEAD' });

    if (url.pathname === '/api/code/tree') {
      counts.trees += 1;

      return Response.json({
        files: [...files.keys()].map((path) => ({ path })),
        truncated: false,
      });
    }

    return undefined;
  };

  return {
    handleRequest,
    saves,
    counts,
    options,
    tell,
    text: (path = PATH) => files.get(path)?.text,
    agentWrites: (text: string, path = PATH) => {
      write(path, text);
      tell({ changed: [path] });
    },
    agentWritesUnheard: (text: string, path = PATH) => write(path, text),
    agentDeletes: (path = PATH) => {
      files.delete(path);
      tell({ removed: [path] });
    },
  };
};

export type ReviewDisk = ReturnType<typeof fakeDisk>;

// The old texts the review baselines' IndexedDB store keeps, or none before the page has made it.
// It's only opened once it's there, since opening it first would make it without its store.
export const storedBaselines = (page: Page) =>
  page.evaluate(async () => {
    const made = await indexedDB.databases();

    if (!made.some(({ name }) => name === 'visor-file-baselines')) return [];

    return new Promise<string[]>((resolve, reject) => {
      const open = indexedDB.open('visor-file-baselines');

      open.onerror = () => reject(open.error ?? new Error('Failed to open baseline store'));
      open.onsuccess = () => {
        const database = open.result;
        const all = database.transaction('baselines', 'readonly').objectStore('baselines').getAll();

        all.onsuccess = () => {
          database.close();
          resolve((all.result as { text: string }[]).map((entry) => entry.text));
        };
        all.onerror = () => {
          database.close();
          reject(all.error ?? new Error('Failed to read baselines'));
        };
      };
    });
  });

export const test = base.extend<{
  openReview: (search?: string, entry?: URL) => Promise<ReviewDisk>;
}>({
  openReview: async ({ page, openFixture }, use) => {
    await use(async (search = '', entry = new URL('./FileReview.fixture.tsx', import.meta.url)) => {
      const disk = fakeDisk();

      await fakeBackend(page, disk.handleRequest);
      await openFixture(entry, { search });
      await page.locator('.cm-content').focus();
      await expect(page.locator('.cm-content')).toBeFocused();
      await expect.poll(() => disk.counts.streams).toBeGreaterThan(0);
      await expect.poll(() => storedBaselines(page)).toEqual([ORIGINAL]);

      return disk;
    });
  },
});

export { expect };

export const bar = (page: Page) => page.locator('.file-review-bar');

export const olds = (page: Page) => page.locator('.file-review-old');

export const marked = (page: Page) => page.locator('.cm-review-line');

export const actions = (page: Page) => page.locator('.file-review-actions');

export const agentEdits = async (page: Page, disk: ReviewDisk) => {
  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(actions(page)).toHaveCount(2);
};

export const button = (page: Page, label: string) =>
  page.locator('.file-editor').getByRole('button', { name: label, exact: true });

export const doc = (page: Page) => page.evaluate('window.documentText()');
