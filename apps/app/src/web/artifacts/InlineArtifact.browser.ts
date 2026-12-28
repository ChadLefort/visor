import type { Page } from '@playwright/test';
import { autoTheme, channels } from '@visor/shared/appearance/themes';
import { INLINE_ARTIFACT, MERMAID_SCRIPT_PATH } from '@visor/shared/chats/artifacts';
import type { ArtifactKind } from '@visor/shared/chats/artifacts';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { artifactResponse, mermaidScriptResponse } from '~/server/workflow/artifacts';

const block = (height: number) => `<div class="block" style="height:${height}px">Block</div>`;

const PAGES: Record<string, { kind: ArtifactKind; content: string }> = {
  rows: {
    kind: 'html',
    content: `<!doctype html><body style="margin:0"><button style="display:block;height:40px">Add</button>
      <script>document.querySelector('button').onclick = () => document.body.insertAdjacentHTML('beforeend', '${block(30)}')</script>`,
  },
  fragment: { kind: 'html', content: `<div style="margin:-8px">${block(60)}</div>` },
  'window-tall': {
    kind: 'html',
    content: `<!doctype html><style>main{min-height:100vh}</style><main>${block(300)}</main>`,
  },
  long: { kind: 'html', content: `<!doctype html>${block(2000)}` },
  diagram: {
    kind: 'mermaid',
    content: `flowchart TD\n${Array.from({ length: 12 }, (_, step) => `  S${step}[Step ${step}] --> S${step + 1}[Step ${step + 1}]`).join('\n')}`,
  },
  floating: {
    kind: 'html',
    content: `<!doctype html><body style="margin:0"><header style="height:60px">Usage</header><div style="position:absolute;top:60px;height:260px">Chart</div>`,
  },
  'full-height': {
    kind: 'html',
    content: `<!doctype html><style>html,body{height:100%;margin:0}</style><button style="display:block;height:40px">Add</button>
      <script>document.querySelector('button').onclick = () => document.body.insertAdjacentHTML('beforeend', '${block(400)}')</script>`,
  },
  'own-names': {
    kind: 'html',
    content: `<!doctype html><body style="margin:0"><script>let parent = [0, 1]; var innerHeight = 5;</script>${block(500)}`,
  },
  rewritten: {
    kind: 'html',
    content: `<!doctype html><body><script>onload = () => { document.body.innerHTML = '${block(900)}'; }</script></body><!-- never closed`,
  },
  wide: {
    kind: 'html',
    content: `<!doctype html><body style="margin:0"><div style="width:1500px;height:80px">Wide</div>`,
  },
  'bare-image': {
    kind: 'svg',
    content:
      '<svg viewBox="0 0 600 300" width="600" height="300"><rect width="600" height="300"/></svg>',
  },
  'short-diagram': { kind: 'mermaid', content: 'flowchart LR\n  A[Upload] --> B[Queue]' },
  'broken-diagram': { kind: 'mermaid', content: 'flowchart TD\n  Start --' },
  image: {
    kind: 'svg',
    content:
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="1200" height="600"/></svg>',
  },
};

const REFUSED = 'That isn’t shown from a VM yet.';

const requested = (page: Page) => {
  const asked: { version: string | null; inline: boolean }[] = [];

  page.on('request', (request) => {
    const url = new URL(request.url());

    if (request.resourceType() === 'document' && url.pathname.startsWith('/api/')) {
      asked.push({
        version: url.searchParams.get('version'),
        inline: url.searchParams.has('inline'),
      });
    }
  });

  return asked;
};

const open = async (page: Page, openFixture: OpenFixture, id: string, search = '') => {
  await fakeBackend(page, (request) => {
    const url = new URL(request.url);

    if (url.pathname === MERMAID_SCRIPT_PATH) return mermaidScriptResponse();

    if (url.pathname.endsWith('/artifacts/missing')) {
      return Response.json({ error: REFUSED }, { status: 503 });
    }

    const asked = /\/api\/tickets\/TEST-428\/artifacts\/([^/]+)$/.exec(url.pathname)?.[1];
    const found = asked ? PAGES[asked.replace(/-\d+$/, '')] : undefined;

    return found
      ? artifactResponse(
          { ...found, title: 'Chamber usage' },
          { inline: url.searchParams.has('inline') },
        )
      : undefined;
  });
  await openFixture(new URL('./InlineArtifact.fixture.tsx', import.meta.url), {
    search: `?id=${id}&kind=${PAGES[id]?.kind ?? 'html'}${search}`,
  });
};

const frame = (page: Page) => page.locator('iframe[title="Chamber usage"]');

const height = async (page: Page) => Math.round((await frame(page).boundingBox())?.height ?? 0);

test('a page is as tall as its content, and follows it as it grows by the same step', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, 'rows');
  await expect.poll(() => height(page)).toBe(40);

  const add = page.frameLocator('iframe').getByRole('button', { name: 'Add' });

  for (const grown of [70, 100, 130]) {
    await add.click();
    await expect.poll(() => height(page)).toBe(grown);
  }
});

test('a page without a doctype still shrinks to its content', async ({ page, openFixture }) => {
  await open(page, openFixture, 'fragment');
  await expect.poll(() => height(page)).toBe(60);
});

const settlesAt = async (page: Page, settled: number) => {
  await expect.poll(() => height(page)).toBe(settled);

  const seen = await frame(page).evaluate(async (element) => {
    const heights = new Set<number>();
    const until = performance.now() + 400;

    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      heights.add(Math.round(element.getBoundingClientRect().height));
    }

    return [...heights];
  });

  expect(seen).toEqual([settled]);
};

const SIZES = [
  ['with a chart that floats below its header', 'floating', 320],
  ["whose script takes the names Visor's uses", 'own-names', 500],
  ['that is an SVG without its namespace', 'bare-image', 299],
] as const;

for (const [name, id, tall] of SIZES) {
  test(`a page ${name} settles at its height`, async ({ page, openFixture }) => {
    await open(page, openFixture, id);
    await settlesAt(page, tall);
  });
}

test('a page that fills its window still grows with what is added', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, 'full-height');
  await settlesAt(page, 40);
  await page.frameLocator('iframe').getByRole('button', { name: 'Add' }).click();
  await settlesAt(page, 440);
});

test('a page that replaces its body, with markup left open, is still measured', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, 'rewritten');
  await expect(page.getByText('See the rest')).toBeVisible();
  await expect(page.frameLocator('iframe').locator('html')).toHaveCSS('overflow-y', 'hidden');
});

test('a page wider than the chat scrolls sideways, and says there is more', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, 'wide');
  await settlesAt(page, 80);
  await expect(page.getByRole('button', { name: 'See the rest of Chamber usage' })).toBeVisible();
  await expect(page.frameLocator('iframe').locator('html')).toHaveCSS('overflow-x', 'auto');
});

test('a page is as tall the next time the chat opens', async ({ page, openFixture }) => {
  await open(page, openFixture, 'window-tall');
  await settlesAt(page, 332);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('visor:artifacts:inline-heights')))
    .toContain('332');
  await page.reload();
  await settlesAt(page, 332);
});

test('Escape and a scroll up leave the page for the chat', async ({ page, openFixture }) => {
  await open(page, openFixture, 'rows');

  const chat = page.getByRole('main', { name: 'Conversation messages' });
  const add = page.frameLocator('iframe').getByRole('button', { name: 'Add' });

  await add.click();
  await page.keyboard.press('Escape');
  await expect(chat).toBeFocused();

  const pulled = chat.evaluate(
    (element) =>
      new Promise<number>((heard) => {
        element.addEventListener(
          'wheel',
          (event) => heard(event instanceof WheelEvent ? event.deltaY : 0),
          { once: true },
        );
      }),
  );

  await add.hover();
  await page.mouse.wheel(-60, -20);
  await page.mouse.wheel(0, -40);
  expect(await pulled).toBe(-40);
});

test("a page can't open windows in the desktop app, which gives them all to the browser", async ({
  page,
  openFixture,
}) => {
  await page.addInitScript(() => Object.assign(window, { visorDesktop: {} }));
  await open(page, openFixture, 'rows');
  await expect(frame(page)).not.toHaveAttribute('sandbox', /allow-popups/);
});

test('a page just out of view is ready before it is scrolled to', async ({ page, openFixture }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await open(page, openFixture, 'long', '&count=3');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('visor:artifacts:inline-heights')))
    .toMatch(/long-1.*long-2|long-2.*long-1/);
  await page.reload();
  await expect(page.locator('figure').nth(1).locator('iframe[data-shown]')).toHaveCount(1);
  await expect(page.locator('figure').nth(1)).not.toBeInViewport();
  await expect(page.locator('figure').nth(2).locator('iframe')).toHaveCount(0);
});

test('only the last few pages scrolled away stay open', async ({ page, openFixture }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await open(page, openFixture, 'long', '&count=9');
  await expect(frame(page).first()).toBeVisible();

  for (const figure of await page.locator('figure').all()) {
    await figure.scrollIntoViewIfNeeded();
    await expect(figure.locator('iframe[data-shown]')).toBeVisible();
  }

  await expect(page.locator('figure').first().locator('iframe')).toHaveCount(0);
  expect(await frame(page).count()).toBeLessThan(8);
  await page.locator('figure').first().scrollIntoViewIfNeeded();
  await expect(page.locator('figure').first().locator('iframe[data-shown]')).toBeVisible();
});

test('a version that is gone reads as deleted', async ({ page, openFixture }) => {
  await open(page, openFixture, 'rows', '&version=3');
  await expect(page.getByRole('button', { name: 'Chamber usage (deleted)' })).toBeDisabled();
});

test('a short diagram takes only its own height, and follows the system into the dark', async ({
  page,
  openFixture,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page, openFixture, 'short-diagram');

  const box = page.frameLocator('iframe').locator('.node rect').first();
  const fill = () => box.evaluate((element) => getComputedStyle(element).fill);

  await expect(box).toBeVisible();
  await expect.poll(() => height(page)).toBeLessThan(INLINE_ARTIFACT.startHeight);

  const light = await fill();

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(fill).not.toBe(light);
});

test("a page as tall as its window plus a margin doesn't grow without end", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, 'window-tall');

  const settled = 332;

  await expect.poll(() => height(page)).toBe(settled);

  const inner = page.frameLocator('iframe').locator('html');

  await expect.poll(() => inner.evaluate(() => innerHeight)).toBe(settled);
  await inner.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(done));
      }),
  );
  expect(await height(page)).toBe(settled);
});

test('a long page is cut off, and opens in full at the version shown', async ({
  page,
  openFixture,
}) => {
  const asked = requested(page);

  await open(page, openFixture, 'long');
  await expect.poll(() => height(page)).toBe(INLINE_ARTIFACT.maxHeight);
  await expect(page.getByText('See the rest')).toBeVisible();
  await page.getByRole('button', { name: 'See the rest of Chamber usage' }).click();
  await expect(page.getByRole('dialog', { name: 'Chamber usage' }).locator('iframe')).toBeVisible();
  await expect
    .poll(() => asked)
    .toEqual([
      { version: '1', inline: true },
      { version: '1', inline: false },
    ]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`a tall diagram shows whole, in the ${scheme} theme`, async ({ page, openFixture }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, openFixture, 'diagram');

    const inner = page.frameLocator('iframe');

    await expect(inner.getByText('Step 12', { exact: true })).toBeVisible();
    await expect.poll(() => height(page)).toBe(INLINE_ARTIFACT.maxHeight);
    await expect(page.getByText('See the rest')).toHaveCount(0);
    await expect(inner.locator('body')).toHaveCSS(
      'background-color',
      `rgb(${channels(autoTheme(scheme).palette.bg).join(', ')})`,
    );
  });
}

test('a diagram Mermaid cannot draw shows its source, and why', async ({ page, openFixture }) => {
  await open(page, openFixture, 'broken-diagram');

  const inner = page.frameLocator('iframe');

  await expect(inner.getByText("Visor couldn't draw this diagram: Error at line 2")).toBeVisible();
  await expect(inner.getByText('Start --')).toBeVisible();
});

test('an image wider than the chat keeps its shape', async ({ page, openFixture }) => {
  await open(page, openFixture, 'image');
  await expect.poll(() => height(page)).toBe(299);
});

test('a page the server refuses says so and can be tried again', async ({ page, openFixture }) => {
  await open(page, openFixture, 'missing');
  await expect(page.getByText(REFUSED)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('a page that froze the app last time waits to be run again', async ({ page, openFixture }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;

    sessionStorage.setItem('seeded', 'yes');
    localStorage.setItem(
      'visor:artifacts:starting',
      JSON.stringify({
        state: {
          seen: {
            '/api/tickets/TEST-428/artifacts/rows?version=1&inline=1': Date.now() - 10_000,
          },
        },
        version: 1,
      }),
    );
  });
  await open(page, openFixture, 'rows');
  await expect(page.getByText('This page stopped responding')).toBeVisible();
  await expect(frame(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => height(page)).toBe(40);
  await page.reload();
  await expect.poll(() => height(page)).toBe(40);
});

test('a page that is starting in another tab runs here too', async ({ page, openFixture }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'visor:artifacts:starting',
      JSON.stringify({
        state: {
          seen: { '/api/tickets/TEST-428/artifacts/rows?version=1&inline=1': Date.now() },
        },
        version: 1,
      }),
    );
  });
  await open(page, openFixture, 'rows');
  await expect.poll(() => height(page)).toBe(40);
});
