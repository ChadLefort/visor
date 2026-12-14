import type { Page } from '@playwright/test';
import { expect, test as base } from '@visor/testing/browser/browser.fixture';

const studioInstance = () => {
  const pages: string[] = [];
  let home = '';

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      pages.push(new URL(request.url).pathname);

      const back = JSON.stringify({ type: 'visor:switch-instance', url: home, next: '/chat/mac' });

      return new Response(
        `<!doctype html><title>Studio</title><h1>Studio's chat</h1>
<button onclick='parent.postMessage(${back}, "*")'>from Mac</button>
<script>parent.postMessage({ type: "visor:ask-frame-insets" }, "*")</script>`,
        { headers: { 'Content-Type': 'text/html' } },
      );
    },
  });

  return {
    pages,
    origin: server.url.origin,
    comeBackTo: (origin: string) => {
      home = origin;
    },
    stop: () => server.stop(true),
  };
};

type Studio = ReturnType<typeof studioInstance>;

const test = base.extend<{ studio: Studio; popups: string[] }>({
  studio: async ({}, use) => {
    const studio = studioInstance();

    await use(studio);
    await studio.stop();
  },
  popups: async ({ page }, use) => {
    const popups: string[] = [];

    page.context().on('page', (popup) => popups.push(popup.url()));
    await use(popups);
  },
});

type Watched = { loadMark: boolean; splashes: number; blanks: number };

const watch = (page: Page) =>
  page.evaluate(() => {
    const seen = window as unknown as Watched;

    seen.loadMark = true;
    seen.splashes = 0;
    seen.blanks = 0;

    const look = () => {
      if (document.querySelector('.startup-mark, .launch-intro')) seen.splashes += 1;

      if (
        !document.querySelector('.instance-frame[data-visible]') &&
        !document.querySelector('main')?.textContent?.includes('Studio picks')
      ) {
        seen.blanks += 1;
      }

      requestAnimationFrame(look);
    };

    look();
  });

const watched = (page: Page) =>
  page.evaluate(() => {
    const { loadMark, splashes, blanks } = window as unknown as Partial<Watched>;

    return { sameDocument: loadMark === true, splashes, blanks };
  });

const open = async (
  page: Page,
  openFixture: (entry: URL, options: { search: string }) => Promise<void>,
  studio: Studio,
  extra = '',
) => {
  await openFixture(new URL('./InstanceLinks.fixture.tsx', import.meta.url), {
    search: `?remote=${encodeURIComponent(studio.origin)}${extra}`,
  });
  studio.comeBackTo(new URL(page.url()).origin);
  await watch(page);
};

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true });

  for (const [where, search] of [
    ['the installed app', '&installed=1'],
    ['a browser tab', ''],
  ] as const) {
    test(`in ${where}, a report's link to another instance opens it in the frame every time, and back comes in place`, async ({
      page,
      openFixture,
      studio,
      popups,
    }) => {
      await open(page, openFixture, studio, search);

      const link = page.getByRole('link', { name: 'Open it on Studio' });
      const frame = page.locator('.instance-frame iframe');
      const wrapper = page.locator('.instance-frame');
      const framed = page.frameLocator('.instance-frame iframe');

      await expect(link).toHaveAttribute('href', `${studio.origin}/chat/chat-bags`);

      for (const round of [1, 2]) {
        await link.click();
        await expect(frame).toHaveJSProperty('src', `${studio.origin}/chat/chat-bags`);
        await expect(frame).toHaveAttribute('data-loaded', 'true');
        await expect(wrapper).toHaveAttribute('data-visible');
        await expect(framed.getByRole('heading')).toHaveText("Studio's chat");
        expect(studio.pages.filter((path) => path === '/chat/chat-bags')).toHaveLength(round);

        await framed.getByRole('button', { name: 'from Mac' }).click();
        await expect(wrapper).not.toHaveAttribute('data-visible');
        await expect(page.getByText('At /chat/mac')).toBeVisible();
      }

      expect(popups).toEqual([]);
      expect(await watched(page)).toEqual({ sameDocument: true, splashes: 0, blanks: 0 });
    });
  }
});

test("the desktop window switches to the link's instance, and another site still opens beside it", async ({
  page,
  openFixture,
  studio,
  popups,
}) => {
  await open(page, openFixture, studio, '&desktop=1');
  await page.getByRole('link', { name: 'Open it on Studio' }).click();
  await expect(page.locator('output')).toHaveText(`${studio.origin}/chat/chat-bags`);
  expect(popups).toEqual([]);
  await expect(page.getByRole('link', { name: "The bag's maker" })).toHaveAttribute(
    'target',
    '_blank',
  );
  expect(await watched(page)).toEqual({ sameDocument: true, splashes: 0, blanks: 0 });
});
