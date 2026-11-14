import type { Page } from '@playwright/test';
import type { InstructionsFile } from '@visor/shared/instructions';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';
import {
  expectSectionStill,
  openHeldSection,
  openSettings,
  rememberCounts,
} from './settings-layout.fixture';

const LINKED: InstructionsFile = {
  name: 'AGENTS.md',
  path: '/profile/AGENTS.md',
  target: '/home/.pi/agent/AGENTS.md',
  state: 'ready',
  writable: true,
  text: 'Use Bun.',
};

const APPEND: InstructionsFile = {
  name: 'APPEND_SYSTEM.md',
  path: '/profile/APPEND_SYSTEM.md',
  state: 'missing',
  writable: true,
  text: '',
};

type Save = Pick<InstructionsFile, 'name' | 'text'>;

// These type into CodeMirror, which needs Chrome; a file Visor can't write is in
// InstructionsSettings.test.tsx.

test.use({ viewport: { width: 1280, height: 1000 } });

// Settings and the instructions files, which save what they're sent.
const open = async (page: Page, openFixture: OpenFixture, initial: InstructionsFile[]) => {
  let files = initial;
  const saves: Save[] = [];
  const backend = { down: false };

  await openSettings(page, openFixture, '/settings/instructions', async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings')
      return Response.json({ ...settingsFixture, restartRequired: false });

    if (pathname === '/api/instructions' && request.method === 'POST') {
      const save = (await request.json()) as Save;

      saves.push(save);
      files = files.map((file) => (file.name === save.name ? { ...file, ...save } : file));

      return Response.json(files.find((file) => file.name === save.name));
    }

    if (pathname === '/api/instructions')
      return backend.down
        ? Response.json({ error: 'Backend restarting' }, { status: 503 })
        : Response.json(files);

    return undefined;
  });

  // The editor itself, not the stand-in drawn while its code loads.
  await expect(page.locator('.cm-content[contenteditable]').first()).toHaveText('Use Bun.');

  return { saves, backend };
};

const saveButton = (page: Page, name: string) =>
  page.getByRole('button', { name: `Save ${name}`, exact: true });

const editor = (page: Page, index: number) => page.locator('.cm-content').nth(index);

const type = async (page: Page, index: number, text: string) => {
  await editor(page, index).focus();
  await expect(editor(page, index)).toBeFocused();
  await page.keyboard.insertText(text);
};

const goToModels = (page: Page) =>
  page
    .locator('.settings-nav a')
    .filter({ hasText: /^\s*Models/ })
    .click();

const leaveHeld = async (page: Page) => {
  await goToModels(page);
  await expect(page.locator('.settings-leave-modal h2')).toHaveText('Leave this page?');
};

const keepEditing = async (page: Page) => {
  await page
    .locator('.settings-leave-modal button')
    .filter({ hasText: /^\s*Keep editing/ })
    .click();
  await expect(page.locator('.settings-leave-modal')).toHaveCount(0);
};

test('both files save through Settings, and an unsaved edit in either holds the page', async ({
  page,
  openFixture,
}) => {
  const { saves } = await open(page, openFixture, [LINKED, APPEND]);

  await expect(page.locator('.settings-section-description')).toHaveText([
    'Goes first in every conversation. More specific instructions win./profile/AGENTS.md → /home/.pi/agent/AGENTS.md',
    "Added to the end of every conversation's system prompt./profile/APPEND_SYSTEM.mdNo file yet; saving creates it.",
  ]);

  await type(page, 1, 'Sign off with a pun.');
  await expect(saveButton(page, 'APPEND_SYSTEM.md')).toBeEnabled();
  await type(page, 0, 'Prefer short replies. ');
  await expect(saveButton(page, 'AGENTS.md')).toBeEnabled();

  await leaveHeld(page);
  await keepEditing(page);

  await saveButton(page, 'AGENTS.md').click();
  await expect(saveButton(page, 'AGENTS.md')).toBeDisabled();
  expect(saves).toEqual([{ name: 'AGENTS.md', text: 'Prefer short replies. Use Bun.' }]);

  // APPEND_SYSTEM.md's edit still holds the page.
  await leaveHeld(page);
  await keepEditing(page);

  await saveButton(page, 'APPEND_SYSTEM.md').click();
  await expect(saveButton(page, 'APPEND_SYSTEM.md')).toBeDisabled();
  expect(saves.at(-1)).toEqual({ name: 'APPEND_SYSTEM.md', text: 'Sign off with a pun.' });

  // Both saved, the page lets go.
  await goToModels(page);
  await expect.poll(() => page.evaluate('router.state.location.pathname')).toBe('/settings/models');
});

test('a failed refetch keeps the editors and their unsaved text', async ({ page, openFixture }) => {
  const { backend } = await open(page, openFixture, [LINKED, APPEND]);

  await type(page, 0, 'Prefer short replies. ');
  await expect(saveButton(page, 'AGENTS.md')).toBeEnabled();

  backend.down = true;
  await page.evaluate(`queryClient.refetchQueries({ queryKey: ['instructions'] })`);
  await expect(page.locator('.notice-error').first()).toBeAttached();
  await expect(editor(page, 0)).toHaveText('Prefer short replies. Use Bun.');

  // The unsaved edit still holds the page.
  await leaveHeld(page);
});

for (const width of [1440, 390])
  test(`each file loads into its own bones, the editor at its size, without a shift at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    // One file there and one not yet, as they were last time.
    const files = [{ ...LINKED, target: undefined }, APPEND];

    await rememberCounts(page, {
      'instructions:AGENTS.md:missing': 0,
      'instructions:APPEND_SYSTEM.md:missing': 1,
    });

    const release = await openHeldSection(
      page,
      openFixture,
      'instructions',
      (request) =>
        new URL(request.url).pathname === '/api/instructions' ? Response.json(files) : undefined,
      { width },
    );

    await expect(page.locator('fieldset[aria-busy="true"] .markdown-editor')).toHaveCount(2);
    await expectSectionStill(page, release, [
      '.markdown-editor',
      '.settings-actions',
      '.settings-section-description',
    ]);
  });
