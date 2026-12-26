/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { toastViews } from '@visor/ui/toasts/toast';

import { SESSION_KEY } from '~/web/data/query-keys';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { SetupPage } from './SetupPage';

const setupBackend = (profileStatus: number) => {
  const rename = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const writes: unknown[] = [];
  const installs: unknown[] = [];
  let name = 'Fixture';

  const skills = [
    { name: 'gh-stack', description: 'Manage stacked pull requests.', installed: false },
    { name: 'visor-cli', description: 'Run the visor CLI.', installed: false },
  ];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/profile') {
      started.resolve();
      await rename.promise;

      if (profileStatus === 200) name = 'Renamed';

      return Response.json(
        profileStatus === 200
          ? { owner: { id: 'fixture', name: 'Renamed', username: 'fixture' } }
          : { error: 'Name save failed' },
        { status: profileStatus },
      );
    }

    // Answered, so the rename's session refresh needn't wait out a failed fetch's retry.
    if (pathname === '/api/session') {
      return Response.json({
        authenticated: true,
        requiresAuth: true,
        owner: { id: 'fixture', name, username: 'fixture' },
      });
    }

    if (pathname === '/api/auth/metadata') {
      return Response.json({
        passwordConfigured: true,
        localTrust: 'enabled',
        authSource: 'password',
      });
    }

    if (pathname === '/api/setup/models') {
      return Response.json({
        providers: [
          {
            id: 'fixture',
            name: 'Fixture model',
            apiKey: true,
            configured: true,
            defaultModel: 'fixture-model',
          },
        ],
        models: [],
      });
    }

    if (pathname === '/api/setup/skills') {
      return Response.json({ folder: '~/.agents/skills', skills });
    }

    if (pathname === '/api/setup/skills/install') {
      const { names } = await request.json();

      installs.push(names);

      for (const skill of skills) if (names.includes(skill.name)) skill.installed = true;

      return Response.json({ folder: '~/.agents/skills', skills });
    }

    if (pathname === '/api/settings' && request.method === 'PUT') {
      const input = await request.json();

      writes.push(input);

      return Response.json({
        ...settingsFixture,
        revision: settingsFixture.revision + writes.length,
        settings: input.settings,
      });
    }

    if (pathname.startsWith('/api/')) {
      return Response.json({ error: 'Fixture route unavailable' }, { status: 404 });
    }

    return undefined;
  };

  return { rename, started, writes, installs, handleRequest };
};

const open = async (profileStatus = 200, rerun = false, saved: Partial<SettingsValues> = {}) => {
  const backend = setupBackend(profileStatus);

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  queryClient.setQueryData(SESSION_KEY, {
    authenticated: true,
    requiresAuth: true,
    owner: { id: 'fixture', name: 'Fixture', username: 'fixture' },
  });
  queryClient.setQueryData(SETTINGS_KEY, {
    ...settingsFixture,
    settings: {
      ...settingsFixture.settings,
      provider: undefined,
      model: undefined,
      setupRerun: rerun,
      ...saved,
    },
  });

  const view = await renderWebComponent(<SetupPage />, {
    dashboard: null,
    queryClient,
    handleRequest: backend.handleRequest,
  });

  const next = () => {
    const button = document.querySelector<HTMLElement>('.setup-actions .button-primary');

    if (!button) throw new Error('The next button is missing.');

    return button;
  };

  const title = () => document.querySelector('#setup-title')?.textContent;

  return { ...view, ...backend, next, title };
};

test('a password that is already set shows as set, with the username it goes with', async () => {
  await open();

  await screen.findByText('Password set');
  screen.getByText('Your username is fixture.');

  expect(screen.queryByText('Optional', { selector: '.badge' })).toBeNull();
});

for (const status of [200, 500]) {
  test(`leaving You waits for the profile save and ${status === 200 ? 'continues' : 'stays on failure'}`, async () => {
    const { user, rename, started, writes, next, title } = await open(status);

    try {
      const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name' });

      await user.type(input, 'Renamed', {
        initialSelectionStart: 0,
        initialSelectionEnd: input.value.length,
      });
      await user.tab();
      await waitFor(() => expect(input.readOnly).toBe(true));
      await user.click(next());
      await started.promise;
      expect(writes).toHaveLength(0);
      rename.resolve();

      if (status === 200) await waitFor(() => expect(title()).toBe('Make it yours'));
      else {
        await waitFor(() =>
          expect(Object.values(toastViews.getState())).toContainEqual(
            expect.objectContaining({
              kind: 'error',
              title: "Couldn't save your name",
              detail: expect.stringContaining('Name save failed'),
            }),
          ),
        );
      }

      expect(writes).toHaveLength(status === 200 ? 1 : 0);
    } finally {
      rename.resolve();
    }
  });
}

for (const step of ['Models', 'Ready']) {
  test(`${step} commits the model it shows when leaving`, async () => {
    const { user, writes, next, title } = await open(200, true);

    await user.click(await screen.findByRole('button', { name: new RegExp(step) }));

    if (step === 'Models') {
      await waitFor(() => {
        expect(title()).toBe('Connect a model');
        expect(screen.queryByLabelText('Checking model sign-ins')).toBeNull();
      });
    } else {
      await waitFor(() =>
        expect(document.querySelector('.setup-summary')?.textContent).toContain('fixture-model'),
      );
    }

    await user.click(next());
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toMatchObject({ settings: { provider: 'fixture', model: 'fixture-model' } });

    if (step === 'Ready') {
      expect(writes[1]).toMatchObject({ settings: { setupComplete: true, setupRerun: false } });
    }
  });
}

const openSkills = async (saved: Partial<SettingsValues> = {}) => {
  const setup = await open(200, true, saved);

  await setup.user.click(await screen.findByRole('button', { name: /Agent skills/ }));
  await waitFor(() => expect(setup.title()).toBe('Install skills'));

  const choice = (skill: string) =>
    screen.findByRole<HTMLInputElement>('checkbox', { name: new RegExp(skill) });

  return { ...setup, choice };
};

test('skills setup offers are checked, and continuing installs them', async () => {
  const { user, installs, next, title, choice } = await openSkills();

  expect((await choice('visor-cli')).checked).toBe(true);
  expect((await choice('gh-stack')).checked).toBe(true);

  await user.click(next());
  await waitFor(() => expect(title()).toBe("You're all set"));
  expect(installs).toEqual([['gh-stack', 'visor-cli']]);
});

test('an unchecked skill is saved as declined and not installed', async () => {
  const { user, writes, installs, next, title, choice } = await openSkills();

  await user.click(await choice('visor-cli'));
  expect((await choice('visor-cli')).checked).toBe(false);

  await user.click(next());
  await waitFor(() => expect(title()).toBe("You're all set"));
  expect(writes.at(-1)).toMatchObject({ settings: { declinedSkills: ['visor-cli'] } });
  expect(installs).toEqual([['gh-stack']]);
});

test('running setup again shows the skills the owner unchecked', async () => {
  const { choice } = await openSkills({ declinedSkills: ['visor-cli'] });

  expect((await choice('visor-cli')).checked).toBe(false);
  expect((await choice('gh-stack')).checked).toBe(true);
});
