import type { Page } from '@playwright/test';
import { backendCaughtUp, expect, fakeBackend, test } from '@visor/testing/browser.fixture';

const TABS_PATH = '/api/browser-extension/tabs/chat:fixture';
const encoder = new TextEncoder();

type Tabs = { sourceOrigin: string | null }[];

// The conversation's event stream as the test drives it: what it says and when it drops.
const fixtureStream = () => {
  let current: ReadableStreamDefaultController<Uint8Array> | undefined;

  const write = (text: string) => current?.enqueue(encoder.encode(text));

  return {
    open: () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start: (controller) => {
            current = controller;
            // Reconnects quickly once the test drops it.
            write('retry: 100\n\n');
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
    notice: () => write('event: browser-extension-control\ndata: {"key":"chat:fixture"}\n\n'),
    drop: () => {
      current?.close();
      current = undefined;
    },
  };
};

type Fixture = {
  paths: string[];
  stream: ReturnType<typeof fixtureStream>;
  setTabs: (next: Tabs) => void;
};

const connectedTest = (
  name: string,
  initial: Tabs,
  run: (page: Page, fixture: Fixture) => Promise<void>,
) =>
  test(name, async ({ page, openFixture }) => {
    const paths: string[] = [];
    const stream = fixtureStream();
    let tabs = initial;

    await fakeBackend(page, (request) => {
      const path = decodeURIComponent(new URL(request.url).pathname);

      paths.push(path);

      if (path.endsWith('/events')) return stream.open();

      return Response.json({ tabs });
    });

    try {
      await openFixture(new URL('./ConnectedTab.fixture.tsx', import.meta.url));
      await expect.poll(() => paths.includes(TABS_PATH)).toBe(true);
      await run(page, {
        paths,
        stream,
        setTabs: (next) => {
          tabs = next;
        },
      });
    } finally {
      stream.drop();
    }
  });

test.use({ viewport: { width: 1280, height: 844 } });

const chip = (page: Page) => page.locator('.connected-tab');

const tabReads = (paths: string[]) => paths.filter((path) => path === TABS_PATH).length;

connectedTest(
  'shows the site beside the Chrome mark, and only the mark on a phone',
  [{ sourceOrigin: 'https://source.test' }],
  async (page) => {
    // Its visible text, which the phone layout hides.
    await expect(chip(page)).toHaveText('source.test', { useInnerText: true });
    await expect(chip(page)).toHaveAttribute(
      'aria-label',
      'An agent can control Chrome on source.test',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(chip(page)).toHaveText('', { useInnerText: true });
    await expect(chip(page)).toHaveAttribute(
      'aria-label',
      'An agent can control Chrome on source.test',
    );
  },
);

// Well inside the extension's five-second lease poll, so only a pushed event could explain it.
const PUSHED = { timeout: 2_000, useInnerText: true };

connectedTest(
  'appears and goes as the stream says, and reads again when it reconnects',
  [],
  async (page, { paths, stream, setTabs }) => {
    // Opening the stream reads once more, for anything that changed before it connected.
    await expect.poll(() => tabReads(paths)).toBeGreaterThanOrEqual(2);

    const reads = tabReads(paths);

    await backendCaughtUp(page);
    expect(tabReads(paths)).toBe(reads);
    await expect(chip(page)).toHaveCount(0);

    setTabs([{ sourceOrigin: 'https://source.test' }]);
    stream.notice();
    await expect(chip(page)).toHaveText('source.test', PUSHED);

    setTabs([]);
    stream.notice();
    await expect(chip(page)).toHaveCount(0, PUSHED);

    // A change missed while the stream was down shows once it's back.
    setTabs([{ sourceOrigin: 'https://source.test' }]);
    stream.drop();
    await expect(chip(page)).toHaveText('source.test', PUSHED);
  },
);
