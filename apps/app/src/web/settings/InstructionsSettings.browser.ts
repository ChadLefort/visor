import type { Page } from '@playwright/test';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentCheck, SubagentFile, SubagentFiles } from '@visor/shared/subagent-files';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';
import {
  expectSectionStill,
  openHeldSection,
  openSettings,
  rememberCounts,
  settingsScreenshot,
} from './settings-layout.fixture';

const LINKED: InstructionsFile = {
  name: 'AGENTS.md',
  path: '/profile/AGENTS.md',
  target: '/home/.pi/agent/AGENTS.md',
  state: 'ready',
  writable: true,
  text: 'Use Bun.',
};

const PROJECT = '/workspace/pi';

const definition = (description: string) => `---\ndescription: ${description}\n---\nHelp.`;

const subagent = (file: Partial<SubagentFile> & Pick<SubagentFile, 'name'>): SubagentFile => ({
  scope: 'global',
  folder: 'pi',
  path: `/home/.pi/agent/agents/${file.name}.md`,
  writable: true,
  text: definition(file.name),
  look: { description: file.name, enabled: true },
  ...file,
});

const REVIEWER = subagent({
  name: 'Reviewer',
  target: '/dotfiles/agents/Reviewer.md',
  look: { description: 'Reviewer', color: 'yellow', model: 'openai/gpt', enabled: true },
});

const BROKEN = subagent({
  name: 'Scout',
  scope: 'project',
  folder: 'visor',
  path: `${PROJECT}/.visor/agents/Scout.md`,
  text: 'Find things.',
  look: undefined,
  error: 'Agent Scout requires YAML frontmatter.',
});

// Reads front matter the way the backend's check does, as far as these tests go.
const check = (name: string, text: string): SubagentCheck => {
  const description = /^---\ndescription: (.+)\n---/u.exec(text)?.[1];

  return description
    ? { look: { description, enabled: true } }
    : { error: `Agent ${name} requires YAML frontmatter.` };
};

type Sent = { path: string; body: Record<string, unknown> };

// These type into CodeMirror, which needs Chrome; a file Visor can't write and a project's list
// are in InstructionsSettings.test.tsx.

test.use({ viewport: { width: 1280, height: 1000 } });

type Backend = { instructions: InstructionsFile[]; subagents?: SubagentFile[] };

// A backend that keeps what it's sent: both instructions files and the definitions.
const fakeFiles = (initial: Backend) => {
  let instructions = initial.instructions;
  let subagents = initial.subagents ?? [];
  const sent: Sent[] = [];
  const backend: { down: boolean; held?: Promise<void> } = { down: false };

  const post = (path: string, body: Record<string, unknown>) => {
    const { name, text, to } = body as { name: string; text: string; to: string };
    const at = (file: SubagentFile) => file.name === name && file.folder === body.folder;

    sent.push({ path, body });

    if (path === '/api/instructions') {
      instructions = instructions.map((file) =>
        file.name === name ? { ...file, text, state: 'ready' } : file,
      );

      return instructions.find((file) => file.name === name);
    }

    if (path === '/api/subagent-files/check') return check(name, text);

    if (path === '/api/subagent-files/create') {
      const created = subagent({
        name,
        scope: body.project ? 'project' : 'global',
        folder: 'visor',
        path: `/profile/agents/${name}.md`,
        text,
        look: { description: name, enabled: true },
      });

      subagents = [...subagents, created];

      return created;
    }

    if (path === '/api/subagent-files/remove') {
      subagents = subagents.filter((file) => !at(file));

      return { ok: true };
    }

    const next = path.endsWith('/rename') ? { name: to } : { text, ...check(name, text) };

    subagents = subagents.map((file) => (at(file) ? { ...file, error: undefined, ...next } : file));

    return subagents.find((file) => file.name === (to ?? name));
  };

  const handleRequest = async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/settings')
      return Response.json({ ...settingsFixture, restartRequired: false });

    if (!/^\/api\/(instructions|project-instructions|subagent-files)/u.test(pathname))
      return undefined;

    if (backend.down) return Response.json({ error: 'Backend restarting' }, { status: 503 });

    if (request.method === 'POST') {
      const body = await request.json();

      // A held save waits; checking the front matter never does.
      if (!pathname.endsWith('/check')) await backend.held;

      return Response.json(post(pathname, body));
    }

    if (pathname === '/api/instructions') return Response.json(instructions);

    if (pathname === '/api/project-instructions')
      return Response.json({ ...LINKED, path: `${PROJECT}/AGENTS.md`, target: undefined });

    return Response.json({
      folders: [{ scope: 'global', folder: 'visor', path: '/profile/agents' }],
      files: subagents.filter((file) => searchParams.get('project') || file.scope === 'global'),
    } satisfies SubagentFiles);
  };

  return { handleRequest, sent, backend };
};

const open = async (page: Page, openFixture: OpenFixture, initial: Backend, at = '') => {
  const files = fakeFiles(initial);

  await openSettings(page, openFixture, `/settings/instructions${at}`, files.handleRequest);
  // The editor itself, not the stand-in drawn while its code loads.
  await expect(page.locator('.cm-content[contenteditable]')).toBeAttached();

  return files;
};

const saveButton = (page: Page, name: string) =>
  page.getByRole('button', { name: `Save ${name}`, exact: true });

const editor = (page: Page) => page.locator('.cm-content');

const row = (page: Page, name: string) =>
  page.locator('a.instructions-row').filter({ hasText: name }).first();

const type = async (page: Page, text: string) => {
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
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

test('the file saves, and an unsaved edit survives a look at another file and holds the page', async ({
  page,
  openFixture,
}) => {
  const { sent } = await open(page, openFixture, { instructions: [LINKED], subagents: [REVIEWER] });

  await expect(editor(page)).toHaveText('Use Bun.');
  await expect(page.locator('.instructions-editor .settings-section-description')).toHaveText(
    'Goes first in every conversation. More specific instructions win./profile/AGENTS.md → /home/.pi/agent/AGENTS.md',
  );

  await type(page, 'Prefer short replies. ');
  await expect(saveButton(page, 'AGENTS.md')).toBeEnabled();

  // Another file opens without a question, and the first keeps its text.
  await row(page, 'Reviewer').click();
  await expect(page.locator('.settings-leave-modal')).toHaveCount(0);
  await expect(page.locator('.instructions-editor h2')).toHaveText('Reviewer');
  await expect(row(page, 'AGENTS.md')).toContainText('Unsaved');
  await expect(
    page.locator('.page-tabs [aria-current="page"] .instructions-unsaved'),
  ).toBeAttached();

  await leaveHeld(page);
  await keepEditing(page);

  await row(page, 'AGENTS.md').click();
  await expect(editor(page)).toHaveText('Prefer short replies. Use Bun.');
  await saveButton(page, 'AGENTS.md').click();
  await expect(saveButton(page, 'AGENTS.md')).toBeDisabled();
  expect(sent.at(-1)?.body).toEqual({ name: 'AGENTS.md', text: 'Prefer short replies. Use Bun.' });
  await expect(row(page, 'AGENTS.md')).not.toContainText('Unsaved');
  await expect(page.locator('.instructions-unsaved')).toHaveCount(0);

  // Saved, the page lets go.
  await goToModels(page);
  await expect.poll(() => page.evaluate('router.state.location.pathname')).toBe('/settings/models');
});

test('a save that ends after a look away and more typing leaves the newer text unsaved', async ({
  page,
  openFixture,
}) => {
  const { sent, backend } = await open(page, openFixture, {
    instructions: [LINKED],
    subagents: [REVIEWER],
  });

  let release = () => {};

  backend.held = new Promise((resolve) => {
    release = resolve;
  });
  await type(page, 'Prefer short replies. ');
  await saveButton(page, 'AGENTS.md').click();
  await expect(page.getByRole('button', { name: 'Saving...' })).toBeAttached();

  await row(page, 'Reviewer').click();
  await row(page, 'AGENTS.md').click();
  await expect(editor(page)).toHaveText('Prefer short replies. Use Bun.');
  await type(page, 'Be kind. ');
  await expect(editor(page)).toHaveText('Be kind. Prefer short replies. Use Bun.');

  release();
  await expect.poll(() => sent.at(-1)?.body.text).toBe('Prefer short replies. Use Bun.');
  // Once the save's answer is in the cache, its success has run.
  await expect
    .poll(() =>
      page.evaluate(`queryClient.getQueryData(['instructions', 'files', null])?.[0]?.text`),
    )
    .toBe('Prefer short replies. Use Bun.');

  await expect(editor(page)).toHaveText('Be kind. Prefer short replies. Use Bun.');
  await expect(saveButton(page, 'AGENTS.md')).toBeEnabled();
  await expect(row(page, 'AGENTS.md')).toContainText('Unsaved');
});

test('a definition save that ends after a look away and more typing leaves the newer text unsaved', async ({
  page,
  openFixture,
}) => {
  const { sent, backend } = await open(
    page,
    openFixture,
    { instructions: [LINKED], subagents: [REVIEWER] },
    '?file=pi/Reviewer',
  );

  let release = () => {};
  const saved = `${definition('Reviewer')} Be brief.`;
  const newer = `${saved} Cite files.`;
  // CodeMirror draws each line apart, so its text has no line breaks.
  const shown = (text: string) => text.replaceAll('\n', '');

  backend.held = new Promise((resolve) => {
    release = resolve;
  });
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(' Be brief.');
  await expect(page.locator('.instructions-check')).toHaveText('Visor can read this definition.');
  await saveButton(page, 'Reviewer.md').click();
  await expect(page.getByRole('button', { name: 'Saving...' })).toBeAttached();

  await row(page, 'AGENTS.md').click();
  await row(page, 'Reviewer').click();
  await expect(editor(page)).toHaveText(shown(saved));
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(' Cite files.');
  await expect(editor(page)).toHaveText(shown(newer));

  release();
  await expect.poll(() => sent.at(-1)?.body.text).toBe(saved);
  // Once the list read again has the saved text, the save's success has run.
  await expect
    .poll(() =>
      page.evaluate(
        `queryClient.getQueryData(['instructions', 'subagents', null])?.files?.[0]?.text`,
      ),
    )
    .toBe(saved);
  await page.evaluate('new Promise((done) => requestAnimationFrame(() => done(null)))');

  await expect(editor(page)).toHaveText(shown(newer));
  await expect(saveButton(page, 'Reviewer.md')).toBeEnabled();
  await expect(row(page, 'Reviewer')).toContainText('Unsaved');
});

// Reviewer.md with a save held on its way, after a look at another file and back.
const heldReviewerSave = async (page: Page, openFixture: OpenFixture) => {
  const files = await open(
    page,
    openFixture,
    { instructions: [LINKED], subagents: [REVIEWER] },
    '?file=pi/Reviewer',
  );

  let release = () => {};

  files.backend.held = new Promise((resolve) => {
    release = resolve;
  });
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(' Be brief.');
  await expect(page.locator('.instructions-check')).toHaveText('Visor can read this definition.');
  await saveButton(page, 'Reviewer.md').click();
  await expect(page.getByRole('button', { name: 'Saving...' })).toBeAttached();
  await row(page, 'AGENTS.md').click();
  await row(page, 'Reviewer').click();
  await expect(page.locator('.instructions-editor h2')).toHaveText('Reviewer');

  return { ...files, release };
};

const WAITING = 'Delete and Rename wait until the save is done.';

test("a definition can't be deleted while its save is on its way, even after a look away", async ({
  page,
  openFixture,
}) => {
  const { release } = await heldReviewerSave(page, openFixture);
  const remove = page.getByRole('button', { name: 'Delete', exact: true });

  await expect(remove).toBeDisabled();
  await expect(remove).toHaveAccessibleDescription(WAITING);

  release();
  await expect(remove).toBeEnabled();
});

test("a definition can't be renamed while its save is on its way, even with its draft discarded", async ({
  page,
  openFixture,
}) => {
  const { release } = await heldReviewerSave(page, openFixture);
  const rename = page.getByRole('button', { name: 'Rename', exact: true });

  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(rename).toBeDisabled();
  await expect(rename).toHaveAccessibleDescription(WAITING);

  release();
  await expect(rename).toBeEnabled();
});

test('a failed refetch keeps the editor and its unsaved text', async ({ page, openFixture }) => {
  const { backend } = await open(page, openFixture, { instructions: [LINKED] });

  await type(page, 'Prefer short replies. ');
  await expect(saveButton(page, 'AGENTS.md')).toBeEnabled();

  backend.down = true;
  await page.evaluate(`queryClient.refetchQueries({ queryKey: ['instructions'] })`);
  await expect(page.locator('.notice-error').first()).toBeAttached();
  await expect(editor(page)).toHaveText('Prefer short replies. Use Bun.');

  // The unsaved edit still holds the page.
  await leaveHeld(page);
});

test("a definition with a mistake can't be saved until Visor can read it", async ({
  page,
  openFixture,
}) => {
  const { sent } = await open(
    page,
    openFixture,
    { instructions: [LINKED], subagents: [REVIEWER, BROKEN] },
    `?project=${encodeURIComponent(PROJECT)}&file=visor/Scout`,
  );

  await expect(page.locator('.instructions-editor h2')).toHaveText('Scout');
  await expect(page.locator('.notice-error')).toHaveText(
    "Agent Scout requires YAML frontmatter. No subagent from this folder loads until it's fixed.",
  );
  await expect(row(page, 'Scout')).toContainText('Has a mistake');

  await type(page, 'Still wrong. ');
  await expect(page.locator('.notice-error')).toBeAttached();
  await expect(saveButton(page, 'Scout.md')).toBeDisabled();

  // The front matter goes first, above what was typed.
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.insertText('---\ndescription: Finds things\n---\n');
  await expect(page.locator('.instructions-check')).toHaveText('Visor can read this definition.');
  await saveButton(page, 'Scout.md').click();
  await expect(saveButton(page, 'Scout.md')).toBeDisabled();
  expect(sent.at(-1)).toEqual({
    path: '/api/subagent-files',
    body: {
      project: PROJECT,
      folder: 'visor',
      name: 'Scout',
      text: '---\ndescription: Finds things\n---\nStill wrong. Find things.',
    },
  });
  await expect(row(page, 'Scout')).not.toContainText('Has a mistake');
});

test('a new definition is named, opens, renames and is deleted with what stays said', async ({
  page,
  openFixture,
}) => {
  const { sent } = await open(page, openFixture, {
    instructions: [LINKED],
    subagents: [REVIEWER],
  });

  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Its file goes in /profile/agents.');
  await page.getByRole('textbox', { name: 'Name' }).fill('Has spaces');
  await expect(page.getByRole('button', { name: 'Add subagent' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Name' }).fill('Scout');
  await page.getByRole('button', { name: 'Add subagent' }).click();

  await expect(page.locator('.instructions-editor h2')).toHaveText('Scout');
  await expect.poll(() => page.evaluate('router.state.location.search.file')).toBe('visor/Scout');
  expect(sent.at(-1)).toMatchObject({
    path: '/api/subagent-files/create',
    body: { folder: 'visor', name: 'Scout' },
  });

  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Pathfinder');
  await page.getByRole('button', { name: 'Rename', exact: true }).last().click();
  await expect(page.locator('.instructions-editor h2')).toHaveText('Pathfinder');

  // A linked definition's delete says the link goes and its file stays.
  await row(page, 'Reviewer').click();
  await expect(page.locator('.instructions-subagent')).toContainText(
    'Subagent for all projects on openai/gpt',
  );
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText(
    'The link at /home/.pi/agent/agents/Reviewer.md is removed. The file it points to, /dotfiles/agents/Reviewer.md, stays.',
  );
  await page.getByRole('button', { name: 'Delete subagent' }).click();
  await expect(row(page, 'Reviewer')).toHaveCount(0);
  await expect(page.locator('.instructions-editor h2')).toHaveText('AGENTS.md');
});

for (const width of [1440, 390])
  test(`the page loads into its own bones, the editor at its size, without a shift at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    // The file and a definition, as they were last time.
    const files = fakeFiles({
      instructions: [{ ...LINKED, target: undefined }],
      subagents: [REVIEWER],
    });

    await rememberCounts(page, {
      'instructions:files': 1,
      'instructions:subagents': 1,
      'instructions:AGENTS.md:missing': 0,
    });

    const release = await openHeldSection(page, openFixture, 'instructions', files.handleRequest, {
      width,
    });

    await expect(page.locator('[aria-busy="true"] .markdown-editor')).toHaveCount(1);
    await expectSectionStill(page, release, ['.markdown-editor', '.instructions-actions']);
    await settingsScreenshot(page, `instructions-${width}`);
  });

test('Vim reaches the list, the open file and its actions, and steps through the rows', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { instructions: [LINKED], subagents: [REVIEWER] });
  // An edit, so the file's actions are there to land on.
  await type(page, 'Prefer short replies. ');
  await page.evaluate('setVimMode(true)');
  await page.locator('.settings-nav a.active').focus();

  const focused = page.locator(':focus');

  await page.keyboard.press('Control+l');
  await expect(focused).toHaveText(/^AGENTS\.md/u);
  await page.keyboard.press('j');
  await expect(focused).toHaveText('New');
  await page.keyboard.press('j');
  await expect(focused).toHaveText(/^Reviewer/u);

  await page.keyboard.press('Control+l');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(focused).toHaveText('Discard');
  await page.keyboard.press('l');
  await expect(focused).toHaveText('Save AGENTS.md');
  await page.keyboard.press('Control+k');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Control+h');
  await expect(focused).toHaveText(/^Reviewer/u);
});
