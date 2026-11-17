import type { Page } from '@playwright/test';
import type { CouncilFiles } from '@visor/shared/council-files';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentCheck, SubagentFile, SubagentFiles } from '@visor/shared/subagent-files';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';
import {
  expectSectionStill,
  keepDraggedHeights,
  openHeldSection,
  openSettings,
  rememberCounts,
  settingsScreenshot,
} from './settings-layout.fixture';
import { fakeSettings } from './settings-server.fixture';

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
  const backend = { down: false };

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

    if (pathname === '/api/council-files')
      return Response.json({ folders: [], files: [], limits: [] } satisfies CouncilFiles);

    if (!/^\/api\/(instructions|project-instructions|subagent-files)/u.test(pathname))
      return undefined;

    if (backend.down) return Response.json({ error: 'Backend restarting' }, { status: 503 });

    if (request.method === 'POST') return Response.json(post(pathname, await request.json()));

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

// A saved file opens on Preview, so typing goes to Write first.
const type = async (page: Page, text: string) => {
  await page.getByRole('tab', { name: 'Write' }).click();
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

const selected = (page: Page, name: string) =>
  expect(page.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');

test('a saved file or definition opens on Preview, and unsaved text or a new definition on Write', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { instructions: [LINKED], subagents: [REVIEWER] });

  await selected(page, 'Preview');
  await expect(page.locator('.markdown-editor-preview')).toContainText('Use Bun.');

  await row(page, 'Reviewer').click();
  await expect(page.locator('.instructions-editor h2')).toHaveText('Reviewer');
  await selected(page, 'Preview');

  // Back to a definition with unsaved text, it's on Write.
  await type(page, 'More. ');
  await row(page, 'AGENTS.md').click();
  await selected(page, 'Preview');
  await row(page, 'Reviewer').click();
  await selected(page, 'Write');

  // Saving keeps the file where the owner typed.
  await row(page, 'AGENTS.md').click();
  await type(page, 'Hi. ');
  await saveButton(page, 'AGENTS.md').click();
  await expect(saveButton(page, 'AGENTS.md')).toBeDisabled();
  await selected(page, 'Write');

  await page
    .locator('[data-setting-id="instructions.subagents"]')
    .getByRole('button', { name: 'New', exact: true })
    .click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Scout');
  await page.getByRole('button', { name: 'Add subagent' }).click();
  await expect(page.locator('.instructions-editor h2')).toHaveText('Scout');
  await selected(page, 'Write');

  // Saved, it's no longer new, so it opens on Preview like the rest.
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('More help.');
  await saveButton(page, 'Scout.md').click();
  await expect(saveButton(page, 'Scout.md')).toBeDisabled();
  await row(page, 'AGENTS.md').click();
  await row(page, 'Scout').click();
  await expect(page.locator('.instructions-editor h2')).toHaveText('Scout');
  await selected(page, 'Preview');
});

test('an AGENTS.md not made yet opens on Write', async ({ page, openFixture }) => {
  await open(page, openFixture, { instructions: [{ ...LINKED, state: 'missing', text: '' }] });

  await selected(page, 'Write');
});

test('with Vim on, i on a previewed file goes to Write and types', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { instructions: [LINKED] });
  await page.evaluate('setVimMode(true)');

  await page.getByRole('tab', { name: 'Preview' }).focus();
  await page.keyboard.press('i');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Hi. ');
  await expect(editor(page)).toHaveText('Hi. Use Bun.');
  await expect(saveButton(page, 'AGENTS.md')).toBeEnabled();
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

  await page
    .locator('[data-setting-id="instructions.subagents"]')
    .getByRole('button', { name: 'New', exact: true })
    .click();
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
      'instructions:AGENTS.md:empty': 0,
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

// Each part's size, weight and line height, as the page draws it.
const typeOf = (page: Page, selectors: Record<string, string>) =>
  page.evaluate(
    (parts) =>
      Object.fromEntries(
        Object.entries(parts).map(([part, selector]) => {
          const element = document.querySelector(selector);

          if (!element) throw new Error(`Nothing matches ${selector}.`);

          const { fontSize, fontWeight, lineHeight, fontFamily } = getComputedStyle(element);

          return [part, { fontSize, fontWeight, lineHeight, mono: fontFamily.includes('Mono') }];
        }),
      ),
    selectors,
  );

// Five of a project's own subagents and three every project gets, each in its own color and
// glyph, as on the owner's Mac.
const looked = (
  name: string,
  color: NonNullable<SubagentFile['look']>['color'],
  icon: string,
  file: Partial<SubagentFile> = {},
) => subagent({ name, look: { description: name, color, icon, enabled: true }, ...file });

const PROJECT_AGENTS = (
  [
    ['Backend', 'red', '\u{f048b}'],
    ['Explore', 'purple', '\u{f021e}'],
    ['Frontend', 'blue', '\u{f01c4}'],
    ['Reviewer', 'yellow', '\u{f0562}'],
    ['Test-Writer', 'green', '\u{f0668}'],
  ] as const
).map(([name, color, icon]) =>
  looked(`Pi-${name}`, color, icon, {
    scope: 'project',
    folder: 'pi',
    path: `${PROJECT}/.pi/agents/Pi-${name}.md`,
  }),
);

const GLOBAL_AGENTS = [
  looked('Coder', 'green', '\u{eac4}'),
  looked('Explore', 'purple', '\u{f021e}'),
  looked('Reviewer', 'yellow', '\u{f0562}'),
];

// The list's rhythm: a heading's room above it and its color, each row's height, and the room
// between two rows' names, in px.
const rhythm = (page: Page) =>
  page.evaluate(() => {
    const box = (element: Element | null | undefined) => {
      if (!element) throw new Error('The list is missing.');

      return element.getBoundingClientRect();
    };

    const rows = [...document.querySelectorAll('.instructions-list a.instructions-row')];
    const names = rows.map((each) => box(each.querySelector('.instructions-row-name')));
    const heading = document.querySelectorAll('.instructions-list h3')[2];
    const navRows = [...document.querySelectorAll('.settings-nav .settings-rows a')];

    return {
      row: Math.round(box(rows[1]).height),
      rowGap: Math.round(box(rows[2]).top - box(rows[1]).bottom),
      namePitch: Math.round((names[2]?.top ?? 0) - (names[1]?.top ?? 0)),
      headingAbove: Math.round(
        box(heading).top -
          Math.max(
            ...rows.map((each) => box(each).bottom).filter((bottom) => bottom <= box(heading).top),
          ),
      ),
      headingColor: getComputedStyle(heading as Element).color,
      navPitch: Math.round(box(navRows[2]).top - box(navRows[1]).top),
      navHeadingColor: getComputedStyle(
        document.querySelector('.settings-nav-groups h2') as Element,
      ).color,
    };
  });

test('the list reads apart: headings as labels, names at a row size, places one step smaller', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1288, height: 704 });
  await open(page, openFixture, {
    instructions: [LINKED],
    subagents: [...PROJECT_AGENTS, ...GLOBAL_AGENTS],
  });
  await page.getByRole('navigation', { name: 'Projects' }).getByRole('link').nth(1).click();
  await expect(row(page, 'Pi-Test-Writer')).toBeVisible();
  // The agents' colors come from the app's Tailwind theme, which this page doesn't build.
  await page.addStyleTag({
    content: `:root { ${['teal', 'blue', 'purple', 'yellow', 'red']
      .map((color) => `--color-one-${color}: var(--${color});`)
      .join(' ')} }`,
  });
  await page.evaluate(() => document.fonts.ready);
  // Both groups in view on a laptop's window.
  await page.locator('a.instructions-row').last().scrollIntoViewIfNeeded();
  await settingsScreenshot(page, 'instructions-list-sizes');

  const type = await typeOf(page, {
    heading: '.instructions-list h3',
    name: '.instructions-list a.instructions-row:not([aria-current]) .instructions-row-name',
    where: '.instructions-row-note',
    nav: '.settings-nav .settings-rows a:not([aria-current])',
    label: '.settings-nav-groups h2',
  });

  // A name at a Settings nav row's type, its place one step smaller and not mono, and the
  // headings as the nav labels its groups.
  expect(type.name).toEqual(type.nav);
  expect(type.where).toMatchObject({ fontSize: '12px', fontWeight: '400', mono: false });
  expect(type.heading).toEqual(type.label);

  // Rows with a nav row's room above and below each line, apart from each other, and more room
  // above a heading than between two rows.
  const sizes = await rhythm(page);

  expect(sizes.headingColor).toBe(sizes.navHeadingColor);
  expect(sizes).toMatchObject({
    row: 56,
    rowGap: 4,
    namePitch: 60,
    headingAbove: 20,
    navPitch: 40,
  });

  // At the owner's window, the whole list in view.
  await page.setViewportSize({ width: 2536, height: 1385 });
  await page.evaluate(() => document.fonts.ready);
  await settingsScreenshot(page, 'instructions-list-wide');
});

// How far the card stops above the page's bottom gutter, how far the open file's editor stops
// above what comes next (its actions, or a definition's check over them), how far the last of
// those stops above the card's inner bottom, and whether the page or the editor's text scrolls.
const fill = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('.settings-main');
    const card = document.querySelector('.instructions-panes');

    // The editor sits in its place, a wrapper with no box, so focus mode can take it.
    const next = document.querySelector(
      '.instructions-editor > .markdown-editor-place',
    )?.nextElementSibling;

    const panel = [
      ...document.querySelectorAll('.instructions-editor .markdown-editor-panel'),
    ].find((each) => each.getBoundingClientRect().height > 0);

    const scroller = panel?.querySelector('.cm-scroller') ?? panel;
    const column = document.querySelector('.instructions-editor');
    const last = column?.lastElementChild;

    if (!main || !card || !next || !panel || !scroller || !column || !last)
      throw new Error('The files are missing.');

    const bottom =
      main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom);

    return {
      card: Math.round(bottom - card.getBoundingClientRect().bottom),
      editor: Math.round(next.getBoundingClientRect().top - panel.getBoundingClientRect().bottom),
      foot: Math.round(
        column.getBoundingClientRect().bottom -
          parseFloat(getComputedStyle(column).paddingBottom) -
          last.getBoundingClientRect().bottom,
      ),
      height: Math.round(panel.getBoundingClientRect().height),
      pageScrolls: main.scrollHeight > main.clientHeight,
      textScrolls: scroller.scrollHeight > scroller.clientHeight,
    };
  });

const LONG = Array.from({ length: 120 }, (_, line) => `- Rule ${line + 1}.`).join('\n');

// The card reaches the gutter and the editor what follows it, the editor scrolling and the page not.
const FILLED = { card: 0, editor: 12, foot: 0, pageScrolls: false, textScrolls: true };

for (const [width, height] of [
  [1214, 756],
  [2024, 1260],
])
  test(`at ${width} × ${height} the files fill the page and the editor takes the rest of the card`, async ({
    page,
    openFixture,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, openFixture, {
      instructions: [{ ...LINKED, text: LONG }],
      subagents: [{ ...REVIEWER, text: `${definition('Reviewer')}\n${LONG}` }],
    });
    await page.evaluate(() => document.fonts.ready);
    expect(await fill(page)).toMatchObject(FILLED);

    if (width === 1214) await settingsScreenshot(page, 'instructions-fill');

    await page.getByRole('tab', { name: 'Preview' }).click();
    await expect(page.locator('.markdown-editor-preview')).toContainText('Rule 120.');
    expect(await fill(page)).toMatchObject(FILLED);

    // A definition, with its own line and actions, fills the same.
    await row(page, 'Reviewer').click();
    await expect(page.locator('.instructions-editor h2')).toHaveText('Reviewer');
    expect(await fill(page)).toMatchObject(FILLED);

    // And so does a project's own file, on its tab.
    await page.getByRole('navigation', { name: 'Projects' }).getByRole('link').nth(1).click();
    await expect(page.locator('.instructions-editor h2')).toHaveText('AGENTS.md');
    await expect(page.locator('.cm-content[contenteditable]')).toBeAttached();
    expect(await fill(page)).toMatchObject({ card: 0, editor: 12, foot: 0, pageScrolls: false });
  });

for (const [width, height] of [
  [2536, 1385],
  [1288, 704],
])
  test(`at ${width} × ${height} a height dragged before still fills, with Vim on, long or short`, async ({
    page,
    openFixture,
  }) => {
    await keepDraggedHeights(page);
    await page.setViewportSize({ width, height });
    await open(page, openFixture, {
      instructions: [{ ...LINKED, text: LONG }],
      subagents: [REVIEWER],
    });
    await page.evaluate('setVimMode(true)');
    await page.evaluate(() => document.fonts.ready);

    // On a laptop's window the card's room is a little under the editor's floor, so the editor
    // keeps that and the page scrolls the rest.
    const filled =
      width === 1288
        ? { editor: 12, foot: 0, height: 280, pageScrolls: true }
        : { card: 0, editor: 12, foot: 0, pageScrolls: false };

    // The kept height doesn't pin it, and the fill has no handle to keep another.
    expect(await fill(page)).toMatchObject(filled);
    await expect(page.getByRole('separator', { name: 'Resize editor' })).toBeHidden();

    if (width === 1288) await settingsScreenshot(page, 'fill-instructions');

    await page.getByRole('tab', { name: 'Preview' }).click();
    await expect(page.locator('.markdown-editor-preview')).toContainText('Rule 120.');
    expect(await fill(page)).toMatchObject(filled);

    // A short definition fills the same.
    await row(page, 'Reviewer').click();
    await expect(page.locator('.instructions-editor h2')).toHaveText('Reviewer');
    expect(await fill(page)).toMatchObject(filled);
  });

test('on a short window the editor keeps its minimum and the page scrolls', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1214, height: 520 });
  await open(page, openFixture, { instructions: [{ ...LINKED, text: LONG }] });
  expect(await fill(page)).toMatchObject({
    height: 280,
    editor: 12,
    pageScrolls: true,
    textScrolls: true,
  });
});

test('Agents directory sits under Subagents for every project, and saves as a setting beside an unsaved file', async ({
  page,
  openFixture,
}) => {
  const files = fakeFiles({ instructions: [LINKED], subagents: [REVIEWER] });
  const settings = fakeSettings(settingsFixture);
  let listReads = 0;

  await openSettings(page, openFixture, '/settings/instructions', (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return settings.handleRequest(request);

    if (pathname === '/api/subagent-files' && request.method === 'GET') listReads += 1;

    return files.handleRequest(request);
  });
  await expect(page.locator('.cm-content[contenteditable]')).toBeAttached();

  // Under the Subagents heading, over the list it fills.
  const folder = page.getByRole('textbox', { name: 'Agents directory' });
  const list = page.getByRole('navigation', { name: 'Files' });

  await expect(list.getByRole('textbox', { name: 'Agents directory' })).toHaveValue(
    settingsFixture.settings.agentsRoot,
  );

  // A file's edit and the folder's are kept apart: the file has its own Save, the folder the
  // page's Save bar, which saves the folder alone and reads the list again.
  await type(page, ' Always.');
  await folder.fill('/elsewhere/agents');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expect(saveButton(page, 'AGENTS.md')).toBeEnabled();

  const reads = listReads;

  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => settings.saves.length).toBe(1);
  expect(settings.saves[0]?.settings.agentsRoot).toBe('/elsewhere/agents');
  await expect.poll(() => listReads).toBeGreaterThan(reads);
  await expect(saveButton(page, 'AGENTS.md')).toBeEnabled();
  expect(files.sent).toEqual([]);

  // The unsaved file still holds the page.
  await leaveHeld(page);
  await keepEditing(page);

  // A project's tab has its own subagents, not every project's folder.
  await page.getByRole('navigation', { name: 'Projects' }).getByRole('link').nth(1).click();
  await expect(page.locator('.instructions-editor h2')).toHaveText('AGENTS.md');
  await expect(folder).toHaveCount(0);
});

test('a settings search for Agents directory opens Instructions and subagents on it', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { instructions: [LINKED] }, '?project=%2Fworkspace%2Fpi');
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('Agents directory');
  await page
    .getByRole('region', { name: 'Search results' })
    .getByRole('link', { name: 'Agents directory', exact: true })
    .click();
  await expect(page.getByRole('textbox', { name: 'Agents directory' })).toBeFocused();
});

test("when the subagents can't be read, Agents directory is still there to put right, and search finds it", async ({
  page,
  openFixture,
}) => {
  const files = fakeFiles({ instructions: [LINKED] });

  await openSettings(page, openFixture, '/settings/models', (request) =>
    new URL(request.url).pathname === '/api/subagent-files'
      ? Response.json({ error: "Visor can't read /missing/agents" }, { status: 500 })
      : files.handleRequest(request),
  );
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('Agents directory');
  await page
    .getByRole('region', { name: 'Search results' })
    .getByRole('link', { name: 'Agents directory', exact: true })
    .click();
  await expect(page.getByText("Visor can't read /missing/agents")).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Agents directory' })).toBeFocused();
});
