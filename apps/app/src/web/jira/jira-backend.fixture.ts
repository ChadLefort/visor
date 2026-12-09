import type { SettingsSnapshot, SettingsValues } from '@visor/shared/settings/settings';

import { createDemoJira } from '~/demo/integrations';
import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { mountRoutes } from '~/lib/http/routes.fixture';
import { createPanelRoutes } from '~/server/integrations/panel-http.fixture';
import { memoryJira } from '~/server/jira/boards.fixture';
import type { JiraRest } from '~/server/jira/panel';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

type Panels = Parameters<typeof createPanelRoutes>[0]['panels'];

/**
 * The demo's Jira through the real routes and board service, with settings kept in memory, so a
 * page's board picks and saves land where it reads them back.
 */
export const jiraBackend = (
  overrides: Partial<SettingsValues> = {},
  rest: JiraRest = createDemoJira().rest,
) => {
  const { view, boards, settings } = memoryJira(rest, {
    ...settingsFixture.settings,
    jiraBoard: DEMO_JIRA_BOARD,
    ...overrides,
  });

  const panels = { jira: () => view, jiraBoards: boards } as unknown as Panels;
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
