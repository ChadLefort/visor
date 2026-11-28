/** @vitest-environment happy-dom */
import { expect, it, spyOn } from 'bun:test';

import { EditorView } from '@codemirror/view';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { CouncilDefinition } from '@visor/shared/council';
import type { JiraBoard } from '@visor/shared/jira-panel';
import { DELIVERY_BOARD } from '@visor/shared/jira-panel.fixture';
import type { SettingsSnapshot } from '@visor/shared/settings';
import {
  DEFAULT_WORKFLOW,
  type NamedWorkflow,
  RESEARCH_ONLY_WORKFLOW,
  withSplitLane,
  type WorkflowConfig,
  type WorkflowStage,
} from '@visor/shared/workflow-config';

import { settingsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';

// The default workflow with some stages changed by id.
const changed = (changes: Record<string, Partial<WorkflowStage>>): WorkflowConfig => ({
  ...DEFAULT_WORKFLOW,
  stages: DEFAULT_WORKFLOW.stages.map((stage) => ({ ...stage, ...changes[stage.id] })),
});

const instructionsOf = (id: string) =>
  DEFAULT_WORKFLOW.stages.find((stage) => stage.id === id)?.instructions ?? '';

const slot = (id: string) => ({ id, count: 1 });

// Every project's councils, which a stage names one of.
const COUNCILS: CouncilDefinition[] = [
  {
    name: 'co-review',
    source: 'pi',
    scope: 'global',
    path: '/prompts/co-review.md',
    lineup: { mode: 'review', workers: [slot('w1')], reviewers: [slot('r1')], digest: true },
  },
  {
    name: 'co-change',
    source: 'visor',
    scope: 'project',
    path: '/repo/.visor/councils/co-change.md',
    lineup: { mode: 'changes', workers: [slot('w1')], reviewers: [slot('r1')], digest: false },
  },
];

const open = async (
  workflow = DEFAULT_WORKFLOW,
  jiraBoard?: JiraBoard,
  more: Partial<SettingsSnapshot['settings']> = {},
) => {
  const saved: SettingsSnapshot['settings'][] = [];

  let snapshot: SettingsSnapshot = {
    ...settingsFixture,
    settings: {
      ...settingsFixture.settings,
      workflow,
      ...(jiraBoard ? { jiraBoard } : {}),
      ...more,
    },
    restartRequired: false,
  };

  const settings = await renderSettings('/settings/stages', async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings' && request.method === 'PUT') {
      const update = (await request.json()) as Pick<SettingsSnapshot, 'settings'>;

      saved.push(update.settings);
      snapshot = { ...snapshot, settings: update.settings, revision: snapshot.revision + 1 };

      return Response.json(snapshot);
    }

    if (pathname === '/api/settings') return Response.json(snapshot);

    if (pathname === '/api/councils') return Response.json({ councils: COUNCILS });

    return pathname.startsWith('/api/')
      ? Response.json({ error: 'Not here' }, { status: 404 })
      : undefined;
  });

  await waitFor(() => settings.element('[data-setting-id="stages.stage"] input'));
  // The canvas loads after the page. With no layout here it can't draw, so it shows the list.
  await waitFor(() => settings.element('.stage-canvas-frame .stage-list-item'));

  return { ...settings, saved };
};

type Page = Awaited<ReturnType<typeof open>>;

const button = (text: string, scope = '') =>
  [...document.querySelectorAll<HTMLButtonElement>(`${scope} button`)].find(
    (each) => each.textContent?.trim() === text || each.getAttribute('aria-label') === text,
  );

// The workflow row and the stage form both have Duplicate and Remove, so `scope` says whose.
const press = async (page: Page, text: string, scope?: string) => {
  const found = await waitFor(() => {
    const each = button(text, scope);

    if (!each) throw new Error(`No ${text} button.`);

    return each;
  });

  await page.user.click(found);
};

// Save sits in a bar that shows once there's something to save; absent or off, it can't save.
const canSave = () => button('Save workflow')?.disabled === false;

const STAGE_FORM = '[data-setting-id="stages.stage"]';

const listed = () =>
  [...document.querySelectorAll('.stage-list-item .stage-list-name')].map(
    (each) => each.textContent,
  );

const pickStage = async (page: Page, name: string) => {
  await page.clickText('.stage-list-item', `${listed().indexOf(name) + 1}${name}`);
  await waitFor(() =>
    expect(page.element('[data-setting-id="stages.stage"] h2').textContent).toBe(name),
  );
};

// A field in the picked stage's form, by its label.
const fieldNamed = (label: string) => {
  const field = [...document.querySelectorAll('[data-setting-id="stages.stage"] .field')].find(
    (each) => each.querySelector('label')?.textContent === label,
  );

  const control = field?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');

  if (!control) throw new Error(`No ${label} field.`);

  return control;
};

// What the agent is told, in the Markdown editor once its code has loaded, not its stand-in.
const toldEditor = () =>
  waitFor(() => {
    const dom = document.querySelector<HTMLElement>(
      '[data-setting-id="stages.stage"] .stage-form-instructions .cm-editor',
    );

    const view = dom && EditorView.findFromDOM(dom);

    if (!view) throw new Error('No instructions editor yet.');

    return view;
  });

const told = async () => (await toldEditor()).state.doc.toString();

// Writes into an editor as typing does, through the editor, so the form hears it as an edit.
const write = (view: EditorView, text: string) =>
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));

const tell = async (text: string) => write(await toldEditor(), text);

// The commands that check the work, in their code field once its code has loaded.
const commandsEditor = () =>
  waitFor(() => {
    const dom = document.querySelector<HTMLElement>(
      '[data-setting-id="stages.commands"] .cm-editor',
    );

    const view = dom && EditorView.findFromDOM(dom);

    if (!view) throw new Error('No commands editor yet.');

    return view;
  });

const commandsField = () => document.querySelector('[data-setting-id="stages.commands"]');

// The statuses' chips, by what they read and whether they're picked.
const statusChips = () =>
  [...document.querySelectorAll('[data-setting-id="stages.jira"] [aria-pressed]')].map((each) => ({
    name: each.textContent,
    pressed: each.getAttribute('aria-pressed') === 'true',
  }));

const statusChip = (name: string) => {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[data-setting-id="stages.jira"] [aria-pressed]'),
  ].find((each) => each.textContent?.startsWith(name));

  if (!found) throw new Error(`No ${name} chip.`);

  return found;
};

const rule = (page: Page, label: string) =>
  page.byText('[data-setting-id="stages.rules"] label', label);

const upload = async ({ user, element }: Page, contents: string) => {
  const input = element<HTMLInputElement>('[data-setting-id="stages.file"] input[type="file"]');

  await user.upload(input, new File([contents], 'workflow.json', { type: 'application/json' }));
};

const stageIds = (workflow: WorkflowConfig | undefined) => workflow?.stages.map((each) => each.id);

it('lists the default stages with their rules, and opens on the first', async () => {
  const page = await open();

  expect(listed()).toEqual(DEFAULT_WORKFLOW.stages.map((stage) => stage.name));
  expect(page.element('[data-setting-id="stages.stage"] h2').textContent).toBe('Research');
  expect(await told()).toBe(instructionsOf('research'));
  expect(page.byText('.stage-list-item', '3Reproduce').textContent).toContain('Can skip');
  expect(page.byText('.stage-list-item', '3Reproduce').textContent).toContain('Worktree');
  expect(page.byText('.stage-list-item', '7Publish').textContent).toContain('Needs PR');
  expect(page.byText('[data-setting-id="stages.stage"]', 'Research').textContent).toContain(
    'Every task starts here.',
  );
  // Nothing to save yet, so the save bar waits for an edit.
  expect(button('Save workflow')).toBeUndefined();
});

it('saves a changed stage, its commands and its rules', async () => {
  const page = await open();

  await pickStage(page, 'Review');

  await tell('Ask the `house-review` agent.');
  // A line for each command; an empty line between them isn't one.
  write(await commandsEditor(), 'bun run check\n  \nbun test\nbun run lint # fast');
  await page.user.click(rule(page, 'Wait for approval in Auto'));
  await page.user.click(rule(page, 'Jira tickets can move here'));
  await page.user.click(page.byText('[data-setting-id="stages.returns"] button', 'Validate'));

  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved).toHaveLength(1));

  expect(page.saved[0]?.workflow).toEqual(
    changed({
      review: {
        instructions: 'Ask the `house-review` agent.',
        commands: ['bun run check', 'bun test', 'bun run lint # fast'],
        requiresApproval: true,
        movesJira: true,
        returnsTo: ['implement'],
      },
    }),
  );
  await waitFor(() => expect(canSave()).toBe(false));
});

it('adds, duplicates, moves and removes stages, keeping where they go back to', async () => {
  const page = await open();

  await press(page, 'Add stage');
  await waitFor(() => expect(listed().at(-1)).toBe('New stage'));
  expect(page.element('[data-setting-id="stages.stage"] h2').textContent).toBe('New stage');

  const name = fieldNamed('Name');

  await page.user.clear(name);
  await page.user.type(name, 'Announce');

  await pickStage(page, 'Review');
  await press(page, 'Duplicate', STAGE_FORM);
  await waitFor(() => expect(listed()[6]).toBe('Review copy'));
  await press(page, 'Remove', STAGE_FORM);
  await waitFor(() => expect(listed()).not.toContain('Review copy'));

  await pickStage(page, 'Validate');
  await press(page, 'Move later');
  await waitFor(() => expect(listed().slice(4, 6)).toEqual(['Review', 'Validate']));

  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved).toHaveLength(1));

  const workflow = page.saved[0]?.workflow;

  expect(stageIds(workflow)?.slice(0, 8)).toEqual([
    'research',
    'branch',
    'reproduce',
    'implement',
    'review',
    'validate',
    'publish',
    'babysit',
  ]);
  // The new stage keeps the id it got when added, whatever it's renamed; review no longer comes
  // after validate.
  expect(workflow?.stages.at(-1)?.id).toMatch(/^stage-[a-z0-9]{8}$/);
  expect(workflow?.stages.at(-1)?.name).toBe('Announce');
  expect(workflow?.stages[4]?.returnsTo).toEqual(['implement']);
});

it('marks a field the workflow rejects, says why under it and keeps Save off', async () => {
  const page = await open();

  await pickStage(page, 'Validate');

  const commands = await commandsEditor();

  write(commands, 'x'.repeat(501));

  await waitFor(() => expect(commands.contentDOM.getAttribute('aria-invalid')).toBe('true'));
  expect(commandsField()?.textContent).toContain('Write up to 500 characters.');
  expect(page.element('.stage-form-instructions').textContent).not.toContain('Write up to');
  expect(canSave()).toBe(false);

  write(commands, Array.from({ length: 21 }, (_, index) => `bun run check-${index}`).join('\n'));
  await waitFor(() => expect(commandsField()?.textContent).toContain('List up to 20 commands.'));
  expect(canSave()).toBe(false);

  write(commands, '');
  await waitFor(() => expect(commands.contentDOM.getAttribute('aria-invalid')).toBeNull());
  await pickStage(page, 'Research');
  await page.user.click(rule(page, 'The first stage can leave it out'));
  await waitFor(() =>
    expect(page.element('[data-setting-id="stages.rules"]').textContent).toContain(
      'The first stage that runs plans the work',
    ),
  );
  expect(canSave()).toBe(false);
});

it('says under its switch when a stage that moves Jira tickets is made read-only', async () => {
  const page = await open();

  await pickStage(page, 'Babysit');
  await page.user.click(rule(page, 'Read-only'));

  await waitFor(() =>
    expect(page.element('[data-setting-id="stages.rules"]').textContent).toContain(
      'A read-only stage can’t move Jira tickets.',
    ),
  );
  expect(canSave()).toBe(false);

  await page.user.click(rule(page, 'Jira tickets can move here'));
  await waitFor(() => expect(canSave()).toBe(true));
});

it('imports a workflow file into the form, and Save keeps it', async () => {
  const page = await open();

  const imported: WorkflowConfig = {
    ...changed({ implement: { instructions: 'Follow the `team-style` skill.', name: 'Build' } }),
    jira: { moveTo: ['In Review'] },
    pullRequests: { draft: true },
  };

  await upload(page, JSON.stringify(imported));

  await waitFor(() => expect(listed()).toContain('Build'));
  expect(statusChips()).toEqual([{ name: 'In Review', pressed: true }]);
  expect(page.saved).toHaveLength(0);

  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved[0]?.workflow).toEqual(imported));
});

it('exports the form as a file Import reads', async () => {
  const page = await open();
  const files: Blob[] = [];

  const created = spyOn(URL, 'createObjectURL').mockImplementation((file) => {
    if (file instanceof Blob) files.push(file);

    return 'blob:workflow';
  });

  const revoked = spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const clicked = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

  try {
    await press(page, 'Export workflow file');
    await waitFor(() => expect(files).toHaveLength(1));
    expect(JSON.parse(await (files[0] ?? new Blob()).text())).toEqual(DEFAULT_WORKFLOW);
  } finally {
    created.mockRestore();
    revoked.mockRestore();
    clicked.mockRestore();
  }
});

it('says what is wrong with a file that is not a workflow, and keeps the form', async () => {
  const page = await open();
  const notice = () => page.element('[data-setting-id="stages.file"] .notice-error').textContent;

  await upload(page, '{ nope');
  await waitFor(() => expect(notice()).toContain("That file isn't JSON."));

  await upload(page, JSON.stringify(changed({ research: { skippable: true } })));
  await waitFor(() =>
    expect(notice()).toStartWith('That file isn\'t a Visor workflow. Research "The first stage'),
  );
  expect(listed()).toEqual(DEFAULT_WORKFLOW.stages.map((stage) => stage.name));
  expect(canSave()).toBe(false);
});

it('refuses a file too big to read and a workflow too long to save', async () => {
  const page = await open();
  const notice = () => page.element('[data-setting-id="stages.file"] .notice-error').textContent;

  await upload(page, ' '.repeat(64 * 1024 + 1));
  await waitFor(() => expect(notice()).toStartWith('That file is too big for a workflow'));

  const long = changed(
    Object.fromEntries(
      DEFAULT_WORKFLOW.stages.map((stage) => [stage.id, { instructions: 'x'.repeat(4000) }]),
    ),
  );

  await upload(page, JSON.stringify(long));
  await waitFor(() =>
    expect(notice()).toBe(
      "That file isn't a Visor workflow. The workflow is too long to save. Shorten the instructions: all of it fits in about 24,000 characters.",
    ),
  );
  expect(canSave()).toBe(false);
});

it('keeps Save off while the edited workflow is too long to save, and says so', async () => {
  const page = await open();

  for (const name of ['Research', 'Branch', 'Implement', 'Review']) {
    await pickStage(page, name);

    await tell('x'.repeat(7000));
  }

  await waitFor(() =>
    expect(page.element('.settings-save .notice-error').textContent).toStartWith(
      'The workflow is too long to save.',
    ),
  );
  expect(canSave()).toBe(false);
  expect(page.saved).toHaveLength(0);
});

it('fills in the default workflow, and Discard goes back to the saved one', async () => {
  const own = changed({ research: { instructions: 'Read the `team-intake` skill.' } });
  const page = await open(own);

  expect(await told()).toBe('Read the `team-intake` skill.');

  await press(page, 'Use the default workflow');
  await waitFor(async () => expect(await told()).toBe(instructionsOf('research')));
  expect(canSave()).toBe(true);

  await press(page, 'Discard');
  await waitFor(async () => expect(await told()).toBe('Read the `team-intake` skill.'));
  expect(canSave()).toBe(false);
  expect(page.saved).toHaveLength(0);
});

it('asks before leaving an edit made after a save in the same visit', async () => {
  const own = changed({ research: { instructions: 'Read the `team-intake` skill.' } });
  const page = await open();

  await upload(page, JSON.stringify(own));
  await waitFor(() => expect(canSave()).toBe(true));
  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  await waitFor(() => expect(canSave()).toBe(false));

  await press(page, 'Add stage');
  await waitFor(() => expect(canSave()).toBe(true));

  await page.clickText('.settings-nav a', 'Projects');
  await waitFor(() =>
    expect(page.element('.settings-leave-modal h2').textContent).toBe('Leave this page?'),
  );
  expect(page.path()).toBe('/settings/stages');
});

it('marks the settings search links to, so a result lands on its control', async () => {
  const page = await open();

  expect(page.element('[data-setting-id="stages.draft"] input[role="switch"]')).toBeDefined();
  expect(page.element('[data-setting-id="stages.commands"] .cm-content')).toBeDefined();
  expect(page.element('[data-setting-id="stages.list"] ol')).toBeDefined();
  expect(page.element('[data-setting-id="stages.rules"] input[role="switch"]')).toBeDefined();
});

it('offers only earlier stages that can change files to go back to', async () => {
  const page = await open();

  const choices = () =>
    [...document.querySelectorAll('[data-setting-id="stages.returns"] button')].map(
      (each) => each.textContent,
    );

  await pickStage(page, 'Publish');
  expect(choices()).toEqual(['Reproduce', 'Implement', 'Validate', 'Review']);

  await pickStage(page, 'Branch');
  expect(choices()).toEqual([]);
  expect(page.element('[data-setting-id="stages.returns"]').textContent).toContain(
    'nothing to go back to',
  );
});

it('shows the limit under the instructions when they say too much', async () => {
  const page = await open();

  await tell('x'.repeat(8001));
  await waitFor(() =>
    expect(page.element('.stage-form-instructions').textContent).toContain(
      'Write up to 8000 characters.',
    ),
  );
  expect(canSave()).toBe(false);
});

// A board read from Jira, which the built-in one isn't.
const board: JiraBoard = { ...DELIVERY_BOARD, id: 7 };

const addStatus = (page: Page, typed: string) =>
  page.user.type(page.getByRole('textbox', { name: 'Add status' }), typed);

const savedMoveTo = (page: Page) => page.saved.at(-1)?.workflow.jira.moveTo;

it("picks from the board's statuses, in board order, and none picked is any status", async () => {
  const page = await open(DEFAULT_WORKFLOW, board);

  expect(statusChips()).toEqual(
    ['To Do', 'In Progress', 'In Review', 'In QA', 'QA Passed', 'Ready to Release'].map((name) => ({
      name,
      pressed: false,
    })),
  );

  await page.user.click(statusChip('Ready to Release'));
  await page.user.click(statusChip('In Review'));
  await press(page, 'Save workflow');
  await waitFor(() => expect(savedMoveTo(page)).toEqual(['In Review', 'Ready to Release']));

  await page.user.click(statusChip('In Review'));
  await page.user.click(statusChip('Ready to Release'));
  await press(page, 'Save workflow');
  await waitFor(() => expect(savedMoveTo(page)).toEqual([]));
});

it('keeps a saved status the board lacks as a picked chip, until it is taken off', async () => {
  const workflow = { ...DEFAULT_WORKFLOW, jira: { moveTo: ['Shipped', 'in review'] } };
  const page = await open(workflow, board);

  // Picked in any case on the board, spelled as saved; the other marked, after the board's.
  expect(statusChips().filter(({ pressed }) => pressed)).toEqual([
    { name: 'in review', pressed: true },
    { name: 'Shippednot on the board', pressed: true },
  ]);

  await page.user.click(statusChip('Shipped'));
  await waitFor(() => expect(statusChips().map(({ name }) => name)).not.toContain('Shipped'));
  await press(page, 'Save workflow');
  await waitFor(() => expect(savedMoveTo(page)).toEqual(['in review']));
});

it('adds statuses by name, as the board spells them, once whatever the case', async () => {
  const page = await open(DEFAULT_WORKFLOW, board);

  await addStatus(page, 'Blocked, in qa,{Enter}');
  await addStatus(page, 'blocked{Enter}');
  await addStatus(page, 'Deployed{Enter}');

  // Enter adds the status rather than saving the workflow.
  expect(page.saved).toHaveLength(0);
  await press(page, 'Save workflow');
  await waitFor(() => expect(savedMoveTo(page)).toEqual(['In QA', 'Blocked', 'Deployed']));
});

it('with no board from Jira, the statuses are only the ones added by name', async () => {
  const workflow = { ...DEFAULT_WORKFLOW, jira: { moveTo: ['In Review'] } };
  const page = await open(workflow);

  expect(statusChips()).toEqual([{ name: 'In Review', pressed: true }]);

  await addStatus(page, 'Done{Enter}');
  await waitFor(() => expect(statusChips()).toHaveLength(2));
  await page.user.click(statusChip('In Review'));
  await press(page, 'Save workflow');
  await waitFor(() => expect(savedMoveTo(page)).toEqual(['Done']));
});

// A workflow of the owner's own beside the default: its stages after Research.
const hotfix: NamedWorkflow = {
  id: 'hotfix',
  name: 'Hotfix',
  stages: DEFAULT_WORKFLOW.stages.filter((stage) => stage.id !== 'research'),
};

// The workflows' tabs, not the Markdown editor's Write and Preview below them.
const workflowTabs = () =>
  within(screen.getByRole('tablist', { name: 'Workflows' })).getAllByRole('tab');

const tab = (name: string) => {
  const found = workflowTabs().find((each) => each.textContent === name);

  if (!found) throw new Error(`No ${name} tab.`);

  return found;
};

const tabNames = () => workflowTabs().map((each) => each.textContent);

const pickWorkflow = async (page: Page, name: string) => {
  await page.user.click(tab(name));
  await waitFor(() => expect(tab(name).getAttribute('aria-selected')).toBe('true'));
};

const savedNames = (page: Page) =>
  page.saved.at(-1)?.workflows?.map(({ id, name }) => ({ id, name }));

it('shows each workflow’s stages, the default first, and Research only’s own reset', async () => {
  const page = await open();

  expect(tabNames()).toEqual(['Default', 'Research only']);
  expect(tab('Default').getAttribute('aria-selected')).toBe('true');

  await pickWorkflow(page, 'Research only');
  await waitFor(() => expect(listed()).toEqual(['Research']));
  expect(await told()).toBe(RESEARCH_ONLY_WORKFLOW.stages[0]?.instructions);
  expect(button('Use the default workflow')).toBeUndefined();

  // Its own reset takes back an edit to its stages.
  await tell('Only read.');
  await waitFor(() => expect(canSave()).toBe(true));
  await press(page, 'Use the shipped Research only');
  await waitFor(async () =>
    expect(await told()).toBe(RESEARCH_ONLY_WORKFLOW.stages[0]?.instructions),
  );
  await waitFor(() => expect(canSave()).toBe(false));

  await pickWorkflow(page, 'Default');
  await waitFor(() => expect(listed()).toEqual(DEFAULT_WORKFLOW.stages.map((stage) => stage.name)));
});

it('saves the default alone until a workflow beside it changes', async () => {
  const page = await open();

  await pickStage(page, 'Review');
  await tell('Ask the `house-review` agent.');
  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  // Untouched, the shipped workflows go on following what Visor ships.
  expect(page.saved[0]).not.toHaveProperty('workflows');

  await pickWorkflow(page, 'Research only');
  await tell('Only read.');
  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved).toHaveLength(2));
  expect(page.saved[1]?.workflows).toEqual([
    {
      ...RESEARCH_ONLY_WORKFLOW,
      stages: [{ ...RESEARCH_ONLY_WORKFLOW.stages[0], instructions: 'Only read.' }],
    },
  ]);
  expect(page.saved[1]?.workflow).toEqual(page.saved[0]?.workflow);
});

const shownWorkflow = () =>
  workflowTabs().find((each) => each.getAttribute('aria-selected') === 'true')?.textContent;

const renameTo = async (page: Page, name: string) => {
  await press(page, `Rename ${shownWorkflow()}`);

  const field = await screen.findByRole('textbox', { name: 'Workflow name' });

  await page.user.clear(field);
  await page.user.type(field, name);
  await page.user.click(screen.getByRole('button', { name: 'Rename' }));

  return field;
};

it('adds, renames, copies and removes workflows, and saves them all with Save workflow', async () => {
  const page = await open();

  await press(page, 'New workflow');
  await waitFor(() => expect(tab('New workflow').getAttribute('aria-selected')).toBe('true'));
  // A new workflow starts as a copy of the default's stages.
  expect(listed()).toEqual(DEFAULT_WORKFLOW.stages.map((stage) => stage.name));

  await renameTo(page, 'Hotfix');
  await waitFor(() => expect(tabNames()).toEqual(['Default', 'Research only', 'Hotfix']));

  await press(page, 'Duplicate Hotfix');
  await waitFor(() => expect(tab('Hotfix copy').getAttribute('aria-selected')).toBe('true'));
  await press(page, 'Remove Hotfix copy');

  const dialog = await screen.findByRole('alertdialog', { name: 'Remove Hotfix copy?' });

  await page.user.click(within(dialog).getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(tabNames()).toEqual(['Default', 'Research only', 'Hotfix']));
  expect(tab('Default').getAttribute('aria-selected')).toBe('true');
  expect(page.saved).toHaveLength(0);

  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  // Renamed, it keeps the id its first name gave it.
  expect(savedNames(page)?.map(({ name }) => name)).toEqual(['Research only', 'Hotfix']);
  expect(savedNames(page)?.[1]?.id).toMatch(/^new-workflow-[a-z0-9]{8}$/);
  expect(page.saved[0]?.workflows?.[1]?.stages).toEqual(DEFAULT_WORKFLOW.stages);
  expect(page.saved[0]?.workflow).toEqual(DEFAULT_WORKFLOW);
});

it('refuses a name another workflow has, and says so on the name field', async () => {
  const page = await open(DEFAULT_WORKFLOW, undefined, {
    workflows: [RESEARCH_ONLY_WORKFLOW, hotfix],
  });

  await pickWorkflow(page, 'Research only');

  const field = await renameTo(page, 'hotfix');

  await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'));
  expect(field.closest('.field')?.textContent).toContain('Another workflow has this name.');
  expect(tabNames()).toEqual(['Default', 'Research only', 'Hotfix']);
  expect(button('Save workflow')).toBeUndefined();
});

it('sends the Jira keys of a removed workflow back to the default, in the same save', async () => {
  const page = await open(DEFAULT_WORKFLOW, undefined, {
    workflows: [RESEARCH_ONLY_WORKFLOW, hotfix],
    jiraWorkflows: { TEST: 'hotfix', OPS: 'research-only' },
  });

  await pickWorkflow(page, 'Hotfix');
  await waitFor(() => expect(listed()[0]).toBe('Branch'));
  await press(page, 'Remove Hotfix');

  const dialog = await screen.findByRole('alertdialog', { name: 'Remove Hotfix?' });

  expect(dialog.textContent).toContain('TEST tickets will follow Default too.');
  expect(dialog.textContent).not.toContain('OPS');
  await page.user.click(within(dialog).getByRole('button', { name: 'Remove' }));
  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  expect(savedNames(page)).toEqual([{ id: 'research-only', name: 'Research only' }]);
  expect(page.saved[0]?.jiraWorkflows).toEqual({ OPS: 'research-only' });
});

it('imports only a file’s stages into a workflow beside the default, which keeps the default’s rules', async () => {
  const page = await open(DEFAULT_WORKFLOW, board);

  const file = {
    stages: hotfix.stages,
    jira: { moveTo: ['In Review'] },
    pullRequests: { draft: true },
  };

  await pickWorkflow(page, 'Research only');
  await upload(page, JSON.stringify(file));
  await waitFor(() => expect(listed()[0]).toBe('Branch'));
  expect(statusChips().filter(({ pressed }) => pressed)).toEqual([]);

  await press(page, 'Save workflow');
  await waitFor(() => expect(page.saved).toHaveLength(1));
  expect(page.saved[0]?.workflow).toEqual(DEFAULT_WORKFLOW);
  expect(page.saved[0]?.workflows?.[0]).toEqual({
    ...RESEARCH_ONLY_WORKFLOW,
    stages: hotfix.stages,
  });
});

it('says under the workflows when copies of the default grow too long to save together', async () => {
  const page = await open();

  // Each new workflow is a whole copy of the default's stages: five fit beside Research only.
  for (let count = 0; count < 6; count++) await press(page, 'New workflow');

  await waitFor(() => expect(tabNames()).toHaveLength(8));
  await waitFor(() =>
    expect(page.element('.stage-workflows').textContent).toContain(
      'The workflows are too long to save together.',
    ),
  );
  expect(canSave()).toBe(false);
});

// A lane of the rail, by its label, as the stages' names in it.
const lane = (label: string) =>
  [...screen.getByRole('list', { name: label }).querySelectorAll('.stage-list-name')].map(
    (each) => each.textContent,
  );

it('with Orchestrator on, forks the rail into Do it here and Split it, and nothing counts as edited', async () => {
  const view = await open(DEFAULT_WORKFLOW, undefined, { orchestrator: true });

  await waitFor(() => expect(lane('Split it')).toEqual(['Split', 'Run', 'Combine']));
  expect(lane('Do it here')).toEqual(['Branch', 'Reproduce', 'Implement']);
  expect(lane('Then')).toEqual(['Validate', 'Review', 'Publish', 'Babysit']);
  expect(view.byText('.stage-list-item', '2Split').textContent).toContain('Waits for Start');
  expect(button('Save workflow')).toBeUndefined();
});

it('edits what a split lane stage does and where its runs hand back, and keeps it in the lane', async () => {
  const view = await open(DEFAULT_WORKFLOW, undefined, { orchestrator: true });

  await view.clickText('.stage-list-item', '3Run');
  await waitFor(() => expect(view.element(`${STAGE_FORM} h2`).textContent).toBe('Run'));

  const form = within(view.element(STAGE_FORM));

  expect(form.getByRole('radio', { name: 'Starts runs' })).toHaveProperty('checked', true);
  expect(button('Remove', STAGE_FORM)?.disabled).toBe(true);
  expect(button('Duplicate', STAGE_FORM)?.disabled).toBe(true);

  await view.user.click(form.getByRole('button', { name: /A run hands back after/ }));
  await view.user.click(await screen.findByRole('option', { name: 'Implement' }));
  await press(view, 'Save workflow');
  await waitFor(() => expect(view.saved).toHaveLength(1));
  expect(view.saved[0]?.workflow.stages.find((stage) => stage.id === 'run')?.handsBackAfter).toBe(
    'implement',
  );

  // Doing the work itself leaves the lane without runs, which it says on the lane's first stage.
  await view.user.click(form.getByRole('radio', { name: 'The work itself' }));
  await waitFor(() =>
    expect(view.element('.settings-save .notice-error').textContent).toContain(
      'The split lane needs a stage that waits for Start and one that starts runs.',
    ),
  );
  expect(canSave()).toBe(false);
});

it('with Orchestrator off, saves the owner’s hidden split lane back where it was', async () => {
  const lane = withSplitLane(DEFAULT_WORKFLOW.stages);
  const view = await open({ ...DEFAULT_WORKFLOW, stages: lane });

  expect(listed()).toEqual(DEFAULT_WORKFLOW.stages.map((stage) => stage.name));

  await pickStage(view, 'Review');
  await tell('Ask the `house-review` agent.');
  await press(view, 'Save workflow');
  await waitFor(() => expect(view.saved).toHaveLength(1));
  expect(view.saved[0]?.workflow.stages.map((stage) => stage.id)).toEqual(
    lane.map((stage) => stage.id),
  );

  const validate = view.saved[0]?.workflow.stages.find((stage) => stage.id === 'validate');

  expect(validate?.returnsTo).toEqual(['implement', 'run', 'combine']);
});

it('names a council on a stage from every project’s, tags it, and shows one that’s gone', async () => {
  const view = await open(changed({ validate: { council: 'gone' } }));

  expect(view.byText('.stage-list-item', '5Validate').textContent).toContain('Council');

  await pickStage(view, 'Review');

  const form = within(view.element(STAGE_FORM));

  await view.user.click(form.getByRole('button', { name: /Council/ }));
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
    'None',
    'co-review (reviews)',
    'co-change (makes changes)',
  ]);
  await view.user.click(screen.getByRole('option', { name: 'co-change (makes changes)' }));
  expect(view.byText('.stage-list-item', '6Review').textContent).toContain('Council');
  expect(
    form.getByText(
      'Visor proposes this council when work reaches the stage. In Auto it starts by itself.',
    ),
  ).toBeDefined();

  await press(view, 'Save workflow');
  await waitFor(() => expect(view.saved).toHaveLength(1));
  expect(view.saved[0]?.workflow.stages.find((stage) => stage.id === 'review')?.council).toBe(
    'co-change',
  );

  await pickStage(view, 'Validate');
  expect(
    within(view.element(STAGE_FORM)).getByRole('button', { name: /Council/ }).textContent,
  ).toContain('gone (missing)');
});
