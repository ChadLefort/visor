/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { type EditProjectDto, EditProjectSchema } from '@visor/shared/projects';
import type { Project } from '@visor/shared/types';
import {
  DEFAULT_WORKFLOW,
  type NamedWorkflow,
  RESEARCH_ONLY_WORKFLOW,
} from '@visor/shared/workflow-config';

import { dashboard } from '~/web/local-tasks/test-fixtures';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { EditProject } from './EditProject';

const hotfix: NamedWorkflow = {
  id: 'hotfix',
  name: 'Hotfix',
  stages: DEFAULT_WORKFLOW.stages.filter((stage) => stage.id !== 'research'),
};

const settings = {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, workflows: [RESEARCH_ONLY_WORKFLOW, hotfix] },
};

// A backend with the owner's workflows that records what Edit project saves.
const open = async (project: Project) => {
  const saves: EditProjectDto[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return Response.json(settings);

    if (pathname === '/api/dashboard') return Response.json({ ...dashboard, projects: [project] });

    if (pathname !== '/api/projects/edit') return undefined;

    saves.push(EditProjectSchema.parse(await request.json()));

    return Response.json({ ok: true });
  };

  const page = await renderWebComponent(<EditProject project={project} />, { handleRequest });

  return { ...page, saves };
};

const site: Project = { path: '/home/owner/site', name: 'Site' };

// The workflow picker, named by its label after the workflow it shows.
const picker = () => screen.findByRole('button', { name: /Workflow$/ });

const pick = async (page: Awaited<ReturnType<typeof open>>, name: string) => {
  await waitFor(async () => expect((await picker()).hasAttribute('disabled')).toBe(false));
  await page.user.click(await picker());
  await page.user.click(await screen.findByRole('option', { name }));
};

const save = (page: Awaited<ReturnType<typeof open>>) =>
  page.user.click(screen.getByRole('button', { name: 'Save' }));

it("saves the project's workflow, and none for Default", async () => {
  const page = await open(site);

  await pick(page, 'Hotfix');
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]?.workflow).toBe('hotfix');
});

it('picking Default clears the workflow the project had', async () => {
  const page = await open({ ...site, workflow: 'research-only' });

  await waitFor(async () => expect((await picker()).textContent).toContain('Research only'));
  await pick(page, 'Default');
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]).not.toHaveProperty('workflow');
});

it('shows a workflow since removed as Default, and saves none for it', async () => {
  const page = await open({ ...site, workflow: 'removed-since' });

  await waitFor(async () => expect((await picker()).hasAttribute('disabled')).toBe(false));
  expect((await picker()).textContent).toContain('Default');
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]).not.toHaveProperty('workflow');
});
