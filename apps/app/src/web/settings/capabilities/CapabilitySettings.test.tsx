/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, waitFor, within } from '@testing-library/react';
import type { SkillCheck } from '@visor/shared/setup/setup';
import { renderToStaticMarkup } from 'react-dom/server';

import { defaultSettings } from '~/server/settings/settings';

import { capabilitiesOptions } from '../data';
import { settingsFixture } from '../fixtures.test-utils';
import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';
import { capabilitiesFixture } from './capabilities.fixture';
import { CapabilitySettings } from './CapabilitySettings';
import type { ToolTab } from './tool-tabs';

const render = () => (['tools', 'skills', 'mcp'] as const).map(renderPart).join('');

const renderPart = (tab: ToolTab) => {
  const client = new QueryClient();

  client.setQueryData(capabilitiesOptions.queryKey, capabilitiesFixture);

  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <CapabilitySettings
        value={{ ...defaultSettings(), disabledTools: ['bash'], webFetchProvider: 'direct' }}
        onChange={() => undefined}
        disabled={false}
        tab={tab}
      />
    </QueryClientProvider>,
  );
};

// Each group head as a screen reader names it: its title, its count and what those on add up to.
const heads = (html: string) =>
  [
    ...html.matchAll(
      /class="capability-group"[^>]*aria-label="([^"]*)"|aria-label="([^"]*)"[^>]*class="capability-group"/g,
    ),
  ].map((match) => match[1] ?? match[2]);

it('groups tools by when they load and skills by where they come from, with their totals', () => {
  const html = render();

  expect(html).toContain('Brave key found. Firecrawl key missing.');
  expect(heads(html)).toEqual([
    // bash is off, so its 180 tokens aren't counted.
    'Sent with every chat, 4 tools, 3 on, 480 tokens',
    'Loaded on demand, 2 tools, all on, 200 tokens',
    'Bundled with Visor, 2 skills, all on, 172 tokens',
    // bug-hunter's own settings keep it from agents, so it's off and costs nothing.
    'Your own, 2 skills, 1 on, 25 tokens',
  ]);
  expect(html).toContain('Run a command.');
  expect(html).not.toContain('It streams output.');
  expect(html).toContain('Connected · 42 tools · Dashboards and logs');
  expect(html).toContain('Couldn&#x27;t connect: 401 Unauthorized');
  expect(html).not.toContain('On demand<');
  expect(html).not.toContain('Project chats, tickets');
  expect(html).not.toContain(' of 6 on');
  expect(html.match(/aria-label="Always on"/g)).toHaveLength(1);
  expect(html.match(/aria-label="On slash command only"/g)).toHaveLength(1);
});

const openTools = async () => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, disabledTools: ['bash', 'screen'] },
  });

  const page = await renderSettings('/settings/tools', (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return settings.handleRequest(request);

    if (pathname.endsWith('/capabilities')) return Response.json(capabilitiesFixture);

    return pathname.startsWith('/api/')
      ? Response.json({ error: 'Not here' }, { status: 404 })
      : undefined;
  });

  const tree = () => page.getByRole('treegrid', { name: 'Tools' });

  const shownTools = () =>
    [...tree().querySelectorAll('.capability-row')]
      .map((row) => row.getAttribute('data-name'))
      .join(',');

  const shown = (names: string) => waitFor(() => expect(shownTools()).toBe(names));
  const row = (name: string) => page.element(`.capability-tree [data-name="${name}"]`);

  const choose = async (choice: string) => {
    await page.user.click(page.getByRole('button', { name: /^Show tools: / }));
    await page.user.click(
      await page.findByRole('menuitemradio', { name: new RegExp(`^${choice}`) }),
    );
  };

  const detail = () => document.querySelector('section.capability-detail');

  return { ...page, settings, tree, shown, row, choose, detail };
};

const ALL = 'bash,read,stage,memory,screen,cron';

it('the menu narrows by on or off and by where tools apply, with the search', async () => {
  const { user, shown, choose, getByRole, findAllByRole, element } = await openTools();

  await shown(ALL);
  await user.click(getByRole('button', { name: 'Show tools: All tools' }));
  expect((await findAllByRole('menuitemradio')).map((item) => item.textContent)).toEqual([
    'All tools6',
    'On4',
    'Off2',
    'Every chat4',
    'Project chats and tickets1',
    'General chats1',
  ]);
  await user.keyboard('{Escape}');

  await choose('Off');
  await shown('bash,screen');
  await choose('All tools');
  await choose('General chats');
  await shown('cron');
  expect(getByRole('button', { name: 'Show tools: General chats' })).toBeTruthy();

  await choose('On');
  await shown('cron');
  expect(getByRole('button', { name: 'Show tools: On, general chats' })).toBeTruthy();

  await choose('General chats');
  await shown('read,stage,memory,cron');

  act(() => element('[aria-label="Filter tools"]').focus());
  await user.keyboard('screen');
  await shown('');
  expect(element('.capability-empty').textContent).toBe('Nothing matches “screen”.');
});

it('picking a row opens its detail, and picking it again, Escape or Close shut it', async () => {
  const { user, row, detail, getByRole } = await openTools();

  await waitFor(() => row('bash'));
  await user.click(row('bash').querySelector('.capability-row-name') as Element);

  const panel = await waitFor(() => {
    const found = detail();

    if (!found) throw new Error('No detail yet.');

    return found as HTMLElement;
  });

  expect(within(panel).getByRole('heading', { name: 'bash' })).toBeTruthy();
  expect(panel.textContent).toContain('Run a command. It streams output.');
  expect([...panel.querySelectorAll('dt')].map((term) => term.textContent)).toEqual([
    'Applies to',
    'Loaded',
    'Size',
  ]);
  expect(panel.textContent).toContain("180 tokens, none sent while it's off");

  await user.click(row('read').querySelector('.capability-row-name') as Element);
  await waitFor(() =>
    expect(detail()?.textContent).toContain('160 of the 480 tokens sent with every chat'),
  );
  expect(row('read').getAttribute('aria-selected')).toBe('true');

  await user.click(row('read').querySelector('.capability-row-name') as Element);
  await waitFor(() => expect(detail()).toBeNull());

  await user.click(row('stage').querySelector('.capability-row-name') as Element);
  await waitFor(() => expect(detail()?.textContent).toContain('Always on: Visor needs it.'));
  await user.click(getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(detail()).toBeNull());
  expect(document.activeElement).toBe(row('stage'));

  await user.click(row('memory').querySelector('.capability-row-name') as Element);
  await waitFor(() => expect(detail()?.textContent).toContain('Every chat'));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(detail()).toBeNull());
});

it("a row's switch saves without opening the row", async () => {
  const { user, row, detail, settings, shown, choose } = await openTools();

  await shown(ALL);
  await choose('Off');
  await shown('bash,screen');
  await user.click(within(row('bash')).getByRole('switch', { name: 'bash' }));
  await waitFor(() => expect(settings.snapshot().settings.disabledTools).toEqual(['screen']));
  expect(detail()).toBeNull();
  expect(row('bash').getAttribute('aria-selected')).toBe('false');
  await shown('bash,screen');
  await choose('On');
  await choose('Off');
  await shown('screen');
});

it('a group folds from its head, and a search opens it again', async () => {
  const { user, shown, element } = await openTools();

  await shown(ALL);
  await user.click(element('[aria-label^="Loaded on demand"] .capability-group-name'));
  await shown('bash,read,stage,memory');
  expect(element('[aria-label^="Loaded on demand"]').getAttribute('aria-expanded')).toBe('false');

  act(() => element('[aria-label="Filter tools"]').focus());
  await user.keyboard('cron');
  await shown('cron');
});

it("a skill's details set whether it runs on its slash command only, in its own file", async () => {
  let skills = capabilitiesFixture.skills;
  const sent: unknown[] = [];
  const settings = fakeSettings(settingsFixture);

  const page = await renderSettings('/settings/tools?part=skills', async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return settings.handleRequest(request);

    if (pathname === '/api/capabilities/skill-slash-only') {
      const change = (await request.json()) as { name: string; slashOnly: boolean };

      sent.push(change);
      skills = skills.map((skill) =>
        skill.name === change.name ? { ...skill, manualOnly: change.slashOnly } : skill,
      );
    }

    return pathname.startsWith('/api/capabilities')
      ? Response.json({ ...capabilitiesFixture, skills })
      : Response.json({ error: 'Not here' }, { status: 404 });
  });

  const row = () => page.element('[aria-label="Skills"] [data-name="bug-hunter"]');

  await waitFor(() => row());
  expect(within(row()).queryByRole('switch')).toBeNull();
  await page.user.click(row().querySelector('.capability-row-name') as Element);

  const slashOnly = await page.findByRole('switch', { name: 'bug-hunter on slash command only' });

  expect(
    slashOnly.getAttribute('aria-checked') ?? (slashOnly as HTMLInputElement).checked,
  ).toBeTruthy();
  await page.user.click(slashOnly);
  await waitFor(() => expect(sent).toEqual([{ name: 'bug-hunter', slashOnly: false }]));
  await waitFor(() =>
    expect(within(row()).getByRole('switch', { name: 'bug-hunter' })).toBeTruthy(),
  );
});

it('shows bundled skill actions for missing, outdated, and installed skills', async () => {
  const requests: { path: string; body: unknown }[] = [];
  const settings = fakeSettings(settingsFixture);

  let bundledSkills: SkillCheck[] = [
    {
      name: 'agent-desktop',
      description: 'Operate desktop applications.',
      installed: true,
      status: 'outdated',
      origin: 'visor',
    },
    {
      name: 'pr-babysit',
      description: 'Drive a pull request to green.',
      installed: true,
      status: 'current',
      origin: 'visor',
    },
    {
      name: 'visor-private-cli',
      description: 'Use the DESSA visor commands.',
      installed: false,
      status: 'missing',
      origin: 'cli',
      cliName: 'DESSA',
    },
  ];

  const page = await renderSettings('/settings/tools?part=skills', async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return settings.handleRequest(request);

    if (pathname === '/api/setup/skills/install' || pathname === '/api/setup/skills/remove') {
      const body = (await request.json()) as { names: string[]; force?: boolean };

      requests.push({ path: pathname, body });
      bundledSkills = bundledSkills.map((skill) =>
        body.names.includes(skill.name)
          ? {
              ...skill,
              installed: pathname.endsWith('/install'),
              status: pathname.endsWith('/install') ? ('current' as const) : ('missing' as const),
            }
          : skill,
      );

      return Response.json({ folder: '~/.agents/skills', skills: bundledSkills });
    }

    return pathname.startsWith('/api/capabilities')
      ? Response.json({ ...capabilitiesFixture, bundledSkills })
      : Response.json({ error: 'Not here' }, { status: 404 });
  });

  const panel = await page.findByRole('region', { name: 'Bundled skills' });

  expect(panel.textContent).toContain('DESSA');
  expect(panel.textContent).toContain('1 not installed · 1 update available');

  await page.user.click(within(panel).getByRole('button', { name: 'Install visor-private-cli' }));
  await waitFor(() =>
    expect(requests).toEqual([
      { path: '/api/setup/skills/install', body: { names: ['visor-private-cli'] } },
    ]),
  );

  await page.user.click(within(panel).getByRole('button', { name: 'Update agent-desktop' }));
  await waitFor(() =>
    expect(requests.at(-1)).toEqual({
      path: '/api/setup/skills/install',
      body: { names: ['agent-desktop'] },
    }),
  );

  const prRow = page.element('[aria-label="Skills"] [data-name="pr-babysit"]');

  await page.user.click(prRow.querySelector('.capability-row-name') as Element);

  const detail = await page.findByRole('region', { name: 'pr-babysit' });

  await page.user.click(within(detail).getByRole('button', { name: 'Remove' }));
  await waitFor(() =>
    expect(requests.at(-1)).toEqual({
      path: '/api/setup/skills/remove',
      body: { names: ['pr-babysit'] },
    }),
  );
});

it('confirms before sending force bundled skill actions', async () => {
  const requests: { path: string; body: unknown }[] = [];
  const settings = fakeSettings(settingsFixture);

  let bundledSkills: SkillCheck[] = [
    {
      name: 'agent-desktop',
      description: 'Operate desktop applications.',
      installed: true,
      status: 'modified',
      origin: 'visor',
    },
    {
      name: 'pr-babysit',
      description: 'Drive a pull request to green.',
      installed: true,
      status: 'modified',
      origin: 'visor',
    },
    {
      name: 'unslop',
      description: 'Trim filler prose.',
      installed: true,
      status: 'foreign',
      origin: 'visor',
    },
    {
      name: 'gh-stack',
      description: 'Manage stacked pull requests.',
      installed: false,
      status: 'unreadable',
      origin: 'visor',
      error: 'Broken link',
    },
  ];

  const page = await renderSettings('/settings/tools?part=skills', async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return settings.handleRequest(request);

    if (pathname === '/api/setup/skills/install' || pathname === '/api/setup/skills/remove') {
      const body = (await request.json()) as { names: string[]; force?: boolean };

      requests.push({ path: pathname, body });
      bundledSkills = bundledSkills.map((skill) =>
        body.names.includes(skill.name)
          ? {
              ...skill,
              installed: pathname.endsWith('/install'),
              status: pathname.endsWith('/install') ? ('current' as const) : ('missing' as const),
            }
          : skill,
      );

      return Response.json({ folder: '~/.agents/skills', skills: bundledSkills });
    }

    return pathname.startsWith('/api/capabilities')
      ? Response.json({ ...capabilitiesFixture, bundledSkills })
      : Response.json({ error: 'Not here' }, { status: 404 });
  });

  const openDetail = async (name: string) => {
    const row = await waitFor(() => page.element(`[aria-label="Skills"] [data-name="${name}"]`));

    await page.user.click(row.querySelector('.capability-row-name') as Element);

    return page.findByRole('region', { name });
  };

  const agentDetail = await openDetail('agent-desktop');

  await page.user.click(within(agentDetail).getByRole('button', { name: 'Reset to bundled' }));

  const resetDialog = await page.findByRole('alertdialog');

  expect(requests).toEqual([]);
  await page.user.click(within(resetDialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(page.queryByRole('alertdialog')).toBeNull());
  expect(requests).toEqual([]);

  await page.user.click(within(agentDetail).getByRole('button', { name: 'Reset to bundled' }));
  await page.user.click(
    within(await page.findByRole('alertdialog')).getByRole('button', { name: 'Reset' }),
  );
  await waitFor(() =>
    expect(requests).toEqual([
      { path: '/api/setup/skills/install', body: { names: ['agent-desktop'], force: true } },
    ]),
  );
  await waitFor(() => expect(page.queryByRole('alertdialog')).toBeNull());

  const prDetail = await openDetail('pr-babysit');

  await page.user.click(within(prDetail).getByRole('button', { name: 'Remove' }));

  const removeDialog = await page.findByRole('alertdialog');

  expect(requests).toHaveLength(1);
  await page.user.click(within(removeDialog).getByRole('button', { name: 'Remove' }));
  await waitFor(() =>
    expect(requests.at(-1)).toEqual({
      path: '/api/setup/skills/remove',
      body: { names: ['pr-babysit'], force: true },
    }),
  );

  const unslopDetail = await openDetail('unslop');

  await page.user.click(within(unslopDetail).getByRole('button', { name: 'Replace with bundled' }));

  const replaceDetailDialog = await page.findByRole('alertdialog');

  expect(requests).toHaveLength(2);
  await page.user.click(within(replaceDetailDialog).getByRole('button', { name: 'Replace' }));
  await waitFor(() =>
    expect(requests.at(-1)).toEqual({
      path: '/api/setup/skills/install',
      body: { names: ['unslop'], force: true },
    }),
  );

  const panel = await page.findByRole('region', { name: 'Bundled skills' });

  await page.user.click(within(panel).getByRole('button', { name: 'Replace gh-stack' }));

  const replacePanelDialog = await page.findByRole('alertdialog');

  expect(requests).toHaveLength(3);
  await page.user.click(within(replacePanelDialog).getByRole('button', { name: 'Replace' }));
  await waitFor(() =>
    expect(requests.at(-1)).toEqual({
      path: '/api/setup/skills/install',
      body: { names: ['gh-stack'], force: true },
    }),
  );
});
