import type { SettingsSnapshot, SettingsValues } from '@visor/shared/settings/settings';

import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { createDemoJira } from '~/demo/jira/jira';
import { DEMO_JIRA_LOGIN } from '~/demo/jira/login';
import { mountRoutes } from '~/lib/http/routes.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { createPanelRoutes } from '~/server/integrations/panel-http.fixture';
import { requireJiraView } from '~/server/integrations/runtime';
import { memoryJira } from '~/server/jira/boards.fixture';
import { openJiraLogins } from '~/server/jira/login';
import type { JiraLogin, JiraRest } from '~/server/jira/panel';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

type Panels = Parameters<typeof createPanelRoutes>[0]['panels'];

export const jiraBackend = (
  overrides: Partial<SettingsValues> = {},
  rest: JiraRest = createDemoJira().rest,
  login: JiraLogin | null = DEMO_JIRA_LOGIN,
) => {
  const { view, boards, settings } = memoryJira(rest, {
    ...settingsFixture.settings,
    jiraBoard: DEMO_JIRA_BOARD,
    ...overrides,
  });

  const logins = openJiraLogins({
    row: createMemorySecretRows(login ? { jira: login } : {})('jira'),
    connect: () => rest,
    cliLogin: async () => ({ url: DEMO_JIRA_LOGIN.url, email: DEMO_JIRA_LOGIN.email }),
  });

  let isConnected = login !== null;

  const panels = {
    jira: () => requireJiraView(isConnected ? view : undefined),
    jiraBoards: boards,
    jiraLogins: {
      view: async () => (await logins).view(),
      save: async (input) => {
        await (await logins).save(input, async () => {});
        isConnected = !('remove' in input);
      },
    },
  } satisfies Partial<Panels> as unknown as Panels;

  const api = mountRoutes('/api', createPanelRoutes({ panels }));
  const calls: string[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings' && request.method === 'PUT') {
      const input = (await request.json()) as Pick<SettingsSnapshot, 'revision' | 'settings'>;

      calls.push('PUT /api/settings');

      return Response.json(await settings.update(input));
    }

    if (pathname === '/api/settings') return Response.json(await settings.snapshot());

    if (pathname.startsWith('/api/jira/') && !pathname.startsWith('/api/jira/avatar')) {
      calls.push(`${request.method} ${pathname}`);

      return api.fetch(request);
    }

    if (pathname.startsWith('/api/')) return Response.json({ error: 'Not here' }, { status: 404 });

    return undefined;
  };

  return { handleRequest, settings, calls };
};
