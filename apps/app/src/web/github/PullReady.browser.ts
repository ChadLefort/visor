import type { Page } from '@playwright/test';
import type { GithubPullDetail } from '@visor/shared/github';
import {
  expect,
  fakeBackend,
  type OpenFixture,
  sheetSettled,
  test,
} from '@visor/testing/browser.fixture';

// The draft, merge, ordering and unavailable flows are in PullReady.test.tsx. Chrome keeps how the
// menu and sidebar button fit, the phone sheets driven by touch, where keyboard focus lands in the
// menu, and what a tap shows while GitHub is still working.
const detail = (): GithubPullDetail => ({
  pull: {
    repository: 'fixture/ready',
    number: 1,
    title: 'Ready fixture',
    url: 'https://github.com/fixture/ready/pull/1',
    author: 'fixture',
    draft: true,
    state: 'open',
    branch: 'ready',
    base: 'main',
    additions: 0,
    deletions: 0,
    review: 'none',
    mergeable: 'unknown',
    checks: 'none',
    labels: [],
    updatedAt: '2026-10-30T12:00:00Z',
    stage: 'new',
    statusLabel: 'Draft',
  },
  merge: {
    methods: ['SQUASH'],
    preferred: 'SQUASH',
    status: 'draft',
    bypass: false,
    head: 'a'.repeat(40),
  },
  reviewers: [],
  viewer: 'fixture',
  editable: true,
  labelable: false,
  checks: [],
  comments: [],
  threads: [],
  body: 'Local fixture only.',
});

const STATUS = 'button[aria-label="Status: Draft. Change status"]';
const OPEN_STATUS = 'button[aria-label="Status: Open. Change status"]';
const SIDEBAR = '.page-aside .button';
const READY_ITEM = '[role="menuitem"][data-key="ready"]';

/**
 * Opens the pull with a fake GitHub whose ready and draft changes wait for the test to `fail` or
 * `succeed` them, and whose read after a change waits for `refresh`.
 */
const fixture = async (page: Page, openFixture: OpenFixture, data = detail()) => {
  const writes: string[] = [];
  const initialDraft = data.pull.draft;
  let complete: ((response: Response) => void) | undefined;
  // Every read after a change waits here until `refresh`, however many the app makes.
  const refreshes: (() => void)[] = [];
  let refreshed = false;

  await fakeBackend(page, async (request) => {
    const path = new URL(request.url).pathname;

    if (
      [
        '/api/github/pulls/fixture/ready/1/ready',
        '/api/github/pulls/fixture/ready/1/draft',
      ].includes(path) &&
      request.method === 'POST'
    ) {
      writes.push(path);

      return new Promise<Response>((resolve) => {
        complete = resolve;
      });
    }

    if (path === '/api/github/pulls/fixture/ready/1/merge' && request.method === 'POST') {
      writes.push(path);

      return Response.json({ ok: true });
    }

    if (path === '/api/github/pulls/fixture/ready/1') {
      if (writes.length && data.pull.draft !== initialDraft && !refreshed) {
        await new Promise<void>((resolve) => {
          refreshes.push(resolve);
        });
      }

      return Response.json(data);
    }

    if (path.endsWith('/diff')) return Response.json({ patch: '' });

    return undefined;
  });
  await openFixture(new URL('./PullReady.fixture.tsx', import.meta.url));
  await expect(page.locator('#pull-title')).toBeAttached();

  return {
    writes,
    // The app has asked for the changed pull.
    rereading: () => refreshes.length > 0,
    fail: () => complete?.(Response.json({ error: 'Fixture GitHub refusal' }, { status: 502 })),
    succeed: () => {
      data.pull.draft = !initialDraft;
      data.merge.status = data.pull.draft ? 'draft' : 'clean';
      complete?.(Response.json({ ok: true }));
    },
    refresh: () => {
      refreshed = true;

      for (const resolve of refreshes.splice(0)) resolve();
    },
  };
};

// A click on a desktop, a tap on a phone once nothing is still sliding in.
const press = async (page: Page, selector: string) => {
  // The first match, as the sidebar's ready button comes before its merge button.
  const target = page.locator(selector).first();

  if ((page.viewportSize()?.width ?? 0) >= 760) {
    await target.click();

    return;
  }

  await expect(page.locator('[data-entering]')).toHaveCount(0);
  await target.tap();
};

const sidebar = (page: Page) => page.locator(SIDEBAR).first();

const sidebarFills = (page: Page) =>
  sidebar(page).evaluate((button) => {
    const parent = button.parentElement;

    if (!parent) return false;

    const style = getComputedStyle(parent);

    const width =
      parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);

    return Math.abs(button.getBoundingClientRect().width - width) < 1;
  });

const readyItemFits = (page: Page) =>
  page.locator(READY_ITEM).evaluate((item) => {
    const label = item.querySelector('[slot="label"]');
    const icon = item.querySelector('svg');

    if (!label || !icon) return false;

    const text = label.getBoundingClientRect();
    const bounds = item.getBoundingClientRect();
    const image = icon.getBoundingClientRect();

    return (
      text.left >= image.right &&
      text.right <= bounds.right &&
      text.height <= parseFloat(getComputedStyle(label).lineHeight) + 1
    );
  });

const refused = (page: Page) =>
  expect(page.locator('body')).toContainText('Fixture GitHub refusal');

test.use({ reducedMotion: 'reduce' });

test.describe('at 1000px', () => {
  test.use({ viewport: { width: 1000, height: 900 } });

  test('the Draft menu item and sidebar button fit at 1000px', async ({ page, openFixture }) => {
    const f = await fixture(page, openFixture);

    expect(await sidebarFills(page)).toBe(true);
    await press(page, STATUS);
    await expect(page.locator(READY_ITEM)).toBeAttached();
    expect(await readyItemFits(page)).toBe(true);
    expect(f.writes).toHaveLength(0);
  });

  test('the Draft menu supports keyboard dismissal and explicit activation', async ({
    page,
    openFixture,
  }) => {
    const f = await fixture(page, openFixture);

    await page.locator(STATUS).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(READY_ITEM)).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(page.locator(READY_ITEM)).toHaveCount(0);
    expect(f.writes).toHaveLength(0);
    await expect(page.locator(STATUS)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(READY_ITEM)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => f.writes.length).toBe(1);
    // Ready on the page before GitHub answers.
    await expect(page.locator(OPEN_STATUS)).toBeVisible();
    await expect(page.locator(STATUS)).toHaveCount(0);
    f.succeed();
    await expect.poll(f.rereading).toBe(true);
    f.refresh();
    await expect(page.locator(OPEN_STATUS)).toBeVisible();
    expect(f.writes).toHaveLength(1);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 900 }, isMobile: true, hasTouch: true });

  test('the status sheet fits, and a tap shows ready at once and goes back when GitHub refuses, at 390px', async ({
    page,
    openFixture,
  }) => {
    const f = await fixture(page, openFixture);

    expect(f.writes).toHaveLength(0);
    expect(await sidebarFills(page)).toBe(true);
    await press(page, STATUS);
    await expect(page.locator(READY_ITEM)).toBeAttached();
    expect(await readyItemFits(page)).toBe(true);
    expect(f.writes).toHaveLength(0);
    await sheetSettled(page);
    await press(page, READY_ITEM);
    await expect.poll(() => f.writes.length).toBe(1);
    await expect(page.locator(OPEN_STATUS)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark ready for review' })).toHaveCount(0);

    f.fail();
    await refused(page);
    await expect(page.locator(STATUS)).toBeEnabled();
    await expect(sidebar(page)).toBeEnabled();
    // The next tap goes through and shows at once again. What follows a success is
    // PullReady.test.tsx's.
    await press(page, SIDEBAR);
    await expect.poll(() => f.writes.length).toBe(2);
    await expect(page.locator(OPEN_STATUS)).toBeVisible();
  });

  test('an open pull returns to draft from the status sheet at 390px', async ({
    page,
    openFixture,
  }) => {
    const data = detail();

    data.pull.draft = false;

    const f = await fixture(page, openFixture, data);
    const status = 'button[aria-label="Status: Open. Change status"]';
    const item = '[role="menuitem"][data-key="draft"]';

    await press(page, status);
    await expect(page.locator(item)).toBeAttached();
    await sheetSettled(page);
    await press(page, item);
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0]).toMatch(/\/draft$/);
    await expect(page.locator(STATUS)).toBeVisible();
  });
});
