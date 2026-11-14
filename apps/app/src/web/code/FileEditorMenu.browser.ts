import {
  menuItems,
  openMenu,
  pickFromMenu,
  rightClick,
} from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';

// In a real browser: the Code view's right-click menu comments, and hands focus to the box.
import {
  boxLabel,
  chips,
  commentBox,
  drawn,
  expect,
  keys,
  pressBoxButton,
  test,
  typeInBox,
} from './code-editor-page.fixture';

test('commenting from the menu opens the box on those lines, with focus in it', async ({
  page,
  openCode,
}) => {
  await openCode();
  await openMenu(page, 2);
  await pickFromMenu(page, 'Comment on this line');
  await expect(boxLabel(page)).toContainText('src/app.ts:3');

  const box = commentBox(page).locator('.cm-content');

  await expect(box).toBeFocused();
  // The menu handing focus back as it closes doesn't take it from the box.
  await expect(page.locator('.context-menu')).toHaveCount(0);
  await drawn(page);
  expect(await box.evaluate((content) => content === document.activeElement)).toBe(true);
});

test('the menu adds a line to the next message, and an error when there is one', async ({
  page,
  openCode,
}) => {
  await openCode();
  await page.evaluate(`markError(23, 28, 'Not a thing')`);
  await openMenu(page, 1);
  expect(await menuItems(page).allTextContents()).toContain('Add this error to next message');
  await pickFromMenu(page, 'Add to next message');
  await expect(chips(page).filter({ hasText: 'src/app.ts:2' })).toHaveCount(1);

  await openMenu(page, 0);
  expect(await menuItems(page).allTextContents()).not.toContain('Add this error to next message');
});

test('line numbers offer the line, and a comment box keeps its own menu', async ({
  page,
  openCode,
}) => {
  await openCode();
  await openMenu(page, 2, '.cm-lineNumbers .cm-gutterElement:not([style*="visibility"])');
  await expect(menuItems(page)).toHaveText([
    'Comment on this line',
    'Add to next message',
    'Comment on this file',
    'Explain this',
    'Fix this',
    'Copy path and line',
  ]);
  await pickFromMenu(page, 'Comment on this line');
  await expect(commentBox(page)).toBeAttached();

  await rightClick(page, 0, '.file-editor-comment .cm-content');
  await keys(page, 'x');
  await drawn(page);
  await expect(menuItems(page)).toHaveCount(0);
});

test('read-only: comments and chips work just as they do when editing', async ({
  page,
  openCode,
}) => {
  await openCode({ search: '?read-only' });
  await keys(page, 'yy');
  await expect(chips(page).filter({ hasText: 'src/app.ts:1' })).not.toHaveCount(0);

  await keys(page, 'jgCC');
  await typeInBox(page, 'why');
  await pressBoxButton(page, 'Add to next message');
  await expect(chips(page).filter({ hasText: 'why' })).not.toHaveCount(0);
  expect(await commentBox(page).count()).toBe(0);
});
