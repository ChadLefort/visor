import {
  line,
  status,
  whichKey,
} from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';

// In a real browser: Vim's yanks, gs and :ask hand lines to the agent from the Code view.
import {
  boxLabel,
  chips,
  drawn,
  ex,
  expect,
  keys,
  test,
  typeInBox,
} from './code-editor-page.fixture';

test('a yank waits as a chip naming its lines, and a delete doesn’t', async ({
  page,
  openCode,
}) => {
  await openCode();
  await keys(page, 'jyy');
  await expect(chips(page)).toHaveText(['src/app.ts:2']);
  expect(await status(page).textContent()).toContain('added to your next message');

  await keys(page, 'gg');
  await keys(page, 'Vjy');
  await expect(chips(page)).toHaveCount(2);
  await expect(chips(page).nth(1)).toHaveText('src/app.ts:1-2');

  await keys(page, 'Gkyiw');
  await expect(chips(page)).toHaveCount(3);

  await keys(page, 'ggdd');
  await expect(line(page, 0)).toHaveText('const second = 2;');
  await page.keyboard.press('Escape');
  expect(await chips(page).count()).toBe(3);
});

test('gs picks out a line, a selection or a text object, for the agent alone', async ({
  page,
  openCode,
}) => {
  await openCode();

  const clipboard = () => page.evaluate(`window.__copied ?? ''`);

  await page.evaluate(
    `navigator.clipboard.writeText = async (text) => { window.__copied = text; }`,
  );

  await keys(page, 'jgss');
  await expect(chips(page)).toHaveText(['src/app.ts:2']);
  expect(await status(page).textContent()).toContain('Added to your next message');
  expect(await status(page).textContent()).not.toContain('Copied');

  await keys(page, 'ggVjgs');
  await expect(chips(page)).toHaveCount(2);
  await expect(chips(page).nth(1)).toHaveText('src/app.ts:1-2');
  expect(await status(page).textContent()).toContain('NORMAL');

  await keys(page, 'Gkfthgsiw');
  await expect(chips(page)).toHaveCount(3);
  await expect(chips(page).nth(2)).toHaveText('src/app.ts:3');

  // An `a` text object works too, which an operator ending in `a` couldn't do.
  await keys(page, 'gsag');
  await expect(chips(page)).toHaveCount(4);
  await expect(chips(page).nth(3)).toHaveText('src/app.ts:1-3');

  // It takes the agent's copy without touching what `p` would paste, or the clipboard.
  expect(await clipboard()).toBe('');
  await keys(page, 'p');
  await drawn(page);
  expect(await line(page, 0).textContent()).toBe('const first = 1;');
});

test(':ask sends the question with its lines and what’s waiting, then clears the chips', async ({
  page,
  openCode,
}) => {
  const { asks } = await openCode();

  await keys(page, 'jgss');
  await expect(chips(page)).toHaveCount(1);

  await keys(page, 'gg');
  await ex(page, 'ask why start here?');
  await expect.poll(() => asks.length).toBe(1);
  expect(asks[0]).toBe(
    [
      'why start here?',
      '`src/app.ts:2`\n```typescript\nconst second = 2;\n```',
      '`src/app.ts:1`\n```typescript\nconst first = 1;\n```',
    ].join('\n\n'),
  );
  await expect(status(page)).toContainText('Asked in Fix the thing');
  await expect(chips(page)).toHaveCount(0);

  await keys(page, 'Vj');
  await ex(page, 'ask and these?');
  await expect.poll(() => asks.length).toBe(2);
  expect(asks[1]).toContain('`src/app.ts:1-2`');
});

test('a failed :ask keeps its lines as a chip', async ({ page, openCode }) => {
  const { failAsks } = await openCode();

  failAsks();
  await ex(page, 'ask are you there?');
  await expect(status(page)).toContainText('waiting as a chip');
  await expect(chips(page)).toHaveText(['app.ts:1 · are you there?']);
});

test(']d moves to an error without selecting it, and gA makes it a comment', async ({
  page,
  openCode,
}) => {
  await openCode();
  await page.evaluate(`window.markError(6, 11, 'TS2322: Nope.')`);
  await page.keyboard.type(']d');

  await expect(status(page)).toContainText('Ln 1, Col 7');
  expect(await status(page).textContent()).toContain('NORMAL');

  await keys(page, 'gA');
  await expect(chips(page)).toHaveText(['app.ts:1 · TS2322: Nope.']);
});

test('f finds a character, though f f is also a leader key', async ({ page, openCode }) => {
  await openCode();
  await keys(page, 'fs');
  await expect(status(page)).toContainText('Col 4');
  expect(await page.locator('.which-key').count()).toBe(0);
});

test('in the middle of a command Space is what it’s waiting for', async ({ page, openCode }) => {
  await openCode();
  await keys(page, 'f ');
  await drawn(page);
  expect(await whichKey(page).count()).toBe(0);
  await page.keyboard.press('Escape');
});

test(':%comment comments on the whole file', async ({ page, openCode }) => {
  await openCode();
  await ex(page, '%comment');
  await typeInBox(page, 'too much here');

  await expect(boxLabel(page)).toHaveText('Comment on src/app.ts');
});

test('a pane of the Mac app as narrow as a phone keeps Vim', async ({ page, openCode }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await openCode({ search: '?phone&mac' });

  await expect(status(page)).toContainText('NORMAL');
});

test('a phone has no Vim', async ({ page, openCode }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await openCode({ search: '?phone' });

  await expect(status(page)).toContainText('Ln 1');
  await expect(status(page)).not.toContainText('NORMAL');
});
