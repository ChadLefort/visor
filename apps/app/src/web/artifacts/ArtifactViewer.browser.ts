import type { Page } from '@playwright/test';
import type { ArtifactKind } from '@visor/shared/artifacts';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { artifactResponse } from '@/server/workflow/artifacts';

// The viewer shows the open artifact's content, not only its toolbar: a page or picture fills the
// space under the toolbar in its sandboxed frame, as the server sends it, with one artifact or
// several listed beside it, on a desktop and a phone.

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
    content: '# Redirect notes\n\nWith no `next`, people go home.',
  },
};

const openViewer = async (page: Page, openFixture: OpenFixture, search = '') => {
  await fakeBackend(page, (request) => {
    const id = /\/api\/tickets\/TEST-428\/artifacts\/([^/]+)$/.exec(
      new URL(request.url).pathname,
    )?.[1];

    const artifact = id ? ARTIFACTS[id] : undefined;

    return artifact ? artifactResponse(artifact, []) : undefined;
  });
  await openFixture(new URL('./ArtifactViewer.fixture.tsx', import.meta.url), { search });
};

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });

// How far the frame is from filling the viewer's body, under the toolbar to the bottom and side to
// side, in whole pixels, and how tall it is.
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
] as const)
  test.describe(device, () => {
    test.use({ viewport });

    test('one artifact fills the viewer, with no list', async ({ page, openFixture }) => {
      await openViewer(page, openFixture);
      await showsPage(page);
      await expect(page.getByRole('navigation', { name: 'Artifacts' })).toHaveCount(0);
    });

    test('with several, each shows beside the list or alone on a phone', async ({
      page,
      openFixture,
    }) => {
      await openViewer(page, openFixture, '?several');
      await showsPage(page);

      const list = page.getByRole('navigation', { name: 'Artifacts' });

      // A phone has no room for the list; the conversation's cards open the others.
      if (device === 'phone') {
        await expect(list).toBeHidden();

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
