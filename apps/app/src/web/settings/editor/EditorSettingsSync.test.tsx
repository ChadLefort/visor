/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, waitFor } from '@testing-library/react';
import { editorSettings } from '@visor/editor/settings/store';
import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import { DEFAULT_EDITOR_SETTINGS } from '@visor/shared/code/editor-settings';
import type { SettingsSnapshot, SettingsUpdate } from '@visor/shared/settings/settings';
import { testQueryClient } from '@visor/testing/render.fixture';

import { SESSION_KEY } from '~/web/data/query-keys';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { EditorSettingsSync } from './EditorSettingsSync';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

it('applies editor settings from the server while keeping device-local languages', async () => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(SESSION_KEY, { authenticated: true, requiresAuth: true });
  editorSettings.setState({ ...DEFAULT_EDITOR_SETTINGS, languagesSeen: ['swift'] });

  const serverSnapshot: SettingsSnapshot = {
    ...settingsFixture,
    settings: {
      ...settingsFixture.settings,
      editor: { ...DEFAULT_EDITOR_SETTINGS, wordWrap: true, autosave: 'delay' },
    },
  };

  await renderWebComponent(<EditorSettingsSync />, {
    queryClient,
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === AUTH_ENDPOINTS.session) {
        return json({ authenticated: true, requiresAuth: true });
      }

      if (pathname === '/api/settings' && request.method === 'GET') {
        return json(serverSnapshot);
      }
    },
  });

  await waitFor(() => {
    expect(editorSettings.getState().wordWrap).toBe(true);
    expect(editorSettings.getState().autosave).toBe('delay');
  });

  expect(editorSettings.getState().languagesSeen).toEqual(['swift']);

  act(() => {
    queryClient.setQueryData(SETTINGS_KEY, {
      ...serverSnapshot,
      revision: serverSnapshot.revision + 1,
      settings: {
        ...serverSnapshot.settings,
        editor: { ...DEFAULT_EDITOR_SETTINGS, wordWrap: false, inApp: true },
      },
    });
  });

  await waitFor(() => {
    expect(editorSettings.getState().wordWrap).toBe(false);
    expect(editorSettings.getState().inApp).toBe(true);
  });
});

it('saves local shared editor changes to the server and ignores device-local languagesSeen', async () => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(SESSION_KEY, { authenticated: true, requiresAuth: true });

  const saved: SettingsUpdate[] = [];
  let current: SettingsSnapshot = {
    ...settingsFixture,
    settings: { ...settingsFixture.settings, editor: { ...DEFAULT_EDITOR_SETTINGS } },
  };

  await renderWebComponent(<EditorSettingsSync />, {
    queryClient,
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === AUTH_ENDPOINTS.session) {
        return json({ authenticated: true, requiresAuth: true });
      }

      if (pathname !== '/api/settings') return undefined;

      if (request.method === 'GET') return json(current);

      if (request.method === 'PUT') {
        const body = (await request.json()) as SettingsUpdate;

        saved.push(body);
        current = { ...current, revision: current.revision + 1, settings: body.settings };

        return json(current);
      }
    },
  });

  await waitFor(() => {
    expect(queryClient.getQueryData(SETTINGS_KEY)).toBeDefined();
  });

  act(() => {
    editorSettings.setState({ languagesSeen: ['typescript'] });
  });

  act(() => {
    editorSettings.setState({ relativeNumbers: true });
  });

  await waitFor(() => {
    expect(saved).toHaveLength(1);
  });

  expect(saved[0]?.settings.editor?.relativeNumbers).toBe(true);
  expect(saved[0]?.settings.editor).not.toHaveProperty('languagesSeen');
  await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));
});

it('does not read or write settings when signed out behind auth', async () => {
  const queryClient = testQueryClient();
  let settingsRequests = 0;
  let sessionReads = 0;

  queryClient.setQueryData(SESSION_KEY, { authenticated: false, requiresAuth: true });

  await renderWebComponent(<EditorSettingsSync />, {
    queryClient,
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === AUTH_ENDPOINTS.session) {
        sessionReads += 1;

        return json({ authenticated: false, requiresAuth: true });
      }

      if (pathname === '/api/settings') {
        settingsRequests += 1;

        return json(settingsFixture);
      }
    },
  });

  await waitFor(() => {
    expect(sessionReads).toBeGreaterThan(0);
  });

  act(() => {
    editorSettings.setState({ wordWrap: true });
  });

  expect(settingsRequests).toBe(0);
});
