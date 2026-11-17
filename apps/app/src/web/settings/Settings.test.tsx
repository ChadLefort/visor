/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, waitFor } from '@testing-library/react';
import type { SettingsSnapshot } from '@visor/shared/settings';
import { keysFor } from '@visor/ui/keys/keymap';

import { openCommandPalette } from '@/web/commands/CommandPalette';

import { settingsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';

const settingsServer = () => {
  let snapshot: SettingsSnapshot = { ...settingsFixture, restartRequired: false };

  return async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings' && request.method === 'PUT') {
      const { settings } = (await request.json()) as Pick<SettingsSnapshot, 'settings'>;

      snapshot = { ...snapshot, settings, revision: snapshot.revision + 1 };

      return Response.json(snapshot);
    }

    if (pathname === '/api/settings') return Response.json(snapshot);

    if (pathname.startsWith('/api/')) return Response.json({ error: 'Not here' }, { status: 404 });

    return undefined;
  };
};

const open = (at: string) => renderSettings(at, settingsServer());

type Settings = Awaited<ReturnType<typeof open>>;

const heading = () => document.querySelector('.settings-page-header h1')?.textContent ?? '';
const saveStatus = () => document.querySelector('.settings-save-status')?.textContent;
const leaveHeading = () => document.querySelector('.settings-leave-modal h2')?.textContent;

const search = async ({ user, element }: Settings, text: string) => {
  await waitFor(() => element('.settings-search input'));
  act(() => element<HTMLInputElement>('.settings-search input').focus());
  await user.keyboard(text);
  await waitFor(() => element('.settings-results mark'));
};

// A switch saves as it flips, so nothing waits for Save.
const turnOff = async (settings: Settings, feature: string) => {
  await settings.user.click(
    await waitFor(() => settings.element(`[aria-label="Show ${feature}"]`)),
  );
  expect(document.querySelector('.settings-save')).toBeNull();
};

// What the palette offers, closing it after so the page behind takes clicks again.
const paletteOptions = async ({ element, user }: Settings) => {
  await waitFor(() => element('.workspace-views'));
  act(() => openCommandPalette());
  await waitFor(() => element('.command-palette-list [role="option"]'));

  const options = [...document.querySelectorAll('.command-palette-list [role="option"]')]
    .map((option) => option.textContent)
    .join('|');

  await user.keyboard('{Escape}');
  await waitFor(() => expect(document.querySelector('.command-palette-list')).toBeNull());

  return options;
};

it('Settings opens its first section, and the nav moves between pages', async () => {
  const settings = await open('/settings');

  await waitFor(() => expect(heading()).toBe('Account'));
  expect(settings.path()).toBe('/settings/account');

  await settings.clickText('.settings-nav a', 'Notifications');
  await settings.atPath('/settings/notifications');
  await waitFor(() => expect(heading()).toBe('Notifications'));
  expect(settings.element('.settings-nav [aria-current="page"]').textContent).toBe('Notifications');

  await settings.clickText('.settings-nav a', 'Workflow');
  await settings.atPath('/settings/workflow');
  await waitFor(() => settings.element('[name="workflowDefaultMode"]'));
});

it('search finds a setting by its label, opens its page and focuses it', async () => {
  const settings = await open('/settings');

  await search(settings, 'to-do rem');
  expect(
    [...document.querySelectorAll('.settings-results a')].map((link) => link.textContent),
  ).toEqual(['To-do reminders']);
  expect(settings.element('.settings-results mark').textContent).toBe('To-do rem');

  await settings.clickText('.settings-results a', 'To-do reminders');
  await waitFor(() =>
    expect(document.activeElement?.closest('label')?.textContent).toStartWith('To-do reminders'),
  );
  expect(settings.path()).toBe('/settings/notifications?setting=todoNotifications');
  expect(document.activeElement?.getAttribute('role')).toBe('switch');
  expect(settings.element<HTMLInputElement>('.settings-search input').value).toBe('');
});

it('unsaved changes move between sections but ask before leaving Settings', async () => {
  const settings = await open('/settings/advanced');

  await settings.user.type(await waitFor(() => settings.element('[name="host"]')), '1');
  await waitFor(() => expect(saveStatus()).toBe('Unsaved: Listen address'));

  await settings.clickText('.settings-nav a', 'Workflow');
  await settings.atPath('/settings/workflow');
  expect(saveStatus()).toBe('Unsaved: Listen address');

  await settings.user.click(settings.element('[aria-label="Back to Visor"]'));
  await waitFor(() => expect(leaveHeading()).toBe('Leave Settings?'));
  expect(settings.path()).toBe('/settings/workflow');

  await settings.clickText('.settings-leave-modal button', 'Keep editing');
  await waitFor(() => expect(document.querySelector('.settings-leave-modal')).toBeNull());
  expect(settings.path()).toBe('/settings/workflow');
});

it('a section opened directly keeps the owner’s keys, and the Mac menus follow a Sidebar switch', async () => {
  const settings = await open('/settings/account');

  await waitFor(() => expect(keysFor('app.palette')[0]).toBe('Mod+Shift+k'));
  await waitFor(() => expect(settings.menu.views.at(-1)).toContain('bot'));

  await settings.clickText('.settings-nav a', 'Sidebar');
  await turnOff(settings, 'Bot');
  await waitFor(() => expect(settings.menu.views.at(-1)).not.toContain('bot'));
  expect(settings.menu.views.at(-1)).toContain('code');
});

it('Projects off takes project chats and new chats in a project out of the palette', async () => {
  const settings = await open('/chat');
  const before = await paletteOptions(settings);

  expect(before).toContain('Project conversation');
  expect(before).toContain('New chat in Visor project');

  act(() => settings.router.history.push('/settings/sidebar'));
  await turnOff(settings, 'Projects');
  act(() => settings.router.history.push('/chat'));

  const after = await paletteOptions(settings);

  expect(after).toContain('Plain conversation');
  expect(after).not.toContain('Project conversation');
  expect(after).not.toContain('New chat in Visor project');
});

it('a theme edit left with Discard and leave drops its preview and no longer holds Settings back', async () => {
  const settings = await open('/settings/appearance');

  const themeCss = () =>
    [...(window.__visorThemeSheet?.cssRules ?? [])].map((rule) => rule.cssText).join('');

  await waitFor(() => settings.byText('button', 'New theme from'));

  const saved = themeCss();

  await settings.clickText('button', 'New theme from');
  await settings.clickText('.theme-editor .segment', 'Light');
  await waitFor(() => expect(themeCss()).not.toBe(saved));

  await settings.clickText('.settings-nav a', 'Notifications');
  await waitFor(() => expect(leaveHeading()).toBe('Leave this page?'));
  await settings.clickText('.settings-leave-modal button', 'Discard and leave');
  await settings.atPath('/settings/notifications');
  expect(themeCss()).toBe(saved);

  await settings.clickText('.settings-nav a', 'Appearance');
  await settings.atPath('/settings/appearance');
  await settings.clickText('.settings-nav a', 'Workflow');
  await settings.atPath('/settings/workflow');
  await settings.user.click(settings.element('[aria-label="Back to Visor"]'));
  await settings.atPath('/');
  expect(document.querySelector('.settings-leave-modal')).toBeNull();
});

it('search opens the disclosure a setting is folded in before focusing it', async () => {
  const settings = await open('/settings');

  await search(settings, 'Model ID');
  await settings.clickText('.settings-results a', 'Model ID');
  await waitFor(() => expect(document.activeElement?.getAttribute('name')).toBe('model'));
  expect(settings.element<HTMLDetailsElement>('.settings-model-custom').open).toBe(true);
});

it('a stable setting link survives a label change', async () => {
  const settings = await open('/settings/notifications');

  const label = await waitFor(() =>
    settings.element('[data-setting-id="todoNotifications"] strong'),
  );

  label.textContent = 'Task alerts';
  act(() => settings.router.history.push('/settings/notifications?setting=todoNotifications'));
  await waitFor(() =>
    expect(
      document.activeElement?.closest<HTMLElement>('[data-setting-id]')?.dataset.settingId,
    ).toBe('todoNotifications'),
  );
  expect(document.activeElement?.closest('label')?.textContent).toContain('Task alerts');
});

it('the Projects setting lists the projects and focuses Add a project', async () => {
  await open('/settings/projects?setting=projects.list');
  await waitFor(() =>
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Add a project'),
  );
  expect(document.querySelector('.repository-list li')?.textContent).toContain('Visor project');
});

it('shows the provider visor picks beside each project', async () => {
  const settings = settingsServer();

  await renderSettings('/settings/projects', (request) =>
    new URL(request.url).pathname === '/api/repositories/providers'
      ? Response.json([{ path: '/workspace/pi', provider: { id: 'monorepo', generic: false } }])
      : settings(request),
  );
  await waitFor(() =>
    expect(document.querySelector('.repository-list li .badge')?.textContent).toBe('monorepo'),
  );
});

it('Workflow says Visor only moves Jira tickets, as Workflow stages lets it', async () => {
  const settings = await open('/settings/workflow');

  const intro = await waitFor(() =>
    settings.byText('.settings-section-description', 'Visor never merges'),
  );

  expect(intro.textContent).not.toContain('changes Jira');
  expect(intro.textContent).toContain('In Jira it only moves a ticket');
});

it('Orchestrator says it splits tickets and Board tasks, and chats start runs without it', async () => {
  const settings = await open('/settings/advanced');

  const label = await waitFor(() => settings.byText('.settings-switch-label', 'Orchestrator'));

  expect(label.textContent).toContain('Let tickets and Board tasks split into runs');
  expect(label.textContent).toContain('Any chat can start runs without it.');
  expect(label.textContent).not.toContain('separate conversations');
});
