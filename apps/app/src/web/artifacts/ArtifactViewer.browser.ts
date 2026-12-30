import type { Locator, Page } from '@playwright/test';
import type { ArtifactKind } from '@visor/shared/chats/artifacts';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { artifactResponse } from '~/server/workflow/artifacts';

const LONG_NOTES = [
  '# Redirect notes',
  '',
  'With no `next`, people go home.',
  '',
  ...Array.from(
    { length: 80 },
    (_, index) => `Paragraph ${index + 1} with enough lines to scroll.`,
  ),
].join('\n\n');

const ARTIFACTS: Record<string, { kind: ArtifactKind; title: string; content: string }> = {
  'redirect-page': {
    kind: 'html',
    title: 'Login redirect page',
    content:
      '<!doctype html><html><body><h1>Signed in, going to next</h1><p>Falls back to home.</p></body></html>',
  },
  'redirect-image': {
    kind: 'svg',
    title: 'Login redirect image',
    content:
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><text x="10" y="30">Go home</text></svg>',
  },
  'redirect-notes': {
    kind: 'markdown',
    title: 'Login redirect notes',
    content: LONG_NOTES,
  },
};

const openViewer = async (page: Page, openFixture: OpenFixture, search = '') => {
  await fakeBackend(page, (request) => {
    const id = /\/api\/tickets\/TEST-428\/artifacts\/([^/]+)$/.exec(
      new URL(request.url).pathname,
    )?.[1];

    const artifact = id ? ARTIFACTS[id] : undefined;

    return artifact ? artifactResponse(artifact) : undefined;
  });
  await openFixture(new URL('./ArtifactViewer.fixture.tsx', import.meta.url), { search });
};

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });

const frameFit = (page: Page) =>
  page.locator('.artifact-main').evaluate((main) => {
    const body = main.getBoundingClientRect();
    const toolbar = main.querySelector('.artifact-toolbar')?.getBoundingClientRect();
    const frame = main.querySelector('iframe')?.getBoundingClientRect();

    if (!toolbar || !frame) return 'no frame';

    return {
      left: Math.round(frame.left - body.left),
      right: Math.round(body.right - frame.right),
      top: Math.round(frame.top - toolbar.bottom),
      bottom: Math.round(innerHeight - frame.bottom),
      tall: frame.height > innerHeight / 2,
    };
  });

const fillsTheBody = (page: Page) =>
  expect.poll(() => frameFit(page)).toEqual({ left: 0, right: 0, top: 0, bottom: 0, tall: true });

const fillsTheWindow = (page: Page) =>
  expect
    .poll(() =>
      page
        .locator('.artifact-main')
        .evaluate((main) => main.getBoundingClientRect().width === window.innerWidth),
    )
    .toBe(true);

const showsPage = async (page: Page) => {
  const viewer = dialog(page, 'Login redirect page');

  await expect(
    viewer.frameLocator('iframe').getByRole('heading', { name: 'Signed in, going to next' }),
  ).toBeVisible();
  await fillsTheBody(page);
};

for (const [device, viewport] of [
  ['desktop', { width: 1280, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test.describe(device, () => {
    test.use({ viewport });

    test('one artifact fills the viewer, with no list', async ({ page, openFixture }) => {
      await openViewer(page, openFixture);
      await showsPage(page);
      await expect(page.getByRole('navigation', { name: 'Artifacts' })).toHaveCount(0);
      await fillsTheWindow(page);
    });

    test('with several, each shows beside the list or alone on a phone', async ({
      page,
      openFixture,
    }) => {
      await openViewer(page, openFixture, '?several');
      await showsPage(page);

      const list = page.getByRole('navigation', { name: 'Artifacts' });

      if (device === 'phone') {
        await expect(list).toHaveCount(0);
        await page.getByRole('button', { name: 'Show another artifact' }).click();
        await page.getByRole('menuitemradio', { name: 'Login redirect image' }).click();
        await expect(
          dialog(page, 'Login redirect image').frameLocator('iframe').getByText('Go home'),
        ).toBeVisible();

        return;
      }

      await list.getByRole('option', { name: 'Login redirect image' }).click();
      await expect(
        dialog(page, 'Login redirect image').frameLocator('iframe').getByText('Go home'),
      ).toBeVisible();
      await fillsTheBody(page);

      await list.getByRole('option', { name: 'Login redirect notes' }).click();
      await expect(
        dialog(page, 'Login redirect notes').getByRole('heading', { name: 'Redirect notes' }),
      ).toBeVisible();
    });
  });
}

const opacity = (region: Locator) =>
  region.evaluate((element) => {
    let value = 1;

    for (let node: Element | null = element; node; node = node.parentElement) {
      value *= Number(getComputedStyle(node).opacity);
    }

    return value;
  });

test('scrolls a markdown artifact, dims sibling panes, and folds the list with Vim keys', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await openViewer(page, openFixture, '?several&initial=markdown');
  await page.evaluate('window.setVimMode(true)');

  const viewer = dialog(page, 'Login redirect notes');
  const documentPane = viewer.locator('.artifact-document');
  const toolbar = viewer.locator('.artifact-toolbar');
  const list = page.getByRole('navigation', { name: 'Artifacts' });

  await expect(viewer.getByRole('heading', { name: 'Redirect notes', exact: true })).toBeVisible();
  await expect(documentPane).toBeFocused();

  const scrollTop = () => documentPane.evaluate((element) => Math.round(element.scrollTop));

  const maxScroll = () =>
    documentPane.evaluate((element) => Math.round(element.scrollHeight - element.clientHeight));

  expect(await maxScroll()).toBeGreaterThan(400);

  await page.keyboard.press('j');
  await expect.poll(scrollTop).toBeGreaterThan(0);

  const afterDown = await scrollTop();

  await page.keyboard.press('k');
  await expect.poll(scrollTop).toBeLessThan(afterDown);

  await page.keyboard.press('Shift+G');
  await expect.poll(scrollTop).toBeGreaterThan((await maxScroll()) - 4);

  await page.keyboard.press('g');
  await page.keyboard.press('g');
  await expect.poll(scrollTop).toBe(0);

  await page.keyboard.press('Control+d');
  await expect.poll(scrollTop).toBeGreaterThan(100);

  const afterHalf = await scrollTop();

  await page.keyboard.press('Control+u');
  await expect.poll(scrollTop).toBeLessThan(afterHalf);

  await page.keyboard.press('Control+k');
  await expect(toolbar.locator(':focus')).toHaveCount(1);
  await expect(page.locator('html[data-vim-dimmed]')).toHaveCount(1);
  await expect(toolbar).toHaveAttribute('data-vim-landed');
  expect(await opacity(toolbar)).toBe(1);
  await expect.poll(() => opacity(documentPane)).toBeLessThan(0.75);
  await expect.poll(() => opacity(list)).toBeLessThan(0.75);

  await page.keyboard.press('l');
  await expect(page.locator('html[data-vim-dimmed]')).toHaveCount(0);
  await expect.poll(() => opacity(documentPane)).toBe(1);

  await page.keyboard.press('Control+j');
  await expect(documentPane).toBeFocused();
  await expect(documentPane).toHaveAttribute('data-vim-landed');
  expect(await opacity(documentPane)).toBe(1);
  await expect.poll(() => opacity(toolbar)).toBeLessThan(0.75);
  await expect.poll(() => opacity(list)).toBeLessThan(0.75);

  await page.keyboard.press('Control+h');
  await expect(list.locator(':focus')).toHaveCount(1);
  await expect(list).toHaveAttribute('data-vim-landed');
  expect(await opacity(list)).toBe(1);
  await expect.poll(() => opacity(documentPane)).toBeLessThan(0.75);

  await page.keyboard.press('k');
  await expect(list.getByRole('option', { name: 'Login redirect image' })).toBeFocused();
  await page.keyboard.press('j');
  await expect(list.getByRole('option', { name: 'Login redirect notes' })).toBeFocused();

  await page.keyboard.press('Control+l');
  await expect(documentPane).toBeFocused();

  await page.keyboard.press('Space');
  await page.keyboard.press('e');
  await expect(list).toHaveCount(0);
  await fillsTheWindow(page);

  await page.keyboard.press('Space');
  await page.keyboard.press('e');
  await expect(list).toBeVisible();
});

test('keeps the artifact title and metadata inline on desktop with hover tooltips', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await openViewer(page, openFixture, '?several&initial=markdown');

  const heading = page.locator('.artifact-heading');
  const title = heading.locator('h2');
  const meta = heading.locator('span');

  await expect(title).toHaveAttribute('title', 'Login redirect notes');
  await expect(meta).toHaveAttribute('title', /^Document · /);

  const boxes = await heading.evaluate((node) => {
    const h2 = node.querySelector('h2')!.getBoundingClientRect();
    const span = node.querySelector('span')!.getBoundingClientRect();

    return {
      titleRight: h2.right,
      titleBottom: h2.bottom,
      metaLeft: span.left,
      metaBottom: span.bottom,
      barHeight: node.closest('.artifact-toolbar')!.getBoundingClientRect().height,
    };
  });

  expect(boxes.titleRight).toBeLessThan(boxes.metaLeft);
  expect(Math.abs(boxes.titleBottom - boxes.metaBottom)).toBeLessThan(6);
  expect(boxes.barHeight).toBeLessThanOrEqual(56);
});
