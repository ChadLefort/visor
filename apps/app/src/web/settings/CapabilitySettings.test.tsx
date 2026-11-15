/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import type { Capabilities } from '@visor/shared/capabilities';
import { renderToStaticMarkup } from 'react-dom/server';

import { defaultSettings } from '@/server/settings/settings';

import { CapabilitySettings } from './CapabilitySettings';
import { settingsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';
import { fakeSettings } from './settings-server.fixture';

const capabilities: Capabilities = {
  tools: [
    {
      name: 'bash',
      description: 'Run a command. It streams output.',
      required: false,
      deferred: false,
      tokens: 180,
    },
    {
      name: 'screen_open',
      description: 'Open a web address.',
      required: false,
      deferred: true,
      tokens: 140,
    },
    {
      name: 'stage_report',
      description: 'Finish the stage.',
      required: true,
      deferred: false,
      tokens: 200,
    },
  ],
  skills: [
    {
      name: 'pr-babysit',
      description: 'Drive a PR to green.',
      path: '/s/a',
      manualOnly: false,
      bundled: false,
      tokens: 30,
    },
    {
      name: 'bug-hunter',
      description: 'Find bugs.',
      path: '/s/b',
      manualOnly: true,
      bundled: false,
      tokens: 0,
    },
  ],
  mcpServers: [
    {
      name: 'grafana',
      description: 'Dashboards and logs',
      transport: 'stdio',
      status: 'connected',
      tools: 42,
    },
  ],
  webKeys: { brave: true, firecrawl: false },
};

const render = () => {
  const client = new QueryClient();

  client.setQueryData(['capabilities'], capabilities);

  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <CapabilitySettings
        value={{ ...defaultSettings(), disabledTools: ['bash'], webFetchProvider: 'direct' }}
        disabled={false}
      />
    </QueryClientProvider>,
  );
};

it('shows each tool and skill with a switch, and the web key status', () => {
  const html = render();

  expect(html).toContain('Brave key found. Firecrawl key missing.');
  expect(html).toContain('2 of 3 on');
  expect(html.match(/1 of 2 on/g)).toHaveLength(1);
  expect(html.match(/On demand<\/span>/g)).toHaveLength(1);
  // stage_report reaches project chats and tickets only; bash and screen_open reach every one.
  expect(html.match(/capability-scope">([^<]*)</g)).toEqual([
    'capability-scope">Project chats, tickets<',
  ]);
  expect(html).toContain('Run a command.');
  expect(html).not.toContain('It streams output.');
  expect(html).toContain('Always on: Visor needs it.');
  expect(html).toContain('Its own settings keep it from agents.');
  expect(html).toContain('Connected · 42 tools · Dashboards and logs');
  // The stage_report, pr-babysit and grafana switches, one choice per provider and each list's
  // All view; bash is off.
  expect(html.match(/data-selected="true"/g)).toHaveLength(9);
});

const tool = (name: string, more: Partial<Capabilities['tools'][number]> = {}) => ({
  name,
  description: `The ${name} tool.`,
  required: false,
  deferred: false,
  tokens: 100,
  ...more,
});

const toolChoices: Capabilities = {
  tools: [
    tool('bash'),
    tool('read'),
    tool('screen_open', { deferred: true }),
    tool('screen_click', { deferred: true }),
    tool('stage_report', { required: true }),
    tool('memory'),
  ],
  skills: [
    {
      name: 'pr-babysit',
      description: 'Drive a PR.',
      path: '/s/a',
      manualOnly: false,
      bundled: false,
      tokens: 30,
    },
  ],
  mcpServers: [],
  webKeys: { brave: false, firecrawl: false },
};

// Settings' Tools page, with bash and screen_open off.
const openTools = async () => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, disabledTools: ['bash', 'screen_open'] },
  });

  const page = await renderSettings('/settings/tools', (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return settings.handleRequest(request);

    if (pathname.endsWith('/capabilities')) return Response.json(toolChoices);

    return pathname.startsWith('/api/')
      ? Response.json({ error: 'Not here' }, { status: 404 })
      : undefined;
  });

  const shownTools = () =>
    [...document.querySelectorAll('[aria-label="Tools"] .capability-name')]
      .map((name) => name.textContent)
      .join(',');

  const shown = (names: string) => waitFor(() => expect(shownTools()).toBe(names));

  // Each choice as a screen reader names it, its label and then its count.
  const choices = (list: string) =>
    page
      .getAllByRole('radio')
      .filter((radio) => radio.closest(`[aria-label="Show ${list}"]`))
      .map((radio) => radio.getAttribute('aria-label'))
      .join('|');

  const pick = async (choice: string) => {
    const radio = page
      .getAllByRole('radio')
      .find(
        (each) =>
          each.closest('[aria-label="Show tools"]') &&
          each.getAttribute('aria-label')?.startsWith(`${choice}, `),
      );

    if (!radio) throw new Error(`No tool choice reads ${choice}.`);

    await page.user.click(radio);
  };

  const focus = (selector: string) => act(() => page.element(selector).focus());

  return { ...page, shown, choices, pick, focus };
};

it('the tool choices narrow the list and combine with the text filter', async () => {
  const { user, element, shown, choices, pick, focus } = await openTools();

  await shown('bash,read,screen_open,screen_click,stage_report,memory');
  expect(choices('tools')).toBe('All, 6|On, 4|Off, 2|On demand, 2|Always on, 1');

  await pick('Off');
  await shown('bash,screen_open');

  focus('[aria-label="Filter tools"]');
  await user.keyboard('screen');
  await shown('screen_open');

  await pick('Always on');
  await shown('');
  expect(element('.capability-empty').textContent).toBe('Nothing matches “screen”.');

  // Skills are never on demand or always on, so those choices stay off their list.
  expect(choices('skills')).toBe('All, 1|On, 1|Off, 0');
});

it('marks the tools that reach only some conversations, and the filter finds them by it', async () => {
  const { user, shown, focus } = await openTools();

  await shown('bash,read,screen_open,screen_click,stage_report,memory');

  const scope = (name: string) =>
    [...document.querySelectorAll('[aria-label="Tools"] li')]
      .find((row) => row.querySelector('.capability-name')?.textContent === name)
      ?.querySelector('.capability-scope')?.textContent;

  expect(scope('memory')).toBe('General chats');
  expect(scope('stage_report')).toBe('Project chats, tickets');
  expect(scope('bash')).toBeUndefined();

  focus('[aria-label="Filter tools"]');
  await user.keyboard('general chats');
  await shown('memory');
});

it('a row switched under Off stays, with focus, until the view changes', async () => {
  const { user, shown, choices, pick, focus } = await openTools();

  await shown('bash,read,screen_open,screen_click,stage_report,memory');
  await pick('Off');
  await shown('bash,screen_open');
  focus('[aria-label="Tools"] li input[role="switch"]');
  await user.keyboard(' ');
  await waitFor(() => expect(choices('tools')).toContain('Off, 1'));
  await shown('bash,screen_open');
  expect(
    document.activeElement?.closest('li')?.querySelector('.capability-name')?.textContent,
  ).toBe('bash');

  await pick('All');
  await pick('Off');
  await shown('screen_open');
});
