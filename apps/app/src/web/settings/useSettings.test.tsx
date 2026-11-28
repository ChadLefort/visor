import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

import { useCalendarEvents } from '~/web/calendar/hooks';
import { agentDefinitionsOptions } from '~/web/conversation/mentions/agent-definitions';
import { SESSION_KEY } from '~/web/data/query-keys';

import { SETTINGS_KEY } from './data';
import { settingsFixture } from './fixtures.test-utils';
import { useSaveSettings } from './useSettings';

afterEach(() => mock.restore());

// Reading a query once gives the cache its options, the settings it reads among them.
const observe = (client: QueryClient, read: () => unknown) => {
  const Probe = () => {
    read();

    return null;
  };

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );
};

const mount = (client: QueryClient) => {
  const state: { current?: ReturnType<typeof useSaveSettings> } = {};

  const keep = (current: typeof state.current) => (state.current = current);

  const Probe = () => {
    keep(useSaveSettings());

    return null;
  };

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );

  if (!state.current) throw new Error('Settings mutation did not render');

  return state.current;
};

it('updates only saved settings after the server receipt, leaving runtime snapshots and model selections alone', async () => {
  const client = new QueryClient();

  const saved = {
    ...settingsFixture,
    revision: 5,
    settings: { ...settingsFixture.settings, jiraEnabled: true },
  };

  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(['snapshot', 'PROJ-9'], { fixture: 'active runtime unchanged' });
  client.setQueryData(['models', 'PROJ-9'], { fixture: 'model unchanged' });

  const fetch = spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(saved));

  try {
    await mount(client).mutateAsync({
      revision: settingsFixture.revision,
      settings: saved.settings,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(SETTINGS_KEY)).toEqual(saved);
    expect(client.getQueryData(['snapshot', 'PROJ-9'])).toEqual({
      fixture: 'active runtime unchanged',
    });
    expect(client.getQueryData(['models', 'PROJ-9'])).toEqual({ fixture: 'model unchanged' });
  } finally {
    client.clear();
  }
});

it('saves the new-admission default without restart or any existing-ticket, model, or execution mutation', async () => {
  const client = new QueryClient();

  const current = {
    ...settingsFixture,
    activeRevision: settingsFixture.revision,
    restartRequired: false,
  };

  const settings = { ...current.settings, workflowDefaultMode: 'auto' as const };
  const saved = { ...current, revision: 5, settings };

  client.setQueryData(SETTINGS_KEY, current);
  client.setQueryData(['snapshot', 'PROJ-9'], { fixture: 'captured admission remains Manual' });
  client.setQueryData(['models', 'PROJ-9'], 'unchanged');

  const fetch = spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(saved));

  try {
    await mount(client).mutateAsync({ revision: 4, settings });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ revision: 4, settings }),
      }),
    );
    expect(client.getQueryData(SETTINGS_KEY)).toEqual(saved);
    expect(client.getQueryData(['snapshot', 'PROJ-9'])).toEqual({
      fixture: 'captured admission remains Manual',
    });
    expect(client.getQueryData(['models', 'PROJ-9'])).toBe('unchanged');
  } finally {
    client.clear();
  }
});

it('does not restore a settings cache after logout while a save receipt is in flight', async () => {
  const client = new QueryClient();

  client.setQueryData(SESSION_KEY, { authenticated: true, requiresAuth: true });
  let respond: ((response: Response) => void) | undefined;
  let requested: (() => void) | undefined;

  const response = new Promise<Response>((resolve) => {
    respond = resolve;
  });

  const requestStarted = new Promise<void>((resolve) => {
    requested = resolve;
  });

  const fetch = Object.assign(
    () => {
      requested?.();

      return response;
    },
    { preconnect: () => {} },
  );

  spyOn(globalThis, 'fetch').mockImplementationOnce(fetch);

  try {
    const saving = mount(client).mutateAsync({ revision: 4, settings: settingsFixture.settings });

    await requestStarted;
    client.clear();
    client.setQueryData(SESSION_KEY, { authenticated: false, requiresAuth: true, owner: null });
    respond?.(Response.json({ ...settingsFixture, revision: 5 }));
    await saving;
    expect(client.getQueryData(SETTINGS_KEY)).toBeUndefined();
  } finally {
    client.clear();
  }
});

it('never retries or replaces cached values on revision conflict, and refreshes only the settings observation', async () => {
  const client = new QueryClient();

  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(['snapshot', 'PROJ-9'], 'unchanged');

  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json(
      { error: 'Settings changed. Reload before saving.', code: 'settings-conflict' },
      { status: 400 },
    ),
  );

  try {
    await expect(
      mount(client).mutateAsync({
        revision: 4,
        settings: { ...settingsFixture.settings, port: 5401 },
      }),
    ).rejects.toThrow('Settings changed');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(SETTINGS_KEY)).toEqual(settingsFixture);
    expect(client.getQueryState(SETTINGS_KEY)?.isInvalidated).toBe(true);
    expect(client.getQueryState(['snapshot', 'PROJ-9'])?.isInvalidated).toBe(false);
  } finally {
    client.clear();
  }
});

it('refreshes every cached agent catalog when the global directory changes', async () => {
  const client = new QueryClient();
  const plain = agentDefinitionsOptions().queryKey;
  const project = agentDefinitionsOptions('PROJ-1').queryKey;

  const saved = {
    ...settingsFixture,
    revision: 5,
    settings: { ...settingsFixture.settings, agentsRoot: '/new/agents' },
  };

  client.setQueryData(SETTINGS_KEY, settingsFixture);
  observe(client, () => useQuery(agentDefinitionsOptions()));
  observe(client, () => useQuery(agentDefinitionsOptions('PROJ-1')));
  client.setQueryData(plain, []);
  client.setQueryData(project, []);
  spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(saved));

  await mount(client)
    .mutateAsync({ revision: 4, settings: saved.settings })
    .finally(() => {
      expect(client.getQueryState(plain)?.isInvalidated).toBe(true);
      expect(client.getQueryState(project)?.isInvalidated).toBe(true);
      client.clear();
    });
});

for (const patch of [{ eventReminder: '30m' as const }, { newEventCalendar: 'google:work' }]) {
  it(`refreshes calendar responses after changing ${Object.keys(patch)[0]}`, async () => {
    const client = new QueryClient();

    const saved = {
      ...settingsFixture,
      revision: 5,
      settings: { ...settingsFixture.settings, ...patch },
    };

    const range = { start: '2026-11-01', end: '2026-11-08', timeZone: 'UTC' };

    client.setQueryData(SETTINGS_KEY, settingsFixture);
    observe(client, () => useCalendarEvents(range));
    spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(saved));

    try {
      await mount(client).mutateAsync({ revision: 4, settings: saved.settings });
      expect(client.getQueryState(['calendar', range])?.isInvalidated).toBe(true);
    } finally {
      client.clear();
    }
  });
}
