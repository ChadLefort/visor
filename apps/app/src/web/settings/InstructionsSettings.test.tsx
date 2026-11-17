/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { waitFor } from '@testing-library/react';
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

// Settings with the instructions files and definitions a test gives, for every project or one.
const render = (
  at: string,
  files: {
    instructions: InstructionsFile[];
    project?: InstructionsFile;
    subagents?: SubagentFile[];
  },
) =>
  renderSettings(at, (request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/settings')
      return Response.json({ ...settingsFixture, restartRequired: false });

    if (pathname === '/api/instructions') return Response.json(files.instructions);

    if (pathname === '/api/project-instructions') return Response.json(files.project);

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
  expect(texts('.instructions-list-empty')).toEqual(['None yet.']);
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
