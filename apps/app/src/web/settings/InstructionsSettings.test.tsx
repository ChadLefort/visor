/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { waitFor } from '@testing-library/react';
import type { CouncilFile, CouncilFiles } from '@visor/shared/council-files';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentFile, SubagentFiles } from '@visor/shared/subagent-files';

import { settingsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';

const PROJECT = '/workspace/pi';

const subagent = (file: Partial<SubagentFile> & Pick<SubagentFile, 'name'>): SubagentFile => ({
  scope: 'global',
  folder: 'pi',
  path: `/home/.pi/agent/agents/${file.name}.md`,
  writable: true,
  text: `---\ndescription: ${file.name}\n---\nHelp.`,
  look: { description: file.name, enabled: true },
  ...file,
});

const council = (file: Partial<CouncilFile> & Pick<CouncilFile, 'name'>): CouncilFile => ({
  scope: 'global',
  folder: 'pi',
  file: `co/${file.name}`,
  path: `/home/.pi/agent/prompts/co/${file.name}.md`,
  writable: true,
  text: `---\nbestOfN:\n  workers:\n    - count: 2\n---\nReview $@`,
  look: {
    lineup: {
      mode: 'review',
      digest: true,
      workers: [{ id: 'w1', count: 2, model: { provider: 'anthropic', modelId: 'opus' } }],
      reviewers: [{ id: 'r1', agent: 'Reviewer', count: 1 }],
    },
  },
  ...file,
});

const AGENTS: InstructionsFile = {
  name: 'AGENTS.md',
  path: '/profile/AGENTS.md',
  state: 'ready',
  writable: true,
  text: 'Be brief.',
};

// Settings with the instructions files and definitions a test gives, for every project or one.
const render = (
  at: string,
  files: {
    instructions: InstructionsFile[];
    project?: InstructionsFile;
    subagents?: SubagentFile[];
    councils?: Partial<CouncilFiles>;
  },
  posted: { path: string; body: unknown }[] = [],
) =>
  renderSettings(at, async (request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/settings')
      return Response.json({ ...settingsFixture, restartRequired: false });

    if (pathname === '/api/instructions') return Response.json(files.instructions);

    if (pathname === '/api/project-instructions') return Response.json(files.project);

    if (request.method === 'POST' && pathname === '/api/council-files/create') {
      const body = (await request.json()) as { name: string };

      posted.push({ path: pathname, body });

      return Response.json(council({ name: body.name, file: body.name, folder: 'visor' }));
    }

    if (pathname === '/api/council-files')
      return Response.json({
        folders: [{ scope: 'global', folder: 'visor', path: '/profile/councils' }],
        files: [],
        limits: [],
        ...files.councils,
      } satisfies CouncilFiles);

    if (pathname === '/api/subagent-files') {
      const all = files.subagents ?? [];
      const project = searchParams.get('project');

      return Response.json({
        folders: [],
        files: project ? all : all.filter((file) => file.scope === 'global'),
      } satisfies SubagentFiles);
    }

    return pathname.startsWith('/api/')
      ? Response.json({ error: 'Not here' }, { status: 404 })
      : undefined;
  });

const texts = (selector: string) =>
  [...document.querySelectorAll(selector)].map((element) => element.textContent);

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.textContent === name,
  );

it('a file Visor cannot write says so, and its edits cannot be saved', async () => {
  const { element } = await render('/settings/instructions', {
    instructions: [
      {
        name: 'AGENTS.md',
        path: '/profile/AGENTS.md',
        state: 'missing',
        writable: false,
        text: '',
      },
    ],
  });

  await waitFor(() => element('.notice-error'));
  expect(element('.notice-error').textContent).toBe(
    "Visor can't write /profile/AGENTS.md, so changes can't be saved.",
  );
  expect(texts('.instructions-editor .settings-section-description')).toEqual([
    'Goes first in every conversation. More specific instructions win./profile/AGENTS.mdNo file yet; saving creates it.',
  ]);
  expect(button('Save AGENTS.md')?.disabled).toBe(true);
  expect(texts('.instructions-row')).toEqual(['AGENTS.mdGoes first']);
  expect(texts('.instructions-list-empty')).toEqual(['None yet.', 'None yet.']);
});

it("a project lists its own definitions over every project's, and opens one with a mistake", async () => {
  const { element } = await render(
    `/settings/instructions?project=${encodeURIComponent(PROJECT)}&file=pi/Reviewer`,
    {
      instructions: [],
      project: {
        name: 'AGENTS.md',
        path: `${PROJECT}/AGENTS.md`,
        state: 'ready',
        writable: true,
        text: 'Use Bun.',
      },
      subagents: [
        subagent({ name: 'Coder' }),
        subagent({ name: 'Reviewer', replaced: true }),
        subagent({
          name: 'Reviewer',
          scope: 'project',
          path: `${PROJECT}/.pi/agents/Reviewer.md`,
          text: 'No front matter.',
          look: undefined,
          error: 'Agent Reviewer requires YAML frontmatter.',
          replaces: true,
        }),
      ],
    },
  );

  await waitFor(() => element('.instructions-editor h2'));
  expect(texts('.page-tabs .segment')).toEqual(['All projects', 'Visor project']);
  expect(element('.page-tabs [aria-current="page"]').textContent).toBe('Visor project');
  expect(texts('.instructions-list h3')).toEqual([
    'Instructions',
    'Subagents in Visor project',
    'From all projects',
    'Councils in Visor project',
  ]);
  expect(texts('.instructions-row')).toEqual([
    "AGENTS.mdAt the project's root",
    'Reviewer.pi/agentsHas a mistake',
    'CoderAgents directory',
    'ReviewerAgents directoryReplaced',
  ]);
  expect(element('.instructions-row[aria-current="page"]').textContent).toContain('Has a mistake');
  expect(element('.instructions-editor h2').textContent).toBe('Reviewer');
  expect(element('.notice-error').textContent).toBe(
    "Agent Reviewer requires YAML frontmatter. No subagent from this folder loads until it's fixed.",
  );
  expect(texts('.instructions-editor .settings-section-description')).toEqual([
    `${PROJECT}/.pi/agents/Reviewer.md`,
    'It replaces the Reviewer from a folder below this one.',
    "Saving changes the file in your checkout. New worktrees get it once it's committed.",
  ]);
  expect(button('Save Reviewer.md')?.disabled).toBe(true);
  // A definition every project gets opens where it lives, not under this project.
  expect(
    [...document.querySelectorAll<HTMLAnchorElement>('a.instructions-row')].at(-1)?.search,
  ).toBe('?file=pi%2FReviewer');
});

it('lists councils after subagents, and opens one on its preview with what it runs above', async () => {
  const { element } = await render('/settings/instructions?file=council/pi/co/co-review', {
    instructions: [AGENTS],
    councils: {
      files: [
        council({ name: 'co-review', replaced: true }),
        council({
          name: 'co-review',
          folder: 'visor',
          file: 'co-review',
          path: '/profile/councils/co-review.md',
          replaces: true,
        }),
      ],
      limits: [
        {
          scope: 'global',
          folder: 'pi',
          path: '/home/.pi/agent/prompts',
          problem: 'Visor reads up to 100 councils and 2000 files in /home/.pi/agent/prompts.',
        },
      ],
    },
  });

  await waitFor(() => element('.instructions-editor h2'));
  expect(texts('.instructions-list h3')).toEqual(['Instructions', 'Subagents', 'Councils']);
  expect(texts('.instructions-row')).toEqual([
    'AGENTS.mdGoes first',
    'co-reviewPi promptsReplaced',
    'co-reviewProfile folderReplaces',
  ]);
  expect(texts('.instructions-list-empty')).toEqual([
    'None yet.',
    'Visor reads up to 100 councils and 2000 files in /home/.pi/agent/prompts.',
  ]);
  expect(element('.instructions-editor h2').textContent).toBe('co-review');
  expect(element('.instructions-subagent span:not(.agent-glyph)').textContent).toBe(
    'Council for all projects · 2 workers · 1 reviewer · Review only · anthropic/opus',
  );
  expect(element('.instructions-check').textContent).toBe('Visor can read this council.');
  await waitFor(() =>
    expect(element('.markdown-editor-tabs [data-selected]').textContent).toBe('Preview'),
  );
});

it('a council with a mistake shows it and keeps Save off', async () => {
  const { element } = await render('/settings/instructions?file=council/pi/co/broken', {
    instructions: [AGENTS],
    councils: {
      files: [
        council({
          name: 'broken',
          look: undefined,
          error: 'Its bestOfN block is unreadable: Invalid input',
        }),
      ],
    },
  });

  await waitFor(() => element('.instructions-editor .notice-error'));
  expect(element('.instructions-editor .notice-error').textContent).toBe(
    "Its bestOfN block is unreadable: Invalid input Conversations can't start it until it's fixed.",
  );
  expect(element('.instructions-subagent span:not(.agent-glyph)').textContent).toBe(
    'Council for all projects',
  );
  expect(texts('.instructions-row').at(-1)).toBe('brokenPi promptsHas a mistake');
  expect(button('Save broken.md')?.disabled).toBe(true);
});

it('New under Councils names one, which Visor writes to its folder and opens', async () => {
  const posted: { path: string; body: unknown }[] = [];
  const view = await render('/settings/instructions', { instructions: [AGENTS] }, posted);
  const head = await waitFor(() => view.byText('nav .instructions-list-head', 'Councils'));

  await view.user.click(head.querySelector('button') ?? head);
  await waitFor(() => view.element('[role="dialog"]'));
  expect(view.element('[role="dialog"] h2').textContent).toBe('New council');
  expect(view.element('[role="dialog"]').textContent).toContain(
    'Its file goes in /profile/councils.',
  );

  await view.user.type(view.element('[role="dialog"] input'), 'pair');
  await view.user.click(view.byText('[role="dialog"] button', 'Add council'));
  await view.atPath('/settings/instructions');
  await waitFor(() =>
    expect(view.path()).toBe('/settings/instructions?file=council%2Fvisor%2Fpair'),
  );
  expect(posted).toEqual([{ path: '/api/council-files/create', body: { name: 'pair' } }]);
});
