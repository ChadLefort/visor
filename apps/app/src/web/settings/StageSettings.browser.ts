import type { Locator, Page } from '@playwright/test';
import { DELIVERY_BOARD } from '@visor/shared/jira-panel.fixture';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';
import { expect, sheetSettled, test } from '@visor/testing/browser.fixture';
import * as z from 'zod';

import { serveSyntaxWorker } from '@/web/testing/syntax-worker.fixture';

import { settingsFixture } from './fixtures.test-utils';
import {
  keepDraggedHeights,
  openSettings,
  openSettingsLayout,
  settingsScreenshot,
} from './settings-layout.fixture';

// Stays in Chrome: Vim keys, the phone sheet and layout need a real page. Saving, importing and the
// stage actions are in StageSettings.test.tsx, and the canvas's own drags in StageCanvas.browser.ts.

const focused = (page: Page) => page.locator(':focus');

const stageItem = (page: Page, name: string) =>
  page.locator('.stage-list-item').filter({ has: page.getByText(name, { exact: true }) });

const stageNode = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

const stageForm = (page: Page) => page.locator('[data-setting-id="stages.stage"]');

const workflowTab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Workflows' }).getByRole('tab', { name, exact: true });

// What the agent is told: the Markdown editor's text, once it has loaded, not its stand-in.
const told = (page: Page) =>
  stageForm(page).locator('.stage-form-instructions .cm-content[contenteditable]');

// A stage with instructions opens them on Preview, so these go to Write to type or measure the text.
const write = (page: Page) => stageForm(page).getByRole('tab', { name: 'Write' }).click();

const selected = (page: Page, name: string) =>
  expect(stageForm(page).getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');

const toldScroller = (page: Page) =>
  stageForm(page).locator('.stage-form-instructions .cm-scroller');

// The commands that check the work: the code field's text, once it has loaded.
const commands = (page: Page) =>
  stageForm(page).getByRole('textbox', { name: 'Commands that check the work' });

const commandsScroller = (page: Page) =>
  stageForm(page).locator('[data-setting-id="stages.commands"] .cm-scroller');

const pageScroll = (page: Page) =>
  page.locator('.settings-page').evaluate((node) => node.scrollTop);

const height = (locator: Locator) =>
  locator.evaluate((node) => node.getBoundingClientRect().height);

test('Vim reaches the workflow page, and Tab steps through its canvas and the picked stage', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1280, 900);
  await expect(stageNode(page, 'research')).toBeVisible();
  await page.evaluate('setVimMode(true)');

  // Ctrl+J lands on the picked stage's instructions, on Preview, and i writes them, as in Settings,
  // Instructions; Ctrl+K climbs to the stages, the file actions, then the workflows, and Ctrl+J
  // comes back.
  await page.locator('.settings-page-back').focus();
  await page.keyboard.press('Control+j');
  await expect(stageForm(page).getByRole('tab', { name: 'Preview' })).toBeFocused();
  await page.keyboard.press('i');
  await expect(told(page)).toBeFocused();
  await expect(stageForm(page).locator('.markdown-editor')).toHaveAttribute('data-vim', 'insert');
  await page.keyboard.press('Escape');
  await expect(stageForm(page).locator('.markdown-editor')).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.press('Control+k');
  await expect(stageNode(page, 'research')).toBeFocused();
  await page.keyboard.press('j');
  await expect(stageNode(page, 'branch')).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(focused(page)).toHaveText('Import workflow file');
  await page.keyboard.press('l');
  await expect(focused(page)).toHaveText('Export workflow file');
  await page.keyboard.press('Control+k');
  await expect(page.locator('.stage-workflows :focus')).toHaveCount(1);
  // Back where it was in the file actions.
  await page.keyboard.press('Control+j');
  await expect(focused(page)).toHaveText('Export workflow file');
  await page.keyboard.press('Control+j');
  await expect(stageNode(page, 'branch')).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(told(page)).toBeFocused();

  // The page is a form, so Tab steps through it, as on the other Settings pages: the workflows'
  // tabs are one stop, then what changes them. Tidy up waits for a stage to be moved.
  await workflowTab(page, 'Default').focus();
  await page.keyboard.press('Tab');
  await expect(focused(page)).toHaveText('New workflow');
  await page.keyboard.press('Tab');
  await expect(focused(page)).toHaveText('Duplicate');
  await page.keyboard.press('Tab');
  await expect(focused(page)).toHaveText('Import workflow file');
  await page.keyboard.press('Tab');
  await expect(focused(page)).toHaveText('Export workflow file');
  await page.keyboard.press('Tab');
  await expect(focused(page)).toHaveText('Use the default workflow');
  await page.keyboard.press('Tab');
  await expect(focused(page)).toHaveText('Fit to view');
  await page.keyboard.press('Tab');
  await expect(stageNode(page, 'research')).toBeFocused();

  // Enter picks a stage, which its form then shows.
  await page.keyboard.press('Tab');
  await expect(stageNode(page, 'branch')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(stageForm(page).getByRole('heading', { level: 2 })).toHaveText('Branch');

  // In insert mode the editor keeps its keys, so j types rather than moving.
  await write(page);
  await told(page).click();
  await page.keyboard.press('i');
  await page.keyboard.press('j');
  await expect(told(page)).toContainText('j');
  await expect(page.getByRole('region', { name: 'Save workflow' }).getByRole('status')).toHaveText(
    'Unsaved changes',
  );

  // From a switch Ctrl+H leaves the form for the sections, and Ctrl+L comes back to it.
  const runs = stageForm(page).getByRole('switch', { name: /^Run this stage/ });

  await runs.focus();
  await page.keyboard.press('Control+h');
  await expect(page.locator('.settings-page-body :focus')).toHaveCount(0);
  await expect(page.locator(':is(.settings-search, .settings-nav-groups) :focus')).toHaveCount(1);
  await page.keyboard.press('Control+l');
  await expect(runs).toBeFocused();
});

// At 1440 the canvas has room; at 1024 beside the sidebar the stages are the rail.
for (const [width, viewHeight, view] of [
  [1440, 900, 'canvas'],
  [1024, 768, 'rail'],
] as const) {
  test(`the stages sit over the picked stage, and a switch below the fold takes focus in place at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await openSettingsLayout(page, openFixture, 'stages', width, viewHeight);
    await settingsScreenshot(page, `stages-${width}`);

    const babysit = view === 'canvas' ? stageNode(page, 'babysit') : stageItem(page, 'Babysit');

    await babysit.click();
    await expect(stageForm(page).getByRole('heading', { level: 2 })).toHaveText('Babysit');
    await expect(babysit).toHaveAttribute('aria-current', 'true');

    const jira = stageForm(page).getByRole('switch', { name: /^Jira tickets can move here/ });
    const row = stageForm(page).locator('.stage-form-rule .switch').last();

    await row.scrollIntoViewIfNeeded();
    await row.click();
    await expect(jira).toBeFocused();
    await expect(jira).not.toBeChecked();
    expect(await pageScroll(page)).toBe(0);
    await expect(page.locator('.settings-nav')).toBeInViewport();
    await expect(babysit).not.toContainText('Jira');
  });
}

test('with Vim on, H and L pick a workflow, and its stages show below', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1440, 900);
  await expect(stageNode(page, 'research')).toBeVisible();
  await page.evaluate('setVimMode(true)');

  await workflowTab(page, 'Default').focus();
  await page.keyboard.press('Shift+L');
  await expect(workflowTab(page, 'Research only')).toHaveAttribute('aria-selected', 'true');
  await expect(workflowTab(page, 'Research only')).toBeFocused();
  await expect(stageNode(page, 'branch')).toHaveCount(0);
  await expect(stageForm(page).getByRole('heading', { level: 2 })).toHaveText('Research');
  await expect(page.getByRole('button', { name: 'Use the shipped Research only' })).toBeVisible();

  // The arrow keys pick them too, and H wraps from the first to the last.
  await page.keyboard.press('ArrowLeft');
  await expect(workflowTab(page, 'Default')).toHaveAttribute('aria-selected', 'true');
  await expect(stageNode(page, 'branch')).toBeVisible();
  await page.keyboard.press('Shift+H');
  await expect(workflowTab(page, 'Research only')).toHaveAttribute('aria-selected', 'true');
});

test('on a phone, the workflows wrap within the page, with room for a finger', async ({
  page,
  openFixture,
}) => {
  const named = Array.from({ length: 6 }, (_, index) => ({
    id: `workflow-${index + 1}`,
    name: `A longer workflow name ${index + 1}`,
    stages: DEFAULT_WORKFLOW.stages.slice(0, 3),
  }));

  await openSettingsLayout(page, openFixture, 'stages', 390, 844, { workflows: named });
  await settingsScreenshot(page, 'stage-workflows-phone');

  const row = page.locator('.stage-workflows');

  for (const control of await row.locator('[role="tab"], button').all())
    expect(await height(control)).toBeGreaterThanOrEqual(44);

  expect(
    await row.evaluate((node) => {
      const box = node.getBoundingClientRect();

      return box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth;
    }),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // A workflow picked on a phone shows its stages as the list, and a stage opens in its sheet.
  await workflowTab(page, 'A longer workflow name 2').click();
  await expect(page.locator('.stage-list-item')).toHaveCount(3);
  await stageItem(page, 'Reproduce').click();
  await sheetSettled(page);
  await expect(page.getByRole('dialog', { name: 'Reproduce' })).toBeVisible();
});

test('on a phone, Rename opens in a sheet and refuses a name another workflow has', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 390, 844);
  await workflowTab(page, 'Research only').click();
  await page.getByRole('button', { name: 'Rename Research only' }).click();
  await sheetSettled(page);

  const sheet = page.getByRole('dialog', { name: 'Rename Research only' });
  const field = sheet.getByRole('textbox', { name: 'Workflow name' });

  await field.fill('Default');
  await sheet.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(sheet).toContainText('Another workflow has this name.');
  await settingsScreenshot(page, 'stage-workflow-rename-phone');

  await field.fill('Look only');
  await page.keyboard.press('Enter');
  await expect(sheet).toHaveCount(0);
  await expect(workflowTab(page, 'Look only')).toBeVisible();
});

test('between phone and wide widths, the first card names the page as Workflow stages', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1024, 768);

  const legend = page.locator('[data-setting-id="stages.workflows"] > legend');

  await expect(legend).toBeVisible();
  await expect(legend).toHaveText('Workflow stages');
});

test('the prompt is written in the Markdown editor, and Preview shows its code as code', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1440, 900);
  await stageNode(page, 'review').click();
  await selected(page, 'Preview');
  await write(page);
  await expect(told(page)).toContainText('list_agents');
  // The box fills its column beside the side column, and stops at the form's cap.
  expect(await toldScroller(page).evaluate((node) => node.clientHeight)).toBeLessThanOrEqual(470);
  await stageForm(page).evaluate((form) => form.scrollIntoView({ block: 'start' }));
  await settingsScreenshot(page, 'stage-form-desktop');

  await stageForm(page).getByRole('tab', { name: 'Preview' }).click();
  await expect(stageForm(page).locator('.markdown-editor-preview code').first()).toHaveText(
    'list_agents',
  );
  await expect(page.getByRole('region', { name: 'Save workflow' })).toHaveCount(0);
});

// Where the last thing in each of the form's columns ends, to the pixel.
const columnEnds = (page: Page) =>
  stageForm(page)
    .locator('.stage-form-text, .stage-form-side')
    .evaluateAll((columns) =>
      columns.map((column) =>
        Math.round(column.lastElementChild?.getBoundingClientRect().bottom ?? 0),
      ),
    );

test('the prompt takes the rest of its column, so both columns end together, and scrolls past it', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1214, 756);
  await write(page);
  await expect(told(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const [[text, side], textHeight] = await Promise.all([
    columnEnds(page),
    height(stageForm(page).locator('.stage-form-text')),
  ]);

  // The commands under the prompt end where Can go back to does.
  expect(Math.abs((text ?? 0) - (side ?? 0))).toBeLessThanOrEqual(1);
  await stageForm(page).evaluate((form) => form.scrollIntoView({ block: 'end' }));
  await settingsScreenshot(page, 'stage-form-fill');

  // A prompt longer than the room scrolls inside the editor, and the columns still end together.
  await told(page).click();
  await page.keyboard.insertText('line\n'.repeat(80));
  await expect
    .poll(() => toldScroller(page).evaluate((node) => node.scrollHeight > node.clientHeight))
    .toBe(true);

  const [longText, longSide] = await columnEnds(page);

  expect(Math.abs((longText ?? 0) - (longSide ?? 0))).toBeLessThanOrEqual(1);
  expect(await height(stageForm(page).locator('.stage-form-text'))).toBe(textHeight);

  // Previewed, it fills the same room and scrolls the same way.
  const preview = stageForm(page).locator('.markdown-editor-preview');

  await stageForm(page).getByRole('tab', { name: 'Preview' }).click();
  await expect(preview).toContainText('line');
  expect(await preview.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  expect(await height(stageForm(page).locator('.stage-form-text'))).toBe(textHeight);

  const [previewText, previewSide] = await columnEnds(page);

  expect(Math.abs((previewText ?? 0) - (previewSide ?? 0))).toBeLessThanOrEqual(1);
});

for (const [width, height] of [
  [2536, 1385],
  [1288, 704],
])
  test(`at ${width} × ${height} a prompt height dragged before still fills its column, with Vim on`, async ({
    page,
    openFixture,
  }) => {
    await keepDraggedHeights(page);
    await openSettingsLayout(page, openFixture, 'stages', width, height);
    await write(page);
    await expect(told(page)).toBeVisible();
    await page.evaluate('setVimMode(true)');
    await page.evaluate(() => document.fonts.ready);

    const ends = async () => {
      const [text, side] = await columnEnds(page);

      return Math.abs((text ?? 0) - (side ?? 0));
    };

    // The kept height doesn't pin it, and the fill has no handle to keep another.
    expect(await ends()).toBeLessThanOrEqual(1);
    await expect(stageForm(page).getByRole('separator', { name: 'Resize editor' })).toBeHidden();
    await stageForm(page).evaluate((form) => form.scrollIntoView({ block: 'end' }));

    if (width === 1288) await settingsScreenshot(page, 'fill-stage-form');

    // Longer than the room, and previewed, the same.
    await told(page).click();
    await page.keyboard.press('i');
    await page.keyboard.insertText('line\n'.repeat(80));
    expect(await ends()).toBeLessThanOrEqual(1);
    await stageForm(page).getByRole('tab', { name: 'Preview' }).click();
    await expect(stageForm(page).locator('.markdown-editor-preview')).toContainText('line');
    expect(await ends()).toBeLessThanOrEqual(1);
  });

test("a stage's unsaved instructions show on Preview when it's picked again, and Write has them whole", async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1440, 900);
  await stageNode(page, 'review').click();
  await write(page);
  await told(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(' Then stop.');

  await stageNode(page, 'branch').click();
  await stageNode(page, 'review').click();
  await selected(page, 'Preview');
  await expect(stageForm(page).locator('.markdown-editor-preview')).toContainText('Then stop.');

  await write(page);
  await expect(told(page)).toContainText('list_agents');
  await expect(told(page)).toContainText('Then stop.');
  await expect(page.getByRole('region', { name: 'Save workflow' }).getByRole('status')).toHaveText(
    'Unsaved changes',
  );
});

test('an edit brings Save into view at the bottom, as on the other sections', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1440, 900);

  await write(page);
  await told(page).click();
  await page.keyboard.type(' Then stop.');

  const bar = page.getByRole('region', { name: 'Save workflow' });

  await expect(bar).toBeInViewport();
  await expect(bar.getByRole('button', { name: 'Save workflow' })).toBeEnabled();
  await expect(bar.getByRole('status')).toHaveText('Unsaved changes');
});

test('on a phone, a stage opens in a sheet over the list, with room for a finger', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 390, 844);
  await settingsScreenshot(page, 'stages-phone');

  // The list is all the page shows; the form waits for a stage to be picked.
  await expect(stageForm(page)).toHaveCount(0);

  for (const item of await page.locator('.stage-list-item').all())
    expect(await height(item)).toBeGreaterThanOrEqual(44);

  await stageItem(page, 'Review').click();

  const sheet = page.getByRole('dialog', { name: 'Review' });

  // A sheet still sliding in can take a key or a scroll meant for it as a reason to close.
  await sheetSettled(page);
  await expect(sheet).toBeVisible();
  await selected(page, 'Preview');
  await expect(stageForm(page).locator('.markdown-editor-preview')).toBeVisible();
  await settingsScreenshot(page, 'stages-phone-sheet');

  for (const control of await sheet
    .locator('.stage-form-actions button, .stage-form-return, .switch')
    .all())
    expect(await height(control)).toBeGreaterThanOrEqual(44);

  // Its instructions grow with what they say up to a cap past which they scroll, and the editor
  // stays in view while it's typed in, where the on-screen keyboard would be.
  await write(page);
  await told(page).click();
  await page.keyboard.insertText('line\n'.repeat(80));
  await expect(told(page)).toBeInViewport();
  // The cap is a little over half the screen, so the sheet's other fields stay reachable.
  expect(await toldScroller(page).evaluate((node) => node.clientHeight <= innerHeight * 0.55)).toBe(
    true,
  );
  expect(await toldScroller(page).evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(
    true,
  );

  await sheet.getByRole('button', { name: 'Close review' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Save workflow' })).toBeVisible();
});

test('on a phone, Add stage opens the new stage in its sheet', async ({ page, openFixture }) => {
  await openSettingsLayout(page, openFixture, 'stages', 390, 844);

  await page.getByRole('button', { name: 'Add stage' }).click();

  const sheet = page.getByRole('dialog', { name: 'New stage' });

  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('New stage');
  await expect(stageItem(page, 'New stage')).toBeAttached();
  // Nothing to preview yet, so it's ready to write.
  await selected(page, 'Write');
});

// Whether the text holding `one` shows in another color than the text holding `other`.
const colorsDiffer = (line: Locator, one: string, other: string) =>
  line.evaluate(
    (node, texts) => {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const colors = new Map<string, string>();

      for (let text = walker.nextNode(); text; text = walker.nextNode())
        for (const each of texts)
          if (!colors.has(each) && text.textContent?.includes(each) && text.parentElement)
            colors.set(each, getComputedStyle(text.parentElement).color);

      return colors.size === 2 && new Set(colors.values()).size === 2;
    },
    [one, other],
  );

test('the commands are a line each, colored as shell, and Tab leaves them', async ({
  page,
  openFixture,
}) => {
  await serveSyntaxWorker(page);
  await openSettingsLayout(page, openFixture, 'stages', 1440, 900);
  await stageNode(page, 'implement').click();
  await expect(stageForm(page).getByRole('heading', { level: 2 })).toHaveText('Implement');

  const field = commands(page);
  const empty = await height(commandsScroller(page));

  await expect(field).toHaveAccessibleDescription(/^Shell One per line, like bun run check\./);
  await field.click();
  await page.keyboard.type('bun run check\nbun test --bail\nbun run lint # the slow one');

  // A row for each command, and the box grows to hold them.
  await expect(field.locator('.cm-line')).toHaveText([
    'bun run check',
    'bun test --bail',
    'bun run lint # the slow one',
  ]);
  expect(await height(commandsScroller(page))).toBeGreaterThan(empty);
  await expect(page.getByRole('region', { name: 'Save workflow' }).getByRole('status')).toHaveText(
    'Unsaved changes',
  );

  // The comment is colored apart from the command, as the code view colors shell.
  await expect.poll(() => colorsDiffer(field.locator('.cm-line').last(), 'bun', '#')).toBe(true);

  // Tab goes on through the form rather than indenting the line.
  await page.keyboard.press('Tab');
  await expect(field).not.toBeFocused();
  await expect(focused(page)).toHaveRole('switch');
  await expect(field.locator('.cm-line').last()).toHaveText('bun run lint # the slow one');

  await stageForm(page).evaluate((form) => form.scrollIntoView({ block: 'start' }));
  await settingsScreenshot(page, 'stage-commands-1440');

  // Past eight lines it stops growing and scrolls.
  await field.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('\nbun run check'.repeat(12));
  await expect
    .poll(() => commandsScroller(page).evaluate((node) => node.scrollHeight > node.clientHeight))
    .toBe(true);
});

test('with Vim on, the commands take its modes and Tab still leaves them', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1440, 900);
  await page.evaluate('setVimMode(true)');

  const field = commands(page);
  const box = stageForm(page).locator('[data-setting-id="stages.commands"] .code-field');

  await field.click();
  await expect(box).toHaveAttribute('data-vim', 'insert');
  await page.keyboard.type('bun run check');
  await page.keyboard.press('Escape');
  await expect(box).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.press('o');
  await page.keyboard.type('bun test');
  await expect(field.locator('.cm-line')).toHaveText(['bun run check', 'bun test']);
  await page.keyboard.press('Tab');
  await expect(field).not.toBeFocused();
});

test('on a phone, the commands keep 16px text and wrap a long one', async ({
  page,
  openFixture,
}) => {
  await serveSyntaxWorker(page);
  await openSettingsLayout(page, openFixture, 'stages', 390, 844);
  await stageItem(page, 'Implement').click();
  await sheetSettled(page);

  const field = commands(page);
  const long = `bun run test:browser apps/app/src/web/settings/StageSettings.browser.ts --workers=2`;

  await field.click();
  await page.keyboard.type(`bun run check\nbun test\n${long}`);
  await expect(field.locator('.cm-line')).toHaveCount(3);
  expect(await field.evaluate((node) => getComputedStyle(node).fontSize)).toBe('16px');
  expect(
    await commandsScroller(page).evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await field.evaluate((node) => node.closest('.field')?.scrollIntoView({ block: 'center' }));
  await settingsScreenshot(page, 'stage-commands-390');
});

const statuses = (page: Page) => page.locator('[data-setting-id="stages.jira"]');

for (const [width, viewHeight] of [
  [1440, 900],
  [390, 844],
] as const)
  test(`the statuses are chips to pick, with or without a board, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const workflow = { ...DEFAULT_WORKFLOW, jira: { moveTo: ['In Review', 'Shipped'] } };

    await openSettingsLayout(page, openFixture, 'stages', width, viewHeight, {
      workflow,
      jiraBoard: { ...DELIVERY_BOARD, id: 7 },
    });

    const chip = (name: string) => statuses(page).getByRole('button', { name });

    await statuses(page).scrollIntoViewIfNeeded();
    await expect(chip('In Review')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip('Shipped not on the board')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip('In QA')).toHaveAttribute('aria-pressed', 'false');

    // Room for a finger on a phone, as Can go back to has.
    if (width < 760) expect(await height(chip('In QA'))).toBeGreaterThanOrEqual(44);

    await settingsScreenshot(page, `statuses-board-${width}`);

    await openSettingsLayout(page, openFixture, 'stages', width, viewHeight, { workflow });
    await statuses(page).scrollIntoViewIfNeeded();
    await expect(statuses(page).getByRole('button')).toHaveText(['In Review', 'Shipped']);
    await settingsScreenshot(page, `statuses-no-board-${width}`);
  });

test('with Orchestrator on, the rail forks into two labelled lanes, and a lane stage says what it does', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 1024, 768, { orchestrator: true });

  const here = page.getByRole('list', { name: 'Do it here' });
  const split = page.getByRole('list', { name: 'Split it' });

  await expect(here.locator('.stage-list-name')).toHaveText(['Branch', 'Reproduce', 'Implement']);
  await expect(split.locator('.stage-list-name')).toHaveText(['Split', 'Run', 'Combine']);
  await expect(split.locator('.stage-list-number')).toHaveText(['2', '3', '4']);
  await expect(
    page.getByRole('list', { name: 'Then' }).locator('.stage-list-number').first(),
  ).toHaveText('5');

  // The split lane sits set in under the first stage, beside nothing.
  const [first, lane] = await Promise.all([
    stageItem(page, 'Research').boundingBox(),
    stageItem(page, 'Split').boundingBox(),
  ]);

  expect((lane?.x ?? 0) - (first?.x ?? 0)).toBeGreaterThan(8);
  await settingsScreenshot(page, 'stages-fork-1024');

  await stageItem(page, 'Run').click();
  await expect(stageForm(page).getByRole('heading', { level: 2 })).toHaveText('Run');
  await expect(stageForm(page).getByRole('radio', { name: 'Starts runs' })).toBeChecked();
  await expect(
    stageForm(page).getByRole('button', { name: /A run hands back after/ }),
  ).toContainText('Validate');
  await expect(stageForm(page).getByRole('button', { name: 'Remove' })).toBeDisabled();
});

test('on a phone, the lanes and a lane stage’s choices fit, with room for a finger', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 390, 844, { orchestrator: true });
  await expect(page.getByRole('list', { name: 'Split it' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  for (const item of await page.locator('.stage-list-fork .stage-list-item').all())
    expect(await height(item)).toBeGreaterThanOrEqual(44);

  await settingsScreenshot(page, 'stages-fork-phone');
  await stageItem(page, 'Run').click();
  await sheetSettled(page);

  const sheet = page.getByRole('dialog', { name: 'Run' });

  await expect(sheet.getByRole('radio', { name: 'Waits for Start' })).toBeAttached();

  const choices = sheet.locator('.stage-form-kind :is(.segment, .select-trigger)');

  for (const control of await choices.all())
    expect(await height(control)).toBeGreaterThanOrEqual(44);

  expect(
    await sheet
      .locator('.stage-form-kind')
      .evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
  ).toBe(true);
  await settingsScreenshot(page, 'stage-kind-phone');
});

// Where the columns stack, the prompt doesn't fill one, so it has the handle; beside the rules it
// fills, as above.
test("stacked, a stage's instructions drag taller than the form caps them, and keep the height", async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 820, 900);
  await write(page);
  await expect(told(page)).toBeVisible();

  const panel = stageForm(page).locator('.markdown-editor-panel').first();
  const handle = stageForm(page).getByRole('separator', { name: 'Resize editor' }).first();
  const tall = async () => Math.round((await panel.boundingBox())?.height ?? 0);
  const capped = await tall();

  await handle.focus();

  for (let press = 0; press < 12; press += 1) await page.keyboard.press('ArrowDown');

  // Past the form's own cap on the text, which gives way once the owner drags it.
  await expect.poll(tall).toBe(capped + 288);
  await expect
    .poll(async () =>
      Math.round((await stageForm(page).locator('.cm-editor').first().boundingBox())?.height ?? 0),
    )
    .toBeGreaterThan(capped);

  await handle.dblclick();
  await expect.poll(tall).toBe(capped);
});

test("the save key saves the workflow with a stage's instructions from focus mode", async ({
  page,
  openFixture,
}) => {
  const puts: unknown[] = [];

  await page.setViewportSize({ width: 1440, height: 900 });
  await openSettings(page, openFixture, '/settings/stages', async (request) => {
    if (new URL(request.url).pathname !== '/api/settings') return undefined;

    const snapshot = { ...settingsFixture, restartRequired: false };

    if (request.method !== 'PUT') return Response.json(snapshot);

    const update = z
      .object({ settings: z.record(z.string(), z.unknown()) })
      .parse(await request.json());

    puts.push(update.settings.workflow);

    return Response.json({ ...snapshot, settings: { ...snapshot.settings, ...update.settings } });
  });
  await stageNode(page, 'review').click();
  await write(page);

  await stageForm(page).getByRole('button', { name: 'Focus', exact: true }).click();
  await expect(page.locator('.markdown-focus')).toBeVisible();
  await page.locator('.markdown-focus .cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(' Focused.');
  await expect(
    page.locator('.markdown-focus').getByRole('button', { name: 'Save workflow' }),
  ).toBeEnabled();

  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.locator('.markdown-focus').getByRole('status')).toHaveText('Workflow saved.');
  await expect(page.locator('.markdown-focus')).toBeVisible();

  // The text keeps focus through the save, so typing goes on and Esc leaves.
  await expect(page.locator('.markdown-focus .cm-content')).toBeFocused();
  await page.keyboard.insertText(' Again.');
  await expect(page.locator('.markdown-focus .cm-content')).toContainText('Focused. Again.');
  await page.keyboard.press('Escape');
  await expect(page.locator('.markdown-focus')).toHaveCount(0);

  const stages = z
    .object({ stages: z.array(z.object({ id: z.string(), instructions: z.string() })) })
    .parse(puts.at(-1)).stages;

  expect(stages.find((stage) => stage.id === 'review')?.instructions).toMatch(/ Focused\.$/);
});

test("on a phone, a stage's instructions fill the window over its sheet, and Esc comes back to it", async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'stages', 390, 844);
  await stageItem(page, 'Review').click();
  await sheetSettled(page);
  await write(page);

  await stageForm(page).getByRole('button', { name: 'Focus', exact: true }).click();
  await expect(page.locator('.markdown-focus')).toBeVisible();

  const top = await page.evaluate(() =>
    Boolean(document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.markdown-focus')),
  );

  expect(top).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.locator('.markdown-focus')).toHaveCount(0);
  await expect(page.locator('.bottom-sheet')).toBeVisible();
  await expect(stageForm(page).getByRole('button', { name: 'Focus', exact: true })).toBeFocused();
});
