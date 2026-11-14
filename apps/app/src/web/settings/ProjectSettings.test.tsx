/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, within } from '@testing-library/react';
import type { CliCapabilities } from '@visor/shared/cli-capabilities';
import type { SettingsValues } from '@visor/shared/settings';
import { testQueryClient } from '@visor/testing/render.fixture';

import type { InstalledTools } from '@/server/integrations/installed-tools-route';
import { installedToolsOptions } from '@/web/data/installed-tools';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { ProjectSettings } from './ProjectSettings';

const site = { path: '/home/owner/site', name: 'site' };

it('shows a stored project the folder rules refuse, with why, for the owner to remove', async () => {
  const page = await renderWebComponent(
    <ProjectSettings value={settingsFixture.settings} onChange={() => {}} disabled={false} />,
    {
      dashboard: {
        ...dashboard,
        projects: [{ ...site, worktreeFolderRefused: 'Hidden folders hold settings.' }],
        refusedProjects: [
          {
            path: '/home/owner/.dotfiles',
            name: '.dotfiles',
            reason: 'Hidden folders hold settings.',
          },
        ],
      },
    },
  );

  const unused = await screen.findByRole('region', { name: 'Not used' });

  expect(unused.textContent).toContain('.dotfiles');
  expect(unused.textContent).toContain('Hidden folders hold settings.');
  expect(
    within(screen.getByRole('region', { name: 'Projects' })).getByText(
      /worktree folder isn't used/,
    ),
  ).toBeDefined();

  await page.user.click(within(unused).getByRole('button', { name: 'Remove .dotfiles' }));
  expect(await screen.findByRole('alertdialog', { name: 'Remove .dotfiles?' })).toBeDefined();
});

const renderProjects = (
  projects: { path: string; name: string }[],
  values: Partial<SettingsValues> = {},
  editable?: boolean,
) =>
  renderWebComponent(
    <ProjectSettings
      value={{ ...settingsFixture.settings, ...values }}
      onChange={() => {}}
      disabled={false}
      editable={editable}
    />,
    { dashboard: { ...dashboard, jira: { ...dashboard.jira, panel: true }, projects } },
  );

const jiraField = async () =>
  (await screen.findByText('Jira tickets start in')).closest<HTMLElement>('.field') ??
  document.body;

it('setup lists projects without a way to edit them, which would leave the wizard', async () => {
  await renderProjects([site], {}, false);
  await screen.findByText('1 project');

  expect(screen.queryByRole('button', { name: 'Edit site' })).toBeNull();
});

it('Settings lists projects with a way to edit each one', async () => {
  await renderProjects([site]);

  expect(await screen.findByRole('button', { name: 'Edit site' })).toBeDefined();
});

it('Jira tickets start in is off until there is a project, and says to add one', async () => {
  await renderProjects([]);

  const field = await jiraField();

  expect(within(field).getByRole('button').hasAttribute('disabled')).toBe(true);
  expect(field.textContent).toContain('Add a project first');
});

it('Jira tickets start in asks for a choice while none is made', async () => {
  await renderProjects([site]);

  const field = await jiraField();

  expect(within(field).getByRole('button').hasAttribute('disabled')).toBe(false);
  expect(field.textContent).toContain('Choose one');
});

it('Jira tickets start in says a removed project is no longer used, and asks for another', async () => {
  await renderProjects([site], { jiraWorkspace: '/home/owner/gone' });

  const field = await jiraField();

  expect(field.hasAttribute('data-invalid')).toBe(true);
  expect(field.textContent).toContain("gone isn't a project anymore");
});

it('marks a default worktree folder that is not a full path, on the field itself', async () => {
  await renderProjects([site], { worktreeRoot: 'relative/path' });

  const field = (await screen.findByText('Worktree folder')).closest<HTMLElement>('.field');

  expect(field?.hasAttribute('data-invalid')).toBe(true);
  expect(field?.textContent).toContain('Give the worktree folder as a full path.');
});

const renderVisor = async (visor: InstalledTools['visor']) => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(installedToolsOptions.queryKey, {
    gh: true,
    cli: [],
    sandbox: false,
    visor,
  });
  await renderWebComponent(
    <ProjectSettings value={settingsFixture.settings} onChange={() => {}} disabled={false} />,
    { queryClient, dashboard },
  );

  // A panel with its own heading, like the projects beside it, which settings search finds.
  const panel = screen.getByRole('region', { name: 'Visor CLI' });

  expect(panel.querySelector('[data-setting-id="projects.cli"]')).not.toBeNull();

  return panel;
};

const ready = (
  cli: { id: string; version: string; name?: string },
  others: string[] = [],
): CliCapabilities => ({
  status: 'ready',
  cli,
  capabilities: ['workspaces', 'deploy', 'environment-check', 'phone'],
  others,
});

const text = (panel: HTMLElement, selector: string) =>
  panel.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

it('names an outside CLI by the name it gives, with its version, home folder as ~ and offers', async () => {
  const panel = await renderVisor({
    inUse: { source: 'own', path: '/Users/owner/.local/share/acme/bin/visor' },
    capabilities: ready({ id: 'acme', version: '2.0.0', name: 'Acme' }),
  });

  expect(text(panel, '.cli-name')).toBe('Acme');
  expect(text(panel, '.cli-version')).toBe('2.0.0');
  expect(text(panel, '.cli-source')).toBe('Yours, at ~/.local/share/acme/bin/visor');
  expect(text(panel, '.cli-path-file')).toBe('visor');
  // The full path shows on hover.
  expect(panel.querySelector('.cli-row')?.getAttribute('title')).toBe(
    '/Users/owner/.local/share/acme/bin/visor',
  );

  const offers = within(panel).getByRole('group', { name: 'Offers' });

  expect([...offers.querySelectorAll('.badge')].map((badge) => badge.textContent)).toEqual([
    'Workspaces',
    'Deploys',
    'Environment check',
    'Phone',
  ]);
  expect(screen.queryByRole('status')).toBeNull();
});

it('reads a name from the id of a CLI that gives none, and lists offers it does not know as they are', async () => {
  const panel = await renderVisor({
    inUse: { source: 'own', path: '/opt/own/visor' },
    capabilities: ready({ id: 'outside', version: '0.3.0' }, ['teleport']),
  });

  expect(text(panel, '.cli-name')).toBe('Outside');
  expect(text(panel, '.cli-source')).toBe('Yours, at /opt/own/visor');
  expect(within(panel).getByRole('group', { name: 'Offers' }).textContent).toContain('teleport');
});

it.each([
  ['bundled', 'Bundled with Visor'],
  ['checkout', "This checkout's build"],
] as const)('says the %s CLI comes from Visor, by name', async (source, from) => {
  const panel = await renderVisor({
    inUse: { source },
    capabilities: ready({ id: 'personal', version: '1.0.0', name: 'Visor' }),
  });

  expect(text(panel, '.cli-name')).toBe('Visor');
  expect(text(panel, '.cli-source')).toBe(from);
  expect(panel.querySelector('.cli-row')?.hasAttribute('title')).toBe(false);
});

it.each([
  [
    { source: 'own', path: 'bin/visor', problem: 'VISOR_CLI_PATH has to be an absolute path' },
    { status: 'missing' },
    'VISOR_CLI_PATH has to be an absolute path',
  ],
  [{ source: 'bundled' }, { status: 'unsupported', version: 2 }, 'capabilities version 2'],
  [{ source: 'checkout' }, { status: 'missing' }, "didn't answer visor capabilities"],
] as const)('says why Visor uses none of its visor (%j)', async (inUse, capabilities, problem) => {
  await renderVisor({ inUse, capabilities });

  expect(screen.getByRole('status').textContent).toContain(problem);
});
