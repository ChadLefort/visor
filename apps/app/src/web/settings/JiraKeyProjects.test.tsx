/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, within } from '@testing-library/react';
import type { SettingsValues } from '@visor/shared/settings';
import { DEFAULT_WORKFLOW, RESEARCH_ONLY_WORKFLOW } from '@visor/shared/workflow-config';

import { dashboard } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { JiraKeyProjects } from './JiraKeyProjects';

const site = { path: '/home/owner/site', name: 'site' };
const api = { path: '/home/owner/api', name: 'api' };

const renderKeys = async (
  jiraProjects: SettingsValues['jiraProjects'],
  projects = [site, api],
  keys = ['AP', 'OPS'],
  more: Partial<SettingsValues> = {},
) => {
  const changes: Partial<SettingsValues>[] = [];

  const page = await renderWebComponent(
    <JiraKeyProjects
      keys={keys}
      value={{ ...settingsFixture.settings, jiraProjects, ...more }}
      onChange={(change) => changes.push(change)}
      disabled={false}
    />,
    { dashboard: { ...dashboard, projects } },
  );

  return { page, changes };
};

it("lists each key's projects, first one first, and says which keys start no tickets", async () => {
  await renderKeys({ AP: [api.path, site.path] });

  const ap = await screen.findByRole('group', { name: 'AP projects' });

  expect(
    within(ap)
      .getAllByRole('button', { name: /Remove link to/ })
      .map((chip) => chip.getAttribute('aria-label')),
  ).toEqual(['Remove link to api', 'Remove link to site']);
  // Both projects are linked already, so there's none left to add.
  expect(
    within(ap).getByRole('button', { name: 'Link a project to AP' }).hasAttribute('disabled'),
  ).toBe(true);

  const ops = screen.getByRole('group', { name: 'OPS projects' });

  expect(ops.parentElement?.textContent).toContain(
    "Its tickets don't start until you link a project.",
  );
});

it('links a project at the end of a key, and a key whose last project is removed goes', async () => {
  const { page, changes } = await renderKeys({ AP: [site.path] });

  await page.user.click(await screen.findByRole('button', { name: 'Link a project to AP' }));
  await page.user.click(await screen.findByRole('menuitem', { name: 'api' }));

  expect(changes.at(-1)).toEqual({ jiraProjects: { AP: [site.path, api.path] } });

  await page.user.click(screen.getByRole('button', { name: 'Remove link to site' }));

  expect(changes.at(-1)).toEqual({ jiraProjects: {} });
});

it("says a linked folder that isn't a project anymore is skipped, or holds tickets back alone", async () => {
  await renderKeys({ AP: ['/home/owner/gone', site.path], OPS: ['/home/owner/gone'] }, [site]);

  const ap = await screen.findByRole('group', { name: 'AP projects' });
  const ops = screen.getByRole('group', { name: 'OPS projects' });

  expect(ap.parentElement?.textContent).toContain(
    "gone isn't a project anymore, so tickets skip it.",
  );
  expect(ops.parentElement?.textContent).toContain(
    "gone isn't a project anymore, so its tickets don't start until you link another.",
  );
});

it('asks for a project first when there are none to link', async () => {
  await renderKeys(undefined, [], ['AP']);

  const ap = await screen.findByRole('group', { name: 'AP projects' });

  expect(ap.parentElement?.textContent).toContain('Add a project first.');
  expect(
    within(ap).getByRole('button', { name: 'Link a project to AP' }).hasAttribute('disabled'),
  ).toBe(true);
});

const hotfix = { id: 'hotfix', name: 'Hotfix', stages: DEFAULT_WORKFLOW.stages.slice(1) };

// A key's workflow picker, by the name a screen reader gives it.
const picker = (key: string) =>
  screen.findByRole('button', { name: new RegExp(`Workflow for ${key} tickets`) });

it("picks a key's workflow, and picking Default takes the key off", async () => {
  const { page, changes } = await renderKeys({ AP: [site.path] }, [site, api], ['AP', 'OPS'], {
    workflows: [RESEARCH_ONLY_WORKFLOW, hotfix],
    jiraWorkflows: { OPS: 'research-only' },
  });

  expect((await picker('AP')).textContent).toContain('Default');
  expect((await picker('OPS')).textContent).toContain('Research only');

  await page.user.click(await picker('AP'));
  await page.user.click(await screen.findByRole('option', { name: 'Hotfix' }));

  expect(changes.at(-1)).toEqual({ jiraWorkflows: { OPS: 'research-only', AP: 'hotfix' } });

  await page.user.click(await picker('OPS'));
  await page.user.click(await screen.findByRole('option', { name: 'Default' }));

  expect(changes.at(-1)).toEqual({ jiraWorkflows: {} });
});

it('shows a key whose workflow is gone as following Default', async () => {
  await renderKeys({ AP: [site.path] }, [site], ['AP'], { jiraWorkflows: { AP: 'removed' } });

  expect((await picker('AP')).textContent).toContain('Default');
});
