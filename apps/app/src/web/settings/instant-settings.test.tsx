/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { Capabilities } from '@visor/shared/tools/capabilities';
import { toastViews } from '@visor/ui/toasts/toast';

import { calendarsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';
import { fakeSettings } from './settings-server.fixture';

const capabilities: Capabilities = {
  tools: [
    { name: 'bash', description: 'Run a command.', required: false, deferred: false, tokens: 180 },
  ],
  skills: [],
  mcpServers: [],
  webKeys: { brave: true, firecrawl: false },
};

const extras = (request: Request) => {
  const { pathname } = new URL(request.url);

  if (pathname === '/api/calendar/calendars') return Response.json(calendarsFixture);

  if (pathname === '/api/capabilities') return Response.json(capabilities);

  if (pathname === '/api/error-reports') return Response.json({ state: 'off' });

  return pathname.startsWith('/api/')
    ? Response.json({ error: 'Not here' }, { status: 404 })
    : undefined;
};

type Control = {
  page: string;
  role: 'switch' | 'radio';
  name: RegExp;
  on: boolean;
  failure: string;
};

const CONTROLS: Control[] = [
  {
    page: 'sidebar',
    role: 'switch',
    name: /^Show Calendar$/,
    on: true,
    failure: "Couldn't turn off the Calendar view",
  },
  {
    page: 'notifications',
    role: 'switch',
    name: /^Event reminders/,
    on: true,
    failure: "Couldn't turn off event reminders",
  },
  {
    page: 'calendars',
    role: 'switch',
    name: /^Cave/,
    on: true,
    failure: "Couldn't turn off the Cave calendar",
  },
  {
    page: 'models',
    role: 'switch',
    name: /^Fast mode/,
    on: false,
    failure: "Couldn't turn on fast mode",
  },
  {
    page: 'models',
    role: 'radio',
    name: /^5 minutes/,
    on: false,
    failure: "Couldn't keep conversations cached for 5 minutes",
  },
  {
    page: 'models',
    role: 'switch',
    name: /^Summarize long chats early/,
    on: true,
    failure: "Couldn't turn off early summaries",
  },
  {
    page: 'tools',
    role: 'switch',
    name: /^bash/,
    on: true,
    failure: "Couldn't turn off the bash tool",
  },
  {
    page: 'tools',
    role: 'radio',
    name: /^Brave/,
    on: false,
    failure: "Couldn't change the web search provider",
  },
  {
    page: 'advanced',
    role: 'switch',
    name: /^Send error reports/,
    on: false,
    failure: "Couldn't turn on error reports",
  },
  {
    page: 'advanced',
    role: 'switch',
    name: /^Say when a new version is out/,
    on: true,
    failure: "Couldn't turn off new version notes",
  },
  {
    page: 'workflow',
    role: 'radio',
    name: /^Auto/,
    on: false,
    failure: "Couldn't start new tasks in auto mode",
  },
  {
    page: 'advanced',
    role: 'switch',
    name: /^Orchestrator/,
    on: false,
    failure: "Couldn't turn on Orchestrator",
  },
  {
    page: 'github',
    role: 'radio',
    name: /^Only mine/,
    on: false,
    failure: "Couldn't change whose repositories show",
  },
];

for (const { page, role, name, on, failure } of CONTROLS) {
  it(`${page}: ${name.source} applies before the server answers and flips back when refused`, async () => {
    const settings = fakeSettings();

    const view = await renderSettings(
      `/settings/${page}`,
      (request) => settings.handleRequest(request) ?? extras(request),
    );

    const control = await screen.findByRole<HTMLInputElement>(role, { name });

    expect(control.checked).toBe(on);

    settings.hold();
    await view.user.click(control);

    expect(control.checked).toBe(!on);
    await waitFor(() => expect(settings.waiting()).toBe(1));
    expect(document.querySelector('.settings-save')).toBeNull();

    settings.release({ refuse: 'Saving is off for this test.' });

    await waitFor(() => expect(control.checked).toBe(on));
    expect(Object.values(toastViews.getState()).map(({ title }) => title)).toEqual([failure]);
  });
}
