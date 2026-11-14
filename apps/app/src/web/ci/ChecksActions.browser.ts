import type { Locator, Page } from '@playwright/test';
import {
  backendCaughtUp,
  expect,
  fakeBackend,
  type OpenFixture,
  test,
} from '@visor/testing/browser.fixture';

import { checksApi, type ChecksApiOptions, link } from './checks-api.fixture';

// Phones, touch, the log editor, scrolling and layout need Chrome; the desktop checks' requests,
// menus and navigation are in ChecksActions.test.tsx.

type FixtureOptions = ChecksApiOptions & { listOnly?: boolean };

const holds = (page: Page, expression: string) =>
  expect.poll(() => page.evaluate(`Boolean(${expression})`)).toBe(true);

const frames = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;

// A tap on a phone, once all of it is on screen, as a finger reaches it; a click on a desktop.
const press = async (page: Page, target: Locator) => {
  if (!phone(page)) return target.click();

  await expect(target).toBeInViewport({ ratio: 1 });
  await target.tap();
};

// A tap on the middle of a control Playwright's own tap would wait out as disabled.
const tapDisabled = async (page: Page, target: Locator) => {
  await expect(target).toBeInViewport({ ratio: 1 });

  const box = await target.boundingBox();

  if (!box) throw new Error('Nothing to tap.');

  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
};

const button = (scope: Page | Locator, label: string) =>
  scope.locator('button, [role=menuitem]').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) });

const rerunButton = (page: Page) => page.locator('button').filter({ hasText: /^\s*Re-run\s*$/ });

const openChecks = async (
  page: Page,
  openFixture: OpenFixture,
  view: string,
  options: FixtureOptions = {},
) => {
  const api = checksApi(options);
  const mobileConversation = view === 'conversation' && phone(page);

  await fakeBackend(page, api.handleRequest);
  // It routes from its address, as the app does.
  await openFixture(new URL('./ChecksActions.fixture.tsx', import.meta.url), {
    path: '/',
    search: `?view=${view}`,
  });

  if (view === 'conversation') await press(page, page.locator('.header-link'));

  if (mobileConversation) {
    if (options.listOnly) {
      await expect(page.locator('.checks-job')).toBeAttached();

      return api;
    }

    await press(page, page.locator('.checks-job'));
  }

  await expect(page.locator('.checks-job-actions, .checks-mobile-heading').first()).toBeAttached();

  if (!api.state.running && !mobileConversation) await expect(rerunButton(page)).toBeEnabled();

  return api;
};

const openJobMenu = async (page: Page) => {
  if ((await page.locator('.checks-mobile-heading [aria-label="Job actions"]').count()) === 0)
    return;

  if ((await page.locator('.checks-job-menu').count()) === 0)
    await press(page, page.locator('[aria-label="Job actions"]'));

  await holds(
    page,
    `(() => {
      const menu = document.querySelector('.checks-job-menu');
      return Boolean(menu) && !menu.closest('.bottom-sheet-content').querySelector(':scope > div[inert]');
    })()`,
  );
  await frames(page);
};

const rerunDisabled = async (page: Page) => {
  await openJobMenu(page);

  return page.evaluate(`(() => {
    const item = document.querySelector('.checks-job-menu [data-key=job]');
    return item ? item.hasAttribute('data-disabled') : Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Re-run')?.disabled;
  })()`);
};

const atWidth = (width: number) => {
  test.use({
    viewport: { width, height: 844 },
    isMobile: width < 760,
    hasTouch: width === 390,
    reducedMotion: 'reduce',
  });
};

test.describe('at 1280px', () => {
  atWidth(1280);

  test('desktop checks keep jobs beside the failed step and the four actions above it', async ({
    page,
    openFixture,
  }) => {
    await openChecks(page, openFixture, 'conversation', { longLog: true });
    await holds(page, "window.stepView('Unit tests')?.viewport.to");
    expect(
      await page.evaluate(`(() => {
        const jobs = document.querySelector('.checks-runs').getBoundingClientRect();
        const detail = document.querySelector('.checks-job-detail').getBoundingClientRect();
        const log = document.querySelector('.step-log').getBoundingClientRect();
        return {
          sideBySide: jobs.right === detail.left && jobs.top === detail.top,
          jobWidth: jobs.width,
          actions: Array.from(document.querySelectorAll('.checks-job-actions button, .checks-job-actions a')).map(node => node.textContent.trim()),
          logBelowHeading: log.top >= document.querySelector('.checks-job-heading').getBoundingClientRect().bottom,
          wrapped: getComputedStyle(document.querySelector('.cm-content')).whiteSpace,
        };
      })()`),
    ).toEqual({
      sideBySide: true,
      jobWidth: 280,
      actions: ['Refresh log', 'Re-run', 'Actions run', 'GitHub'],
      logBelowHeading: true,
      wrapped: 'break-spaces',
    });
  });
});

const RERUN_LABELS: Record<string, string> = {
  job: 'Re-run job',
  failed: 'Re-run failed jobs',
  all: 'Re-run all jobs',
};

for (const view of ['conversation', 'pr']) {
  for (const width of [390, 1280]) {
    test.describe(`${view} at ${width}px`, () => {
      atWidth(width);

      // On a desktop, only whether the menu and page fit needs Chrome, which any one mode shows.
      for (const mode of width === 390 ? ['job', 'failed', 'all'] : ['all']) {
        test(`${view} checks confirm and refresh a ${mode} re-run at ${width}px`, async ({
          page,
          openFixture,
        }) => {
          const f = await openChecks(page, openFixture, view);

          await expect.poll(() => rerunDisabled(page)).toBe(false);

          if (view !== 'conversation' || width !== 390) await press(page, rerunButton(page));

          await expect(page.locator('[role=menuitem][data-key=all]')).toBeAttached();
          expect(
            await page
              .locator('[aria-label="Re-run workflow"] [role=menuitem] [slot=label]')
              .evaluateAll((labels) =>
                labels.every((label) => {
                  const bounds = label.getBoundingClientRect();

                  return bounds.width > 150 && bounds.height < 30;
                }),
              ),
          ).toBe(true);
          await press(page, page.locator(`[role=menuitem][data-key="${mode}"]`));

          const modal = page.locator('.confirm-modal');

          await expect(modal).toBeAttached();
          expect(f.writes).toHaveLength(0);
          await expect(modal).toContainText('Actions minutes');
          await press(page, button(modal, RERUN_LABELS[mode] ?? ''));
          await expect.poll(() => f.writes.length).toBe(1);
          expect(f.writes[0]).toEqual({
            path:
              mode === 'job'
                ? '/api/github/jobs/example/fixture/9/rerun'
                : '/api/github/runs/example/fixture/7/rerun',
            body: mode === 'job' ? '' : JSON.stringify({ mode }),
          });
          await expect(modal).toHaveCount(0);
          await holds(
            page,
            `document.querySelector('.checks-mobile-heading') ? document.querySelector('.checks-mobile-heading .ci-status').dataset.state === 'running' : Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Re-run')?.disabled`,
          );

          if (view === 'conversation') {
            expect(f.reads).toContain('/api/tickets/PROJ-1/ci?refresh=1');
            await expect
              .poll(() => f.reads)
              .toContain('/api/tickets/PROJ-1/ci/runs/7/jobs?refresh=1');
          }

          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
        });
      }
    });
  }
}

const actionsOnScreen = (page: Page) =>
  page
    .locator('.checks-job-actions')
    .locator('button, a')
    .evaluateAll((actions) =>
      actions.every((action) => {
        const bounds = action.getBoundingClientRect();

        return (
          Boolean(action.querySelector('svg')) && bounds.left >= 0 && bounds.right <= innerWidth
        );
      }),
    );

for (const view of ['conversation', 'pr']) {
  test.describe(`${view} at 1280px`, () => {
    atWidth(1280);

    test(`${view} checks keep each job action's icon on screen at 1280px`, async ({
      page,
      openFixture,
    }) => {
      await openChecks(page, openFixture, view);
      expect(await actionsOnScreen(page)).toBe(true);
    });
  });

  test.describe(`${view} at 390px`, () => {
    atWidth(390);

    test(`${view} checks navigate to the same Actions run without starting a re-run at 390px`, async ({
      page,
      openFixture,
    }) => {
      const f = await openChecks(page, openFixture, view);

      if (view === 'conversation') {
        await openJobMenu(page);
        await expect(page.locator('.checks-job-menu [slot=label]')).toHaveText([
          'Refresh log',
          'Re-run this job',
          'Re-run failed jobs',
          'Re-run all jobs',
          'Actions run',
          'GitHub',
          'Wrap lines',
        ]);
        await expect(page.locator('[data-key=github]')).toHaveAttribute(
          'href',
          link('actions/runs/7/job/9').url,
        );
        await press(page, page.locator('[data-key=actions]'));
      } else {
        const actionsRun = page
          .locator('.checks-job-actions a')
          .filter({ hasText: /^\s*Actions run\s*$/ });

        expect(await actionsOnScreen(page)).toBe(true);
        await expect(actionsRun).toHaveAttribute('href', '/github/example/fixture/actions/runs/7');
        await press(page, actionsRun);
      }

      await expect(page.locator('body')).toContainText('Actions run details');
      expect(f.writes).toHaveLength(0);
    });

    test(`${view} checks do not offer a re-run while the workflow is running`, async ({
      page,
      openFixture,
    }) => {
      const f = await openChecks(page, openFixture, view, { running: true });

      expect(await rerunDisabled(page)).toBe(true);

      if (view === 'conversation') {
        for (const mode of ['job', 'failed', 'all'])
          await tapDisabled(page, page.locator(`.checks-job-menu [data-key="${mode}"]`));
      } else {
        await tapDisabled(page, rerunButton(page));
      }

      await backendCaughtUp(page);
      await expect(
        page.locator('.confirm-modal, [aria-label="Re-run workflow"][role=menu]'),
      ).toHaveCount(0);
      expect(f.writes).toHaveLength(0);
    });
  });
}

const stepRows = (page: Page) =>
  page.locator('.step-log > li').evaluateAll((rows) =>
    rows.map((row) => ({
      name: row.querySelector('.step-log-name')?.textContent,
      count: row.querySelector('.step-log-meta')?.textContent,
      open: row.querySelector('[data-expanded]') !== null,
    })),
  );

const holdsOnly = (step: string, first: string, last: string, others: string[]) =>
  `(() => {
  const log = window.stepView(${JSON.stringify(step)}).state.doc.toString();
  return log.startsWith(${JSON.stringify(first)}) && log.includes(${JSON.stringify(last)}) &&
    ${JSON.stringify(others)}.every(other => !log.includes(other));
})()`;

// The step list scrolls, except a pull request's checks on a phone, which follow the page down.
const scroller = (view: string, width: number) =>
  view === 'pr' && width === 390
    ? 'document.scrollingElement'
    : "document.querySelector('.step-log')";

// The log editors never scroll themselves, and wrapped lines leave nothing to scroll sideways.
const oneScroller = (outer: string) => `(() => {
  const list = ${outer};
  return list.scrollHeight > list.clientHeight && list.scrollWidth <= list.clientWidth &&
    document.documentElement.scrollWidth <= innerWidth &&
    Array.from(document.querySelectorAll('.cm-scroller')).every(node => getComputedStyle(node).overflowY === 'visible' && node.scrollTop === 0);
})()`;

const bounded = "document.querySelectorAll('.cm-line').length < 300";

const check = async (page: Page, expression: string) =>
  expect(await page.evaluate(expression)).toBe(true);

const bodyText = (page: Page) => page.locator('body');

for (const view of ['conversation', 'pr']) {
  for (const width of [390, 1280]) {
    test.describe(`${view} logs at ${width}px`, () => {
      atWidth(width);

      test(`${view} checks show each step's own lines from a 30,000-line log at ${width}px`, async ({
        page,
        openFixture,
      }) => {
        await openChecks(page, openFixture, view, {
          longLog: true,
          truncated: true,
        });

        const outer = scroller(view, width);

        if (view === 'conversation' && width === 390) {
          await openJobMenu(page);
          await press(page, page.locator('[data-key=wrap]'));
          // The menu stays open for another choice, and leaves the page behind it inert.
          await page.keyboard.press('Escape');
          await expect(page.locator('.checks-job-menu')).toHaveCount(0);
        }

        await holds(page, "window.stepView('Unit tests')?.viewport.to");
        expect(await stepRows(page)).toEqual([
          { name: 'Setup', count: '200 lines', open: false },
          { name: 'Unit tests', count: '30000 lines', open: true },
          { name: 'Cleanup', count: '10 lines', open: false },
        ]);
        await expect(bodyText(page)).toContainText(
          'Showing the end of a long log. Open GitHub for the full log.',
        );
        expect(await page.evaluate("window.stepView('Unit tests').state.doc.lines")).toBe(30_000);
        await check(
          page,
          holdsOnly('Unit tests', 'unit line 0 ', 'unit line 29999 ', ['setup', 'cleanup']),
        );
        await check(page, bounded);
        await check(page, oneScroller(outer));

        await page.evaluate(`${outer}.scrollTop = ${outer}.scrollHeight`);
        await holds(
          page,
          "(() => { const log = window.stepView('Unit tests'); return log.viewport.to === log.state.doc.length; })()",
        );
        await check(page, bounded);
        await check(page, oneScroller(outer));

        // Scrolled back up to, as the list has moved to the log's end.
        const setup = page.locator('.step-log > li:first-child .step-log-row');

        await (phone(page) ? setup.tap() : setup.click());
        await holds(page, "window.stepView('Setup')");
        await check(
          page,
          holdsOnly('Setup', 'setup line 0', 'setup line 199', ['unit line', 'cleanup']),
        );
      });

      // A desktop's log errors are in ChecksActions.test.tsx.
      if (width !== 390) return;

      test(`${view} log errors stop loading and can be retried at ${width}px`, async ({
        page,
        openFixture,
      }) => {
        const f = await openChecks(page, openFixture, view, { failLog: true });

        await expect(bodyText(page)).toContainText('Log temporarily unavailable.');
        await expect(bodyText(page)).not.toContainText('Reading the log…');
        f.state.failLog = false;
        await press(page, button(page, 'Try again'));
        await expect(bodyText(page)).toContainText('fixture log output');
        await expect(bodyText(page)).not.toContainText('Log temporarily unavailable.');
        await expect(bodyText(page)).not.toContainText('Showing the end');
      });
    });
  }
}

const LIST_VISIBLE =
  'Boolean(document.querySelector(".checks-dialog")) && !document.querySelector(".checks-mobile-heading") && document.querySelector(".checks-runs").getBoundingClientRect().height > 0';

const LOG_VISIBLE = 'Boolean(document.querySelector(".checks-mobile-heading"))';

const historyIndex = (page: Page) => page.evaluate('history.state.__TSR_index');

test.describe('on a phone', () => {
  atWidth(390);

  test('phone checks drill into a long failing log and return focus with Back, Escape and system Back', async ({
    page,
    openFixture,
  }) => {
    const name = 'Unit tests / chromium / production deployment / a very long job name';

    const f = await openChecks(page, openFixture, 'conversation', {
      longLog: true,
      listOnly: true,
      jobName: name,
    });

    await check(page, LIST_VISIBLE);
    expect(f.reads.some((path) => path.includes('/log'))).toBe(false);

    const historyBefore = Number(await page.evaluate('history.length'));

    for (const method of ['button', 'escape', 'system']) {
      await page.locator('.checks-job').tap();
      await expect(page.locator('.cm-content').first()).toBeAttached();
      await expect.poll(() => page.evaluate('history.length')).toBeGreaterThan(historyBefore);
      // The log scrolls to its failure and focus moves to Back once it has drawn.
      await expect(page.getByLabel('Back to jobs', { exact: true })).toBeFocused();
      await expect(
        page.locator('.step-log > li[data-state=failed] [data-expanded]'),
      ).toBeAttached();
      expect(
        await page.evaluate(`(() => {
          const log = document.querySelector('.cm-content').getBoundingClientRect();
          const title = document.querySelector('.checks-mobile-heading h3');
          const step = document.querySelector('.step-log > li[data-state=failed]');
          return {
            nearTop: log.top > 0 && log.top < innerHeight * 0.2,
            fullHeight: document.querySelector('.step-log').getBoundingClientRect().bottom > innerHeight - 5,
            truncated: title.scrollWidth > title.clientWidth && title.title === title.textContent,
            failureVisible: step.getBoundingClientRect().top < innerHeight * 0.2,
            failureOpen: Boolean(step.querySelector('[data-expanded]')),
            focusedBack: document.activeElement?.getAttribute('aria-label') === 'Back to jobs',
          };
        })()`),
      ).toEqual({
        nearTop: true,
        fullHeight: true,
        truncated: true,
        failureVisible: true,
        failureOpen: true,
        focusedBack: true,
      });

      if (method === 'button') await page.getByLabel('Back to jobs', { exact: true }).tap();
      else if (method === 'escape') await page.keyboard.press('Escape');
      else await page.goBack();

      await holds(page, LIST_VISIBLE);
      await expect(page.locator('.checks-job')).toBeFocused();
    }

    await page.keyboard.press('Escape');
    await expect(page.locator('.checks-dialog')).toHaveCount(0);
  });

  test('phone checks follow Back and Forward after rotating through the desktop layout', async ({
    page,
    openFixture,
  }) => {
    await openChecks(page, openFixture, 'conversation', { listOnly: true });

    const rotate = async (width: number, height: number) => {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate('innerWidth')).toBe(width);
    };

    const location = page.url();
    const index = await historyIndex(page);

    await press(page, page.locator('.checks-job'));
    await holds(page, LOG_VISIBLE);
    await rotate(844, 390);
    await expect(page.locator('.checks-job-heading')).toBeAttached();
    await page.goBack();
    await expect.poll(() => historyIndex(page)).toBe(index);
    await rotate(390, 844);
    await expect(page.locator('.checks-job-heading')).toHaveCount(0);
    await check(page, LIST_VISIBLE);
    expect(page.url()).toBe(location);

    await rotate(844, 390);
    await page.goForward();
    await expect.poll(() => historyIndex(page)).toBe(Number(index) + 1);
    await rotate(390, 844);
    await holds(page, LOG_VISIBLE);
    await press(page, page.getByLabel('Back to jobs', { exact: true }));
    await holds(page, LIST_VISIBLE);
    expect(await historyIndex(page)).toBe(index);

    await press(page, page.locator('.checks-job'));
    await holds(page, LOG_VISIBLE);
    await press(page, page.getByLabel('Back to jobs', { exact: true }));
    await holds(page, LIST_VISIBLE);
    expect(await historyIndex(page)).toBe(index);
    expect(page.url()).toBe(location);
  });

  test('phone log wrapping persists and horizontal scrolling stays inside the log', async ({
    page,
    openFixture,
  }) => {
    const f = await openChecks(page, openFixture, 'conversation', {
      longLog: true,
    });

    const whiteSpace = () =>
      page
        .locator('.cm-content')
        .first()
        .evaluate((content) => getComputedStyle(content).whiteSpace);

    const wrap = page.locator('[data-key=wrap]');

    await expect(page.locator('.cm-content').first()).toBeAttached();
    expect(await whiteSpace()).toBe('pre');
    await check(
      page,
      `(() => {
        const log = document.querySelector('.step-log');
        log.scrollLeft = 200;
        return log.scrollLeft > 0 && document.documentElement.scrollWidth <= innerWidth && document.scrollingElement.scrollTop === 0;
      })()`,
    );

    await openJobMenu(page);
    await expect(wrap).toHaveAttribute('aria-checked', 'false');
    await press(page, wrap);
    await expect.poll(whiteSpace).toBe('break-spaces');
    await holds(page, oneScroller("document.querySelector('.step-log')"));

    await openJobMenu(page);
    await expect(wrap).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('.checks-mobile-heading')).toBeAttached();

    await press(page, page.getByLabel('Back to jobs', { exact: true }));
    await expect(page.locator('.checks-mobile-heading')).toHaveCount(0);
    await page.reload();
    await press(page, page.locator('.header-link'));
    await press(page, page.locator('.checks-job'));
    await expect(page.locator('.cm-content').first()).toBeAttached();
    expect(await whiteSpace()).toBe('break-spaces');

    await openJobMenu(page);
    await press(page, wrap);
    await expect.poll(whiteSpace).toBe('pre');

    const before = f.reads.filter((path) => path.includes('/log')).length;

    await openJobMenu(page);
    await press(page, page.locator('[data-key=refresh]'));
    await expect
      .poll(() => f.reads.filter((path) => path.includes('/log')).length)
      .toBeGreaterThan(before);
  });
});
