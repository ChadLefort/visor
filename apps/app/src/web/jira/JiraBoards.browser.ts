import type { Page } from '@playwright/test';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { JiraBoard } from '@visor/shared/jira-panel';
import {
  expect,
  fakeBackend,
  type OpenFixture,
  sheetSettled,
  test,
} from '@visor/testing/browser.fixture';
import { z } from 'zod';

import { demoJiraRest } from '@/demo/integrations';
import { DEMO_JIRA_BOARD, demoTransitions } from '@/demo/jira-boards';
import type { JiraRest } from '@/server/jira/panel';
import { settledOn } from '@/web/panels/page-boxes.fixture';
import { openSettings } from '@/web/settings/settings-layout.fixture';

import { jiraBackend } from './jira-backend.fixture';

// The picker and the mapping over the demo's Jira through the real routes. What they save and how
// they filter is in BoardPicker.test.tsx and JiraSettings.test.tsx; these need Chrome's layout,
// hover and a reload.

const openJira = async (
  page: Page,
  openFixture: OpenFixture,
  vim = false,
  mapping = false,
  backend = jiraBackend(),
) => {
  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./JiraBoards.fixture.tsx', import.meta.url), {
    search: [vim && 'vim', mapping && 'mapping'].filter(Boolean).join('&').replace(/^./, '?$&'),
  });
  await expect(page.locator('.jira-board-chip')).toHaveText('TEST Sprint board');

  return backend;
};

const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`) });

const row = (page: Page, name: string) =>
  page.locator('.jira-board-list [role="row"]').filter({ hasText: name }).last();

const column = (page: Page, name: string) =>
  page.locator(`.jira-board > .board-column[aria-label="${name}"]`);

const boardCard = (page: Page, key: string) =>
  page.locator(`.jira-board [data-board-card="${key}"]`);

test.describe('the board picker', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('opens beside Jira with the search focused, and shows Set as default on the hovered row', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture);

    const chip = page.locator('.jira-board-chip');

    await chip.click();

    const popover = page.locator('.jira-board-popover');

    await expect(popover).toBeVisible();
    await expect(popover.getByRole('searchbox', { name: 'Find a board' })).toBeFocused();

    // Below the chip, starting at its left edge.
    const [chipBox, popoverBox] = await Promise.all([chip.boundingBox(), popover.boundingBox()]);

    expect(Math.abs((popoverBox?.x ?? 0) - (chipBox?.x ?? 0))).toBeLessThan(2);
    expect(popoverBox?.y ?? 0).toBeGreaterThan((chipBox?.y ?? 0) + (chipBox?.height ?? 0));

    const setDefault = row(page, 'Gel Kanban').getByRole('button', { name: /as default/ });

    await expect(setDefault).toHaveCSS('opacity', '0');
    await row(page, 'Gel Kanban').hover();
    await expect(setDefault).toHaveCSS('opacity', '1');
    await shot(page, 'picker-desktop');

    // Arrow keys move through the rows, and the focused row shows its button too.
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.jira-board-row[data-focused]')).toHaveCount(1);
  });

  test('a pick follows the board on this device, through a reload', async ({
    page,
    openFixture,
  }) => {
    const backend = await openJira(page, openFixture);

    await page.locator('.jira-board-chip').click();
    await row(page, 'Gel Kanban').click();
    await expect(page.locator('.jira-board-chip')).toHaveText('Gel Kanban');
    // The pick read the board; the view doesn't read it again. Jira keeps Gel's backlog, which
    // starts hidden.
    await expect(page.locator('.board-column h2').first()).toContainText('Selected');
    expect(backend.calls.filter((call) => call === 'POST /api/jira/boards/3/open')).toHaveLength(1);
    await expect(page.locator('.jira-board-popover')).toHaveCount(0);
    await expect(page.locator('.board-column h2').first()).toContainText('Selected');

    // The pick lives on this device, so a reload opens it again.
    await page.reload();
    await expect(page.locator('.jira-board-chip')).toHaveText('Gel Kanban');
    expect(
      JSON.parse((await page.evaluate(() => localStorage.getItem('visor:jira:board'))) ?? '{}'),
    ).toMatchObject({ state: { current: 3, recent: [3] } });
  });
});

test.describe('the board picker with Vim on', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  // Find a board takes typing in insert mode; Tab leaves it for the boards, where Vim's keys move.
  test('Tab goes from Find a board to the boards, and j and k move through them', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture, true);
    await page.locator('.jira-board-chip').click();

    const search = page.getByRole('searchbox', { name: 'Find a board' });
    const focused = page.locator('.jira-board-list [role="row"]:focus');

    await expect(search).toBeFocused();
    await page.keyboard.type('j');
    await expect(search).toHaveValue('j');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Tab');
    await expect(focused).toHaveAttribute('aria-label', /^TEST Sprint board/);
    await page.keyboard.press('j');
    await page.keyboard.press('j');
    await expect(focused).toHaveAttribute('aria-label', 'TEST Bug triage');
    await page.keyboard.press('j');
    await expect(focused).toHaveAttribute('aria-label', 'Gel Kanban');
    await page.keyboard.press('k');
    await expect(focused).toHaveAttribute('aria-label', 'TEST Bug triage');
    await page.keyboard.press('Enter');
    await expect(page.locator('.jira-board-chip')).toHaveText('TEST Bug triage');
  });

  // Find a board is a picker prompt and a pane of its own, as the palette's search is.
  test('Find a board is a Vim prompt, and Ctrl+J and Ctrl+K go between it and the boards', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture, true);
    await page.locator('.jira-board-chip').click();

    const search = page.getByRole('searchbox', { name: 'Find a board' });
    const prompt = page.locator('.jira-board-dialog .picker-search');
    const focused = page.locator('.jira-board-list [role="row"]:focus');

    await expect(search).toBeFocused();
    await expect(prompt.locator('.vim-mode')).toHaveText('INSERT');
    await page.keyboard.type('gel');
    await expect(search).toHaveValue('gel');
    await page.keyboard.press('Escape');
    await expect(prompt).toHaveAttribute('data-vim-mode', 'normal');
    await expect(prompt.locator('.vim-mode')).toHaveText('NORMAL');

    // Normal mode's motions edit the prompt.
    await page.keyboard.press('d');
    await page.keyboard.press('d');
    await expect(search).toHaveValue('');
    await page.keyboard.press('Control+j');
    await expect(focused).toHaveAttribute('aria-label', /^TEST Sprint board/);
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await expect(prompt).toHaveAttribute('data-vim-mode', 'normal');

    // In insert mode Ctrl+J moves to the results, the boards.
    await page.keyboard.press('i');
    await expect(prompt).toHaveAttribute('data-vim-mode', 'insert');
    await page.keyboard.press('Control+j');
    await expect(focused).toHaveAttribute('aria-label', /^TEST Sprint board/);
    // Recent repeats the default, so the second j is past it under its project.
    await page.keyboard.press('j');
    await page.keyboard.press('j');
    await expect(focused).toHaveAttribute('aria-label', 'TEST Bug triage');

    // gg, a count and G from the prompt move through the boards as through the palette's results;
    // the count starts from the board gg left.
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await expect(prompt).toHaveAttribute('data-vim-mode', 'normal');
    await page.keyboard.type('gg');
    await expect(focused).toHaveAttribute('aria-label', /^TEST Sprint board/);
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await page.keyboard.type('5j');
    await expect(focused).toHaveAttribute('aria-label', 'Gel release train');
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await page.keyboard.press('Shift+G');
    await expect(focused).toHaveAttribute('aria-label', 'Core Ops');

    // Esc in normal mode closes the picker.
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.jira-board-popover')).toHaveCount(0);
  });

  // The mode's ring is drawn on Find a board, across the popover's top, so the field takes the
  // popover's curve inside its border or the ring's square corners stick out of the round ones.
  // Where it meets the boards it takes the small corners every ring has.
  test('Find a board rings in the popover’s top corners, with small ones at the boards', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture, true);
    await page.locator('.jira-board-chip').click();

    const prompt = page.locator('.jira-board-dialog .picker-search');

    await expect(prompt).toHaveAttribute('data-vim-mode', 'insert');

    const corners = await page.locator('.jira-board-popover').evaluate((popover) => {
      const field = popover.querySelector('.picker-search');
      const outer = getComputedStyle(popover);
      const style = field && getComputedStyle(field);
      const border = parseFloat(outer.borderTopWidth);
      const inner = parseFloat(outer.borderTopLeftRadius) - border;

      return {
        inner: `${inner}px`,
        // At the popover's edge, just inside its border.
        touches:
          field?.getBoundingClientRect().top === popover.getBoundingClientRect().top + border,
        ring: style?.outlineStyle,
        field: [
          style?.borderTopLeftRadius,
          style?.borderTopRightRadius,
          style?.borderBottomRightRadius,
          style?.borderBottomLeftRadius,
        ],
      };
    });

    expect(corners.inner).not.toBe('0px');
    expect(corners).toEqual({
      inner: corners.inner,
      touches: true,
      ring: 'solid',
      field: [corners.inner, corners.inner, '8px', '8px'],
    });
  });
});

// Settings, Jira loads the mapping's styles, and they stay loaded when the board opens after it.
test.describe('the board after the workflow mapping', () => {
  test.use({ viewport: { width: 1600, height: 900 } });

  test('keeps QA, which holds two statuses, one stack as wide as every other column', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture, false, true);
    await expect(column(page, 'QA').locator('.board-card-list')).toHaveCount(1);

    const widths = await page
      .locator('.jira-board > .board-column')
      .evaluateAll((columns) => columns.map((item) => item.getBoundingClientRect().width));

    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
  });
});

test.describe('the board picker on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('opens as a bottom sheet with 48px rows and Set as default showing', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture);
    await page.locator('.jira-board-chip').click();

    const sheet = page.locator('.bottom-sheet');

    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: 'Boards' })).toBeVisible();
    await sheetSettled(page);
    await expect
      .poll(() =>
        sheet.evaluate((element) => element.getBoundingClientRect().bottom <= innerHeight + 1),
      )
      .toBe(true);

    const heights = await page
      .locator('.jira-board-row')
      .evaluateAll((rows) => rows.map((item) => item.getBoundingClientRect().height));

    expect(heights.length).toBeGreaterThan(4);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(48);
    await expect(row(page, 'Core Ops').getByRole('button', { name: /as default/ })).toHaveCSS(
      'opacity',
      '1',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await shot(page, 'picker-phone');
  });
});

const backlogToggle = (page: Page) =>
  page.locator('.jira-toolbar').getByRole('button', { name: /^Backlog/ });

const firstColumn = (page: Page) => page.locator('.board-column').first();

// The Sprint board's Backlog column hides until shown, on each device and through a reload.
test.describe('the backlog', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('starts hidden with its count, and the toggle shows it through a reload', async ({
    page,
    openFixture,
  }) => {
    const backend = await openJira(page, openFixture);
    const toggle = backlogToggle(page);

    await expect(firstColumn(page)).toHaveAttribute('aria-label', 'To Do');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(toggle).toHaveText('Backlog3');
    await shot(page, 'backlog-hidden-desktop');

    const reads = backend.calls.filter((call) => call === 'GET /api/jira/issues/board').length;

    await toggle.click();
    await expect(firstColumn(page)).toHaveAttribute('aria-label', 'Backlog');
    await expect(firstColumn(page).getByText('TEST-440')).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveText('Backlog');
    expect(backend.calls.filter((call) => call === 'GET /api/jira/issues/board')).toHaveLength(
      reads,
    );
    await shot(page, 'backlog-shown-desktop');

    await page.reload();
    await expect(firstColumn(page)).toHaveAttribute('aria-label', 'Backlog');
    await backlogToggle(page).click();
    await expect(firstColumn(page)).toHaveAttribute('aria-label', 'To Do');
  });

  // Hidden, the backlog isn't on the page, so Vim's panes go from the toolbar to To Do.
  test('with Vim on, Enter toggles it and Ctrl+J lands on the first column shown', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture, true);
    await expect(page.locator('.board-card-row[role=row]').first()).toBeAttached();

    const focusedIn = (column: string) =>
      expect(page.locator(`.board-column[aria-label="${column}"]:focus-within`)).toHaveCount(1);

    await backlogToggle(page).focus();
    await page.keyboard.press('Enter');
    await expect(backlogToggle(page)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Control+j');
    await focusedIn('Backlog');

    // Hidden again, Ctrl+J from the toolbar passes over where the backlog was.
    await page.keyboard.press('Control+k');
    await expect(page.locator('.jira-toolbar :focus')).toHaveCount(1);
    await backlogToggle(page).focus();
    await page.keyboard.press('Enter');
    await expect(backlogToggle(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.board-column[aria-label="Backlog"]')).toHaveCount(0);
    await page.keyboard.press('Control+j');
    await focusedIn('To Do');
  });
});

test.describe('the backlog on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('the toggle sits in the toolbar row beside the tabs, and shows the column', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture);

    const toggle = backlogToggle(page);
    const tabs = page.getByRole('navigation', { name: 'Jira views' });

    await expect(toggle).toBeVisible();

    const [toggleBox, tabsBox] = await Promise.all([toggle.boundingBox(), tabs.boundingBox()]);
    const middle = (box: typeof toggleBox) => (box?.y ?? 0) + (box?.height ?? 0) / 2;

    // One row: the toggle is level with the tabs, and nothing scrolls the page sideways.
    expect(Math.abs(middle(toggleBox) - middle(tabsBox))).toBeLessThan(4);
    expect(toggleBox?.height ?? 0).toBeGreaterThanOrEqual(34);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await expect(firstColumn(page)).toHaveAttribute('aria-label', 'To Do');
    await shot(page, 'backlog-hidden-phone');

    await toggle.tap();
    await expect(firstColumn(page)).toHaveAttribute('aria-label', 'Backlog');
    await expect(firstColumn(page)).toBeInViewport();
    await shot(page, 'backlog-shown-phone');
  });
});

/**
 * The demo's Jira, keeping each move it's asked for rather than making it, so no test moves a card
 * under another in the same worker.
 */
const movingBackend = () => {
  const moves: { key: string; id?: string }[] = [];

  const rest: JiraRest = {
    ...demoJiraRest,
    request: async (path, options = {}) => {
      const key = /^\/issue\/([A-Z]+-\d+)\/transitions$/.exec(path)?.[1];

      if (!key || options.method !== 'POST') return demoJiraRest.request(path, options);

      moves.push({ key, id: (options.body as { transition?: { id?: string } }).transition?.id });

      return {};
    },
  };

  return { ...jiraBackend({}, rest), moves };
};

// The demo transition's id that moves an issue to the status.
const transitionTo = (status: string) =>
  demoTransitions('').find((transition) => transition.status === status)?.id;

const zones = (page: Page, name: string) => column(page, name).locator('.jira-drop-zone');

// Every drop zone the page shows from now on, even one gone again before the test looks.
const watchZones = (page: Page) =>
  page.evaluate(() => {
    const seen = new Set<string>();

    new MutationObserver(() => {
      for (const zone of document.querySelectorAll('.jira-drop-zone'))
        seen.add(zone.textContent ?? '');
    }).observe(document.body, { childList: true, subtree: true });

    Object.assign(window, { zonesSeen: () => [...seen] });
  });

// The card's transitions, read as a hand reaches for it, once they're in.
const transitionsRead = async (page: Page, key: string, reach: () => Promise<void>) => {
  const read = page.waitForResponse(`**/api/jira/issues/${key}/transitions`);

  await reach();
  await (await read).finished();
};

// Presses on a card and drags it a little with the mouse, so Chrome starts a native drag.
const pickUp = async (page: Page, key: string) => {
  const box = await boardCard(page, key).locator('.jira-card-title').boundingBox();

  if (!box) throw new Error(`Can't see ${key}.`);

  await page.mouse.move(box.x + 8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 24, box.y + box.height / 2 + 12, { steps: 4 });
};

// Moves the dragged card over a place in steps, as a hand does.
const dragOver = async (page: Page, target: ReturnType<Page['locator']>) => {
  const box = await target.boundingBox();

  if (!box) throw new Error("Can't see where to drop.");

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
};

test.describe("the board's columns", () => {
  test.use({ viewport: { width: 1600, height: 900 } });

  test('a column with two statuses is one stack, and names the later status on its cards', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture);

    const qa = column(page, 'QA');

    await expect(qa.locator('.board-card-list')).toHaveCount(1);
    await expect(qa.locator('h2')).toHaveText('QA2');
    await expect(qa.locator('[data-board-card]')).toHaveCount(2);
    // In QA is the column's first status, so its card says nothing more; QA Passed's names it.
    await expect(boardCard(page, 'TEST-419').locator('.status-label')).toHaveCount(0);
    await expect(boardCard(page, 'TEST-423').locator('.badge.status-label')).toHaveText(
      'QA Passed',
    );
    await expect(column(page, 'Code Review').locator('.board-card-list')).toHaveCount(1);
    await expect(page.getByText('Ready for QA')).toHaveCount(0);
    await shot(page, 'columns-desktop');
  });

  test('a drag splits each column into the statuses the card can reach, and drops on one', async ({
    page,
    openFixture,
  }) => {
    const backend = movingBackend();

    await openJira(page, openFixture, false, false, backend);
    await watchZones(page);
    await transitionsRead(page, 'TEST-417', () =>
      boardCard(page, 'TEST-417').getByRole('button', { name: 'Drag TEST-417' }).focus(),
    );
    await pickUp(page, 'TEST-417');

    // QA splits in two; Code Review stays one zone, as no transition reaches Ready for QA; In
    // Progress, where the card is, has nothing else to offer.
    await expect(zones(page, 'QA')).toHaveText(['In QA', 'QA Passed']);
    await expect(zones(page, 'Code Review')).toHaveText(['Code Review']);
    await expect(zones(page, 'To Do')).toHaveText(['To Do']);
    await expect(zones(page, 'In Progress')).toHaveCount(0);

    const passed = zones(page, 'QA').filter({ hasText: 'QA Passed' });

    await dragOver(page, passed);
    await expect(passed).toHaveAttribute('data-drop-target', 'true');
    await shot(page, 'columns-dragging');
    await page.mouse.up();

    await expect(page.locator('.jira-drop-zone')).toHaveCount(0);
    await expect
      .poll(() => backend.moves)
      .toEqual([{ key: 'TEST-417', id: transitionTo('QA Passed') }]);
    // The status a drag never reached never showed, on any column.
    expect(await page.evaluate('zonesSeen()')).not.toContain('Ready for QA');
  });

  test('while the card’s transitions are read, a drag offers its columns’ statuses', async ({
    page,
    openFixture,
  }) => {
    const backend = movingBackend();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));

    await openJira(page, openFixture, false, false, {
      ...backend,
      handleRequest: async (request) => {
        if (new URL(request.url).pathname === '/api/jira/issues/TEST-417/transitions') await held;

        return backend.handleRequest(request);
      },
    });
    await pickUp(page, 'TEST-417');

    // Nothing blocks the drag: until Jira answers, Code Review offers both its statuses.
    await expect(zones(page, 'Code Review')).toHaveText(['Code Review', 'Ready for QA']);
    answer();
    await expect(zones(page, 'Code Review')).toHaveText(['Code Review']);
    await page.mouse.up();
  });

  test('the Move menu and a keyboard drag offer only the statuses the card can reach', async ({
    page,
    openFixture,
  }) => {
    const backend = movingBackend();

    await openJira(page, openFixture, false, false, backend);

    await boardCard(page, 'TEST-417').getByRole('button', { name: 'Move TEST-417' }).click();
    await expect(page.getByRole('menuitem')).toHaveText([
      'Move to Solutioning',
      'Move to To Do',
      'Move to Code Review',
      'Move to In QA',
      'Move to QA Passed',
      'Move to Ready to Release',
    ]);
    await page.keyboard.press('Escape');

    // Enter on the drag handle picks the card up; Tab goes through every zone, then back to it.
    await boardCard(page, 'TEST-417').getByRole('button', { name: 'Drag TEST-417' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.jira-drop-zone[data-drop-target]')).toHaveCount(1);

    const target = () =>
      page.evaluate(() => document.activeElement?.closest('.jira-drop-zone')?.textContent ?? null);

    const offered: string[] = [];

    for (let at = await target(); at !== null && !offered.includes(at); at = await target()) {
      offered.push(at);
      await page.keyboard.press('Tab');
      await expect.poll(target).not.toBe(at);
    }

    expect(offered.toSorted()).toEqual([
      'Code Review',
      'In QA',
      'QA Passed',
      'Ready to Release',
      'To Do',
    ]);

    while ((await target()) !== 'In QA') await page.keyboard.press('Tab');

    await page.keyboard.press('Enter');
    await expect
      .poll(() => backend.moves)
      .toEqual([{ key: 'TEST-417', id: transitionTo('In QA') }]);
  });

  test('with Vim on, each column is one pane whose rows run through all its statuses', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture, true);
    await boardCard(page, 'TEST-419').focus();

    const focused = page.locator('.jira-board [data-board-card]:focus');

    await page.keyboard.press('j');
    await expect(focused).toHaveAttribute('data-board-card', 'TEST-423');
    await page.keyboard.press('k');
    await expect(focused).toHaveAttribute('data-board-card', 'TEST-419');
    await page.keyboard.press('Control+l');
    await expect(column(page, 'Ready to Release').locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Control+h');
    await expect(column(page, 'QA').locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Control+h');
    await expect(column(page, 'Code Review').locator(':focus')).toHaveCount(1);
  });
});

test.describe("the board's columns on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('each column is one stop, and the Move sheet offers only the statuses the card reaches', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture);

    const qa = column(page, 'QA');

    // Every column is as wide as the next, QA too, and a stop of its own.
    const widths = await page
      .locator('.jira-board > .board-column')
      .evaluateAll((columns) => columns.map((item) => item.getBoundingClientRect().width));

    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
    await expect(qa).toHaveCSS('scroll-snap-align', 'start');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );

    await qa.scrollIntoViewIfNeeded();
    await expect(qa).toBeInViewport({ ratio: 0.8 });
    await expect(boardCard(page, 'TEST-423').locator('.badge.status-label')).toBeVisible();
    await shot(page, 'columns-phone');

    await boardCard(page, 'TEST-419').getByRole('button', { name: 'Move TEST-419' }).tap();
    await sheetSettled(page);
    await expect(page.locator('.bottom-sheet').getByRole('menuitem')).toHaveText([
      'Move to Solutioning',
      'Move to To Do',
      'Move to In Progress',
      'Move to Code Review',
      'Move to QA Passed',
      'Move to Ready to Release',
    ]);
  });
});

// TEST-450 waits in Code Review with five sub-tasks: one Done, off the board; one in Ready for QA,
// which shares its column; and three that moved on to To Do, In Progress and Ready to Release.
const expectSubtaskCards = async (page: Page) => {
  await expect(column(page, 'Code Review').locator('[data-board-card="TEST-450"]')).toHaveCount(1);
  await expect(column(page, 'To Do').locator('[data-board-card="TEST-454"]')).toHaveCount(1);
  await expect(column(page, 'In Progress').locator('[data-board-card="TEST-453"]')).toHaveCount(1);
  await expect(
    column(page, 'Ready to Release').locator('[data-board-card="TEST-455"]'),
  ).toHaveCount(1);
  await expect(
    page.locator('[data-board-card="TEST-452"], [data-board-card="TEST-451"]'),
  ).toHaveCount(0);
  await expect(boardCard(page, 'TEST-450').locator('.jira-card-subtasks')).toHaveText(
    '1 of 5 sub-tasks done',
  );
};

// The mark's line stays inside its card, cutting the parent's summary short rather than widening it.
const markFits = (page: Page, key: string) =>
  boardCard(page, key).evaluate((card) => {
    const line = card.querySelector('.jira-card-parent');
    const summary = card.querySelector('.jira-card-parent-summary');

    return {
      inside:
        (line?.getBoundingClientRect().right ?? Infinity) <= card.getBoundingClientRect().right,
      cut: summary ? summary.scrollWidth > summary.clientWidth : false,
    };
  });

test.describe('sub-tasks on the board', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a sub-task is a card in its own column once it leaves its parent’s, and folds back', async ({
    page,
    openFixture,
  }) => {
    const backend = movingBackend();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));

    await openJira(page, openFixture, false, false, {
      ...backend,
      handleRequest: async (request) => {
        if (
          request.method === 'POST' &&
          new URL(request.url).pathname === '/api/jira/issues/TEST-453/transitions'
        )
          await held;

        return backend.handleRequest(request);
      },
    });
    await expectSubtaskCards(page);
    await expect(boardCard(page, 'TEST-453').locator('.jira-card-parent')).toContainText(
      'Sub-task of TEST-450',
    );
    expect(await markFits(page, 'TEST-453')).toEqual({ inside: true, cut: true });
    await shot(page, 'subtasks-desktop');

    // Moved into its parent's column, it folds back into the parent's count until Jira answers.
    await boardCard(page, 'TEST-453').getByRole('button', { name: 'Move TEST-453' }).click();
    await page.getByRole('menuitem', { name: 'Move to Code Review' }).click();
    await expect(boardCard(page, 'TEST-453')).toHaveCount(0);
    await expect(boardCard(page, 'TEST-450')).toBeVisible();
    await expect.poll(() => backend.moves).toEqual([]);
    answer();
    await expect
      .poll(() => backend.moves)
      .toEqual([{ key: 'TEST-453', id: transitionTo('Code Review') }]);
    // This Jira kept it where it was, so the board reads it back in In Progress.
    await expect(column(page, 'In Progress').locator('[data-board-card="TEST-453"]')).toHaveCount(
      1,
    );
  });

  test('a sub-task’s card names its parent in full and links its key to the parent’s page', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture);

    const link = boardCard(page, 'TEST-455').getByRole('link', { name: 'TEST-450' });

    await expect(link).toHaveAttribute('href', '/jira/TEST-450');
    await expect(boardCard(page, 'TEST-455')).toHaveAccessibleName(
      'Note the export in the release notes, sub-task of TEST-450 Export chamber results as a spreadsheet',
    );
  });
});

test.describe('sub-tasks on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('each sub-task card keeps its mark inside the column, with nothing scrolling sideways', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture);
    await expectSubtaskCards(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await expect(boardCard(page, 'TEST-454').locator('.jira-card-parent')).toBeInViewport();
    expect(await markFits(page, 'TEST-454')).toEqual({ inside: true, cut: true });
    await shot(page, 'subtasks-phone');

    await column(page, 'Code Review').scrollIntoViewIfNeeded();
    await expect(boardCard(page, 'TEST-450').locator('.jira-card-subtasks')).toBeInViewport();
    await shot(page, 'subtasks-phone-parent');
  });
});

const SearchSchema = z.object({
  issues: z.array(
    z.looseObject({
      key: z.string(),
      fields: z.looseObject({
        summary: z.string(),
        status: z.looseObject({ name: z.string() }),
        assignee: z.nullable(z.looseObject({ displayName: z.string() })),
      }),
    }),
  ),
});

const LONG_TITLE =
  'Reconcile the enrichment center’s chamber results export with the archived spreadsheets, AperturescienceenrichmentcenterchamberresultsexportreconciliationXLSX';

const LONG_NAME = 'Maximiliana Bartholomew-Featherstonehaugh Quillfeather';

// The demo's Jira with an empty To Do, a short card in Ready to Release, and in In Progress and
// Code Review a sub-task and its parent with long titles and a long assignee name.
const crowdedRest: JiraRest = {
  ...demoJiraRest,
  request: async (path, options) => {
    const answer = await demoJiraRest.request(path, options);

    if (path !== '/search/jql') return answer;

    const issues = SearchSchema.parse(answer).issues.filter(
      ({ fields }) => fields.status.name !== 'To Do',
    );

    return {
      issues: issues.map((item) => {
        if (item.key === 'TEST-424')
          return { ...item, fields: { ...item.fields, summary: 'Tidy' } };

        if (item.key !== 'TEST-450' && item.key !== 'TEST-453') return item;

        const assignee = item.fields.assignee && {
          ...item.fields.assignee,
          displayName: LONG_NAME,
        };

        return { ...item, fields: { ...item.fields, summary: LONG_TITLE, assignee } };
      }),
    };
  },
};

// Each lane's width, and the cards wider than their lane.
const laneSizes = (page: Page) =>
  page.locator('.jira-board > .board-column').evaluateAll((lanes) =>
    lanes.map((lane) => {
      const { left, right, width } = lane.getBoundingClientRect();

      const wide = [...lane.querySelectorAll('.jira-card, .jira-card *')].filter((part) => {
        const box = part.getBoundingClientRect();

        return box.left < left - 0.5 || box.right > right + 0.5;
      });

      return { width, wide: wide.map((part) => part.className) };
    }),
  );

const expectEvenLanes = async (page: Page) => {
  await expect(column(page, 'To Do').locator('.board-empty')).toBeVisible();
  await expect(boardCard(page, 'TEST-450').locator('.jira-card-subtasks')).toBeAttached();
  await expect(boardCard(page, 'TEST-453').locator('.jira-card-parent')).toBeAttached();

  const lanes = await laneSizes(page);
  const widths = lanes.map(({ width }) => width);

  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
  expect(lanes.flatMap(({ wide }) => wide)).toEqual([]);

  // A long name wraps, leaving the priority beside it whole.
  const priorityLines = await boardCard(page, 'TEST-453')
    .locator('.jira-priority')
    .evaluate((priority) => {
      const range = document.createRange();

      range.selectNodeContents(priority);

      return range.getClientRects().length;
    });

  expect(priorityLines).toBe(1);
};

test.describe('lanes holding cards of every size', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('are all as wide as each other, and no card is wider than its lane', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture, false, false, jiraBackend({}, crowdedRest));
    await expectEvenLanes(page);
    await shot(page, 'even-lanes-desktop');
  });
});

test.describe('lanes holding cards of every size on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('are all as wide as each other, with the next one peeking in', async ({
    page,
    openFixture,
  }) => {
    await openJira(page, openFixture, false, false, jiraBackend({}, crowdedRest));
    await expectEvenLanes(page);

    // The empty To Do comes first, with In Progress peeking in beside it.
    const progress = await column(page, 'In Progress').boundingBox();

    expect(progress?.x ?? 390).toBeLessThan(390);
    await expect(column(page, 'In Progress')).toHaveCSS('scroll-snap-align', 'start');
    await shot(page, 'even-lanes-phone');

    await boardCard(page, 'TEST-453').scrollIntoViewIfNeeded();
    await shot(page, 'even-lanes-phone-full');
  });
});

// The Sprint board after its team added Design Review and took QA off, without its backlog so the
// lanes stay small.
const { '10040': _backlog, ...sprintStages } = DEMO_JIRA_BOARD.stages;

const changedBoard: JiraBoard = {
  ...DEMO_JIRA_BOARD,
  columns: [
    ...DEMO_JIRA_BOARD.columns.slice(1, 4),
    { name: 'Design Review', statuses: [{ id: '10050', name: 'Design Review' }] },
    ...DEMO_JIRA_BOARD.columns.slice(5),
  ],
  stages: sprintStages,
};

const openMapping = async (
  page: Page,
  openFixture: OpenFixture,
  theme = DEFAULT_APPEARANCE.theme,
) => {
  const backend = jiraBackend({ jiraBoard: changedBoard });
  const appearance = { ...DEFAULT_APPEARANCE, theme };

  await openSettings(
    page,
    openFixture,
    '/settings/jira',
    async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/fixture-appearance' || pathname === '/api/appearance')
        return Response.json(appearance);

      return backend.handleRequest(request);
    },
    true,
  );
  await expect(page.getByText('Workflow for TEST Sprint board')).toBeVisible();
};

const lane = (page: Page, place: string) => page.locator(`.jira-map-lane[data-stage="${place}"]`);

const card = (page: Page, status: string) =>
  page.locator('.jira-status-card').filter({ has: page.getByText(status, { exact: true }) });

// Drags with the mouse in steps, as a hand does, so Chrome starts a native drag.
const dragCard = async (page: Page, status: string, place: string) => {
  await lane(page, place).scrollIntoViewIfNeeded();

  const [from, to] = await Promise.all([
    card(page, status).boundingBox(),
    lane(page, place).boundingBox(),
  ]);

  if (!from || !to) throw new Error(`Can't drag ${status} to ${place}.`);

  await page.mouse.move(from.x + 12, from.y + from.height / 2);
  await page.mouse.down();

  for (const step of [0.2, 0.5, 0.8, 1])
    await page.mouse.move(
      from.x + 12 + (to.x + to.width / 2 - from.x - 12) * step,
      from.y + from.height / 2 + (to.y + to.height / 2 - from.y - from.height / 2) * step,
    );

  await page.mouse.up();
};

// The lane whose drop target has keyboard focus while a status is on the move.
const targetLane = (page: Page) =>
  page.evaluate(() =>
    document.activeElement?.closest('.jira-map-lane')?.getAttribute('data-stage'),
  );

// Tab steps through the drop targets, one press at a time: React Aria focuses the first a frame
// after the pickup, and each press waits for focus to land before the next. There are nine lanes.
const tabTo = async (page: Page, place: string) => {
  await expect(page.locator('[data-drop-target]')).toHaveCount(1);

  for (let presses = 0; presses < 9; presses++) {
    const at = await targetLane(page);

    if (at === place) return;

    await page.keyboard.press('Tab');
    await expect.poll(() => targetLane(page)).not.toBe(at);
  }

  expect(await targetLane(page)).toBe(place);
};

test.describe('the workflow mapping', () => {
  test.use({ viewport: { width: 1280, height: 1400 } });

  test('puts a new status in Not mapped, flags the empty lanes, and maps it by dragging', async ({
    page,
    openFixture,
  }) => {
    await openMapping(page, openFixture);

    await expect(page.getByText(/Design Review is new/)).toBeVisible();
    await expect(
      page.getByText(/Testing has no status since its column left the board/),
    ).toBeVisible();
    await expect(page.locator('.jira-tray')).toContainText('Design Review');
    await expect(page.locator('.jira-map-lane[data-warn] .jira-map-lane-name')).toHaveText([
      'Testing',
      'QA passed',
    ]);
    await expect(lane(page, 'done')).toContainText('Not used');

    // Map it scrolls to the mapping.
    await page.getByRole('link', { name: 'Map it' }).click();
    await expect(page.locator('#jira-workflow')).toBeInViewport();

    await dragCard(page, 'Design Review', 'testing');
    await expect(lane(page, 'testing')).toContainText('Design Review');
    await expect(page.locator('.jira-tray')).toHaveCount(0);
    await expect(page.getByText(/Design Review is new/)).toHaveCount(0);
    await expect(page.getByText('Unsaved: Jira workflow')).toBeVisible();
    await shot(page, 'mapping-desktop');
  });

  test('Enter picks a status up, Tab names each lane, Enter drops it and Esc puts it back', async ({
    page,
    openFixture,
  }) => {
    await openMapping(page, openFixture);
    await card(page, "Won't Do").focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.jira-status-card[data-dragging]')).toHaveCount(1);

    // Each drop target is read out by its lane's name.
    await tabTo(page, 'merged');
    await expect(page.locator(':focus')).toHaveAccessibleName(/Merged/);
    await page.keyboard.press('Escape');
    await expect(page.locator('.jira-status-card[data-dragging]')).toHaveCount(0);
    await expect(lane(page, 'ignore')).toContainText("Won't Do");

    await card(page, "Won't Do").focus();
    await page.keyboard.press('Enter');
    await tabTo(page, 'stopped');
    await expect(page.locator(':focus')).toHaveAccessibleName(/Stopped/);
    await page.keyboard.press('Enter');
    await expect(lane(page, 'stopped')).toContainText("Won't Do");
    // Split from Done now, so it names its column.
    await expect(card(page, "Won't Do")).toContainText('Done');
    await expect(lane(page, 'stopped')).not.toContainText('Not used');
  });

  test('with Vim on, j and k move through a lane’s statuses and h and l across lanes', async ({
    page,
    openFixture,
  }) => {
    await openMapping(page, openFixture);
    await page.evaluate('setVimMode(true)');
    await card(page, 'Done').focus();

    const focused = page.locator(':focus');

    await page.keyboard.press('j');
    await expect(focused).toHaveAttribute('aria-label', "Won't Do");
    await page.keyboard.press('k');
    await expect(focused).toHaveAttribute('aria-label', 'Done');

    await card(page, 'In Progress').focus();
    await page.keyboard.press('l');
    await expect(focused).toHaveAttribute('aria-label', 'Code Review');
    await page.keyboard.press('h');
    await expect(focused).toHaveAttribute('aria-label', 'In Progress');
  });

  test('Move to keeps focus on the status in its new lane', async ({ page, openFixture }) => {
    await openMapping(page, openFixture);
    await page.getByRole('button', { name: 'Move Code Review' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitemradio', { name: /^Testing/ }).click();

    await expect(lane(page, 'testing')).toContainText('Code Review');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Code Review');
    expect(
      await page.evaluate(() =>
        document.activeElement?.closest('.jira-map-lane')?.getAttribute('data-stage'),
      ),
    ).toBe('testing');
  });

  test('keeps working as the window crosses the phone width', async ({ page, openFixture }) => {
    const errors: string[] = [];

    page.on('pageerror', (error) => errors.push(error.message));
    await openMapping(page, openFixture);
    await expect(card(page, 'Code Review').locator('[slot="drag"]')).toHaveCount(1);

    // The settings page stays put as the width changes, and the lanes swap dragging for the sheet.
    await page.setViewportSize({ width: 700, height: 1400 });
    await expect(page.getByRole('button', { name: 'Move Code Review' })).toBeVisible();
    await expect(card(page, 'Code Review').locator('[slot="drag"]')).toHaveCount(0);

    await page.setViewportSize({ width: 1280, height: 1400 });
    await expect(card(page, 'Code Review').locator('[slot="drag"]')).toHaveCount(1);
    await dragCard(page, 'Design Review', 'testing');
    await expect(lane(page, 'testing')).toContainText('Design Review');
    expect(errors).toEqual([]);
  });

  test('reads in GitHub Light from the theme tokens', async ({ page, openFixture }) => {
    await openMapping(page, openFixture, 'github-light');

    const [background, text, laneBackground] = await page
      .locator('.settings-section#jira-workflow')
      .evaluate((section) => {
        const style = getComputedStyle(section);
        const building = section.querySelector('.jira-map-lane[data-stage="building"]');

        return [
          style.backgroundColor,
          style.color,
          building ? getComputedStyle(building).backgroundColor : '',
        ];
      });

    // A light panel under dark text, as the theme draws every section, with light lanes on it.
    const lightness = (color: string) =>
      (color.match(/\d+/g) ?? []).slice(0, 3).reduce((sum, part) => sum + Number(part), 0) / 3;

    expect(lightness(background)).toBeGreaterThan(200);
    expect(lightness(text)).toBeLessThan(100);
    expect(lightness(laneBackground)).toBeGreaterThan(200);
    await shot(page, 'mapping-light');
  });
});

test.describe('the workflow mapping on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('stacks the lanes, and tapping a status opens a sheet to pick its stage', async ({
    page,
    openFixture,
  }) => {
    await openMapping(page, openFixture);
    await expect(page.getByText('Tap a status to move it.')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );

    await page.getByRole('button', { name: 'Move Design Review' }).tap();

    const sheet = page.locator('.bottom-sheet');

    await expect(sheet.getByRole('heading', { name: 'Move Design Review' })).toBeVisible();
    await sheetSettled(page);
    await sheet.getByRole('menuitemradio', { name: /^Testing/ }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(lane(page, 'testing')).toContainText('Design Review');
    await expect(page.locator('.jira-tray')).toHaveCount(0);
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Design Review');
    await shot(page, 'mapping-phone');
  });
});

// Each column's place and card count, the filters' row and every card, to the pixel.
const boardLayout = (page: Page) =>
  page.evaluate(() => {
    const place = (element?: Element | null) => {
      if (!element) return null;

      const { left, top, width, height } = element.getBoundingClientRect();

      return [left, top, width, height].map(Math.round);
    };

    const columns = [...document.querySelectorAll('.jira-board > .board-column')];

    return {
      filters: place(document.querySelector('.jira-filters')),
      // The board fills the window, so a column's height is the fixture page's, not the board's.
      columns: columns.map((column) => place(column)?.slice(0, 3)),
      cards: columns.map((column) => column.querySelectorAll('.board-card-list > *').length),
      // Every card, each as tall as the card it stood for last time.
      rows: columns.map((column) => [...column.querySelectorAll('.board-card-row')].map(place)),
    };
  });

for (const width of [1280, 390])
  test(`the board lands where its skeleton stood, as many cards in each column as last time, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await page.setViewportSize({ width, height: 860 });

    // The first visit loads the board, which this device then remembers, each card as tall as it
    // settles: in the web font, with its people's photos in.
    await openJira(page, openFixture);
    await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const kept = localStorage.getItem('visor:jira:board-shapes') ?? '';

          const heights = [...document.querySelectorAll('[data-board-card]')].map(
            (card) => Math.round(Number.parseFloat(getComputedStyle(card).height) * 100) / 100,
          );

          return heights.every((height) => kept.includes(String(height)));
        }),
      )
      .toBe(true);

    const { promise, resolve } = Promise.withResolvers<void>();
    const backend = jiraBackend();

    try {
      await openJira(page, openFixture, false, false, {
        ...backend,
        handleRequest: async (request) => {
          if (new URL(request.url).pathname.startsWith('/api/jira/issues/board')) await promise;

          return backend.handleRequest(request);
        },
      });
      await expect(page.getByRole('status', { name: 'Reading Jira' })).toBeAttached();
      // No backlog count is claimed before the board says what it holds.
      await expect(page.locator('.jira-filters .filter-chip-count .bone')).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const loading = await boardLayout(page);

      resolve();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);

      const loaded = await boardLayout(page);

      expect(loaded.cards.reduce((sum, count) => sum + count, 0)).toBeGreaterThan(8);
      expect(settledOn(loaded, loading)).toEqual(loading);
    } finally {
      resolve();
    }
  });

// The status menu, the results' card and each row, to the pixel.
const searchLayout = (page: Page) =>
  page.evaluate(() =>
    ['.jira-page .filter-control', '.jira-page .page-card', '.jira-page .page-rows > li'].map(
      (selector) =>
        [...document.querySelectorAll(selector)].map((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();

          return [left, top, width, height].map(Math.round);
        }),
    ),
  );

for (const width of [1280, 390])
  test(`search results land where their skeleton stood, the status menu over a card of rows, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await page.setViewportSize({ width, height: 860 });

    const { promise, resolve } = Promise.withResolvers<void>();
    const backend = jiraBackend();

    try {
      await openJira(page, openFixture, false, false, {
        ...backend,
        handleRequest: async (request) => {
          if (new URL(request.url).pathname.startsWith('/api/jira/issues/search')) await promise;

          return backend.handleRequest(request);
        },
      });
      await page.getByRole('link', { name: 'Search' }).click();
      await page.getByRole('button', { name: 'Search Jira' }).click();
      await page.getByRole('searchbox', { name: 'Search Jira' }).fill('checkout');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('status', { name: 'Searching Jira' })).toBeAttached();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const loading = await searchLayout(page);

      resolve();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
      // Three issues mention checkout, across two statuses.
      await expect(page.locator('.jira-page .page-rows > li')).toHaveCount(3);
      expect(settledOn(await searchLayout(page), loading)).toEqual(loading);
    } finally {
      resolve();
    }
  });
