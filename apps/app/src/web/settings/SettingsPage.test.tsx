import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import type { Session } from '@visor/shared/auth';
import { Children, type ComponentProps, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { SignIn } from '~/web/auth/sign-in';
import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { DashboardSearchSchema } from '~/web/router/search';

import { AccountSettings } from './AccountSettings';
import { AuthenticationSettings } from './authentication/AuthenticationSettings';
import { SETTINGS_KEY } from './data';
import { settingsFixture } from './fixtures.test-utils';
import { SectionSearchSchema } from './routes';
import { preloadSectionPage } from './section-pages';
import { SectionPage } from './SectionPage';
import type { SectionProps } from './sections';
import { SettingsPage } from './SettingsPage';
import { WorkflowSettings } from './WorkflowSettings';

const owner: Session = {
  authenticated: true,
  requiresAuth: true,
  owner: { id: 'fixture-owner-id', username: 'fixture-owner', name: 'Fixture Owner' },
};

afterEach(() => mock.restore());

const renderPage = async (
  session: Session,
  { snapshot = settingsFixture, jiraToken = false, section = 'account' } = {},
) => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(SESSION_KEY, session);
  client.setQueryData(SETTINGS_KEY, snapshot);
  client.setQueryData(DASHBOARD_KEY, {
    tickets: [],
    jira: { enabled: false, baseline: false, panel: jiraToken },
    capabilities: { chrome: false },
  });

  const root = createRootRoute({ component: Outlet });

  const settings = createRoute({
    getParentRoute: () => root,
    path: '/settings',
    validateSearch: DashboardSearchSchema,
    component: SettingsPage,
  });

  const page = createRoute({
    getParentRoute: () => settings,
    path: '$section',
    validateSearch: SectionSearchSchema,
    loader: preloadSectionPage,
    component: SectionPage,
  });

  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    validateSearch: DashboardSearchSchema,
    component: () => null,
  });

  const router = createRouter({
    routeTree: root.addChildren([settings.addChildren([page]), index]),
    history: createMemoryHistory({
      initialEntries: [`/settings/${section}?ticket=PROJ-9&sidebar=collapsed&zen=true`],
    }),
  });

  await router.load();

  try {
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  } finally {
    client.clear();
  }
};

it('renders a section page in one settings workspace, with no save bar until a change', async () => {
  const html = await renderPage(owner, { section: 'workflow' });

  expect(html.match(/class="settings-page"/g)).toHaveLength(1);
  expect(html.match(/class="settings-form"/g)).toHaveLength(1);
  expect(html).toContain('id="settings-page-title">Workflow</h1>');
  expect(html).not.toContain('>Save changes</button>');
});

it('keeps the account’s own forms out of the settings form', async () => {
  const html = await renderPage(owner);

  expect(html).not.toContain('class="settings-form"');
  expect(html).toContain('<legend>Sign-in</legend>');
  expect(html).toContain('Sign out');
});

const authenticationActions = async (client: QueryClient) => {
  let actions: ComponentProps<typeof AuthenticationSettings> | undefined;

  const Probe = () => {
    const workspace = AccountSettings({
      session: owner,
      snapshot: settingsFixture,
      unsaved: false,
      disabled: false,
      value: settingsFixture.settings,
      onChange: () => {},
      onEditingChange: () => {},
      local: {} as SectionProps['local'],
    });

    if (!isValidElement<{ children: ReactNode }>(workspace))
      throw new Error('Account settings did not render');

    const visit = (node: ReactNode) => {
      for (const child of Children.toArray(node)) {
        if (!isValidElement<{ children?: ReactNode }>(child)) continue;

        if (child.type === AuthenticationSettings)
          actions = child.props as ComponentProps<typeof AuthenticationSettings>;
        else visit(child.props.children);
      }
    };

    visit(workspace.props.children);

    return null;
  };

  const router = createRouter({
    routeTree: createRootRoute({ validateSearch: SectionSearchSchema, component: Probe }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  await router.load();

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  if (!actions?.onSetPassword || !actions.onChangePassword || !actions.onRevokeLocalTrust)
    throw new Error('Authentication actions did not render');

  const { onSetPassword, onChangePassword, onRevokeLocalTrust } = actions;

  return {
    password: () => onSetPassword('fixture-password'),
    change: () => onChangePassword('fixture-current', 'fixture-new-password'),
    revoke: onRevokeLocalTrust,
  };
};

const blockInvalidations = (client: QueryClient) => {
  const sessionInvalidated = Promise.withResolvers<void>();
  const authenticationInvalidated = Promise.withResolvers<void>();
  const sessionStarted = Promise.withResolvers<void>();
  const authenticationStarted = Promise.withResolvers<void>();

  const invalidate = spyOn(client, 'invalidateQueries')
    .mockImplementationOnce(() => {
      sessionStarted.resolve();

      return sessionInvalidated.promise;
    })
    .mockImplementationOnce(() => {
      authenticationStarted.resolve();

      return authenticationInvalidated.promise;
    });

  return {
    invalidate,
    sessionInvalidated,
    authenticationInvalidated,
    sessionStarted,
    authenticationStarted,
  };
};

const trackSettled = (action: Promise<unknown>) => {
  const state = { settled: false };

  const result = action
    .then(
      () => ({ ok: true as const }),
      (cause: unknown) => ({ ok: false as const, cause }),
    )
    .then((value) => {
      state.settled = true;

      return value;
    });

  return { state, result };
};

const authenticationPaths = {
  password: '/api/auth/password',
  change: '/api/auth/password/change',
  revoke: '/api/auth/local-trust/revoke',
};

for (const action of ['password', 'change', 'revoke'] as const) {
  for (const fails of [false, true]) {
    it(`invalidates session then authentication after ${action} ${fails ? 'failure' : 'success'}, preserving the action result`, async () => {
      const client = new QueryClient();
      const failure = new Error('Authentication action failed');
      const fetch = spyOn(globalThis, 'fetch');

      if (fails) fetch.mockRejectedValue(failure);
      else fetch.mockResolvedValue(Response.json({ ok: true }));

      const gates = blockInvalidations(client);
      const { invalidate } = gates;

      try {
        const actions = await authenticationActions(client);

        const request = actions[action]();

        if (!request) throw new Error('Authentication action unavailable');

        const { state, result } = trackSettled(request);

        await gates.sessionStarted.promise;
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0]?.[0]).toBe(authenticationPaths[action]);

        if (action === 'change')
          expect(fetch.mock.calls[0]?.[1]?.body).toBe(
            JSON.stringify({
              currentPassword: 'fixture-current',
              newPassword: 'fixture-new-password',
            }),
          );

        expect(invalidate).toHaveBeenCalledTimes(1);
        expect(invalidate).toHaveBeenNthCalledWith(1, { queryKey: SESSION_KEY });
        expect(state.settled).toBe(false);

        gates.sessionInvalidated.resolve();
        await gates.authenticationStarted.promise;
        expect(invalidate).toHaveBeenNthCalledWith(2, { queryKey: ['authentication'] });
        expect(state.settled).toBe(false);
        gates.authenticationInvalidated.resolve();

        const outcome = await result;

        expect(outcome.ok).toBe(!fails);

        if (!outcome.ok) expect(outcome.cause).toBe(failure);

        expect(invalidate).toHaveBeenCalledTimes(2);
      } finally {
        gates.sessionInvalidated.resolve();
        gates.authenticationInvalidated.resolve();
        client.clear();
      }
    });
  }
}

it('renders real owner metadata, each section on its page, and honest saved versus active state', async () => {
  const fetch = spyOn(globalThis, 'fetch').mockRejectedValue(
    new Error('Unexpected network access in render'),
  );

  const account = await renderPage(owner);

  for (const label of ['Fixture Owner', '@fixture-owner', 'Sign out', 'Sign-in'])
    expect(account).toContain(label);

  // Every section is in the nav, and the way back keeps the workspace's layout.
  for (const label of ['Models', 'Workflow', 'Projects', 'Browser extension', 'Advanced'])
    expect(account).toContain(`>${label}</span>`);

  expect(account).toContain('ticket=PROJ-9');
  expect(account).toContain('sidebar=collapsed');
  expect(account).toContain('zen=true');
  expect(account).not.toContain('fixture-owner-id');
  expect(account).toContain('type="password" disabled=""');
  expect(account).toContain('backend to apply some saved changes');
  // Nothing is unsaved yet, so the save bar stays hidden.
  expect(account).not.toContain('Save changes');

  const workflow = await renderPage(owner, { section: 'workflow' });

  expect(workflow).toContain('never merges a pull request');
  expect(workflow).toContain('name="workflowDefaultMode"');
  expect(workflow).toContain('name="botChatRetentionDays"');
  expect(workflow).toContain('name="projectChatRetentionDays"');
  expect(workflow).not.toContain('type="password"');
  expect(workflow).not.toContain('name="database"');

  // The agents folder sits with the subagents it feeds (the skills folder is on the Skills tab of
  // Tools, skills and MCP), and ports stay under Advanced.
  const instructions = await renderPage(owner, { section: 'instructions' });

  expect(instructions).toContain('name="agentsRoot"');
  expect(instructions).toContain('Agents directory');
  expect(await renderPage(owner, { section: 'tools' })).not.toContain('name="agentsRoot"');

  const advanced = await renderPage(owner, { section: 'advanced' });

  expect(advanced).toContain('Network');
  expect(advanced).toContain('name="managedPortMin"');
  expect(advanced).not.toContain('name="skillsRoot"');

  const extension = await renderPage(owner, { section: 'browser-extension' });

  expect(extension).toContain(
    'Add Chrome captures to your drafts. Keep the destination instance open in Visor.',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it('binds the saved Manual or Auto default explicitly and explains new-admission-only scope', async () => {
  for (const workflowDefaultMode of ['manual', 'auto'] as const) {
    const html = await renderPage(owner, {
      section: 'workflow',
      snapshot: {
        ...settingsFixture,
        restartRequired: false,
        settings: { ...settingsFixture.settings, workflowDefaultMode },
      },
    });

    const radios = html.match(/<input[^>]*name="workflowDefaultMode"[^>]*>/g) ?? [];

    expect(html).toContain('Default mode for new tasks');
    expect(html).toContain('Manual pauses after each stage');
    expect(radios).toHaveLength(2);
    expect(radios.find((input) => input.includes(`value="${workflowDefaultMode}"`))).toMatch(
      /\bchecked\b/,
    );
    expect(radios.find((input) => !input.includes(`value="${workflowDefaultMode}"`))).not.toMatch(
      /\bchecked\b/,
    );
    expect(html).not.toContain('Restart Visor');
  }
});

it('disables the workflow default choices while saving without switching either value', () => {
  const html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <WorkflowSettings value={settingsFixture.settings} onChange={() => {}} disabled />
    </QueryClientProvider>,
  );

  const radios = html.match(/<input[^>]*name="workflowDefaultMode"[^>]*>/g) ?? [];

  expect(radios).toHaveLength(2);

  for (const radio of radios) expect(radio).toMatch(/\bdisabled\b/);

  expect(radios.find((input) => input.includes('value="manual"'))).toMatch(/\bchecked\b/);
});

it('keeps settings and owner metadata behind the unchanged session gate', async () => {
  // The sign-in page loads on demand, which a static render can't wait for.
  await SignIn.preload();

  const html = await renderPage({ authenticated: false, requiresAuth: true, owner: null });

  expect(html).toContain('Sign in');
  expect(html).not.toContain('settings-form');
  expect(html).not.toContain('/fixture/skills');
  expect(html).not.toContain('Fixture Owner');
});

it('does not infer restart requirements from revision numbers or claim enabled integrations are ready', async () => {
  const snapshot = {
    ...settingsFixture,
    restartRequired: false,
    settings: {
      ...settingsFixture.settings,
      jiraProjects: { PROJ: ['/fixture/projects/site'] },
    },
  };

  const html = await renderPage(owner, { snapshot, jiraToken: true, section: 'jira' });

  expect(html).not.toContain('Restart Visor');
  expect(html).toContain('data-setting-id="jiraProjects"');
});
