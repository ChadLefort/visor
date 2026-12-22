import { afterEach, expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { instanceColor } from '@visor/shared/link/instances';
import { itemNeed } from '@visor/shared/needs-you/listed-needs';
import type { SettingsSnapshot } from '@visor/shared/settings/settings';
import { renderToStaticMarkup } from 'react-dom/server';

import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { useLinkedItems } from '~/web/tickets/linked-items';
import { PriorityList } from '~/web/tickets/PriorityList';
import { SnoozedList } from '~/web/tickets/SnoozedList';

import { InstanceSwitcher } from './InstanceSwitcher';
import { switchInstance, useInstanceAvailability } from './useInstances';

const LinkedLists = ({ selected }: { selected: string }) => {
  const remote = useLinkedItems();

  return (
    <>
      <PriorityList
        needs={remote.waiting.map(itemNeed)}
        working={remote.working.map(itemNeed)}
        selected={selected}
        onSelect={() => {}}
      />
      <SnoozedList items={[]} remote={remote.snoozed} selected={selected} onSelect={() => {}} />
    </>
  );
};

it('shows linked sessions with their owning device and leaves idle chats out of Now', () => {
  const client = new QueryClient();

  const item = {
    key: 'chat-1',
    summary: 'Active chat',
    kind: 'chat',
    status: 'running',
    updatedAt: '2026-10-29T12:00:00Z',
  };

  client.setQueryData(
    ['instances', 'now'],
    [
      {
        instance: { url: 'https://tower.example.com', name: 'Tower' },
        items: [item, { ...item, key: 'idle', summary: 'Idle chat', status: 'waiting' }],
      },
      {
        instance: { url: 'https://mac.example.com', name: 'Mac' },
        items: [{ ...item, status: 'blocked' }],
      },
    ],
  );

  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <LinkedLists selected="chat-1" />
    </QueryClientProvider>,
  );

  expect(html).toContain('Active chat on Tower');
  expect(html).toContain('Active chat on Mac');
  expect(html).not.toContain('Idle chat');
  expect(html.indexOf('Active chat on Mac')).toBeLessThan(html.indexOf('Active chat on Tower'));
  expect(html).not.toContain('aria-current="page"');
});

it('keeps remote snoozed summaries separate from Now and sends the owner to their instance to unsnooze', () => {
  const client = new QueryClient();

  client.setQueryData(
    ['instances', 'now'],
    [
      {
        instance: { url: 'https://tower.example.com', name: 'Tower' },
        items: [
          {
            key: 'remote',
            summary: 'Remote snoozed work',
            status: 'running',
            updatedAt: new Date().toISOString(),
            snoozedUntil: new Date(Date.now() + 3_600_000).toISOString(),
          },
        ],
      },
    ],
  );

  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <LinkedLists selected="" />
    </QueryClientProvider>,
  );

  expect(html).toContain('Snoozed conversations');
  expect(html).toContain('Remote snoozed work on Tower');
  expect(html).toContain('Open on Tower to unsnooze');
  expect(html).not.toContain('Needs you and working');
  expect(html).not.toContain('aria-label="Unsnooze Remote snoozed work"');
});

const tower = 'https://visor-tower.example.com';
const mac = 'http://127.0.0.1:3141';
const page = globalThis as { window?: unknown };

afterEach(() => {
  delete page.window;
});

const render = (client = new QueryClient()) =>
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <InstanceSwitcher />
    </QueryClientProvider>,
  );

it('shows the instance the desktop window is on', () => {
  page.window = {
    location: { origin: tower },
    visorDesktop: {
      instances: [
        { name: 'This Mac', url: mac },
        { name: 'Tower', url: tower, color: '#123456', icon: 'ubuntu' },
      ],
    },
  };

  const html = render();

  expect(html).toMatch(/class="instance-badge"[^>]*>\s*<svg/);

  expect(html).toContain('background:#123456;color:#ffffff');

  expect(html).toContain('aria-label="Instance: Tower. Switch"');
  expect(html).toContain('>Tower</span>');
});

it('uses the chosen badge color, or the same one for the same name without one', () => {
  expect(instanceColor({ name: 'Tower', color: '#ff0000' })).toBe('#ff0000');
  expect(instanceColor({ name: 'Tower' })).toBe(instanceColor({ name: 'tower' }));
  expect(instanceColor({ name: 'Tower' })).not.toBe(instanceColor({ name: 'MacBook' }));
});

it('keeps the switcher available without an offline banner', () => {
  page.window = {
    location: { origin: 'https://visor.example.com', hostname: 'visor.example.com' },
  };

  const client = new QueryClient();
  const snapshot: SettingsSnapshot = settingsFixture;

  client.setQueryData(SETTINGS_KEY, {
    ...snapshot,
    settings: { ...snapshot.settings, instances: [{ name: 'Tower', url: tower }] },
  });
  client.setQueryData(['instances', 'status'], { [tower]: false });
  expect(render(client)).not.toContain('Can’t reach Tower');
  expect(render(client)).not.toContain('disabled');
  expect(render(client)).not.toContain('Open Local Network Settings');
  client.setQueryData(['instances', 'status'], { [tower]: true });
  expect(render(client)).toContain('>visor</span>');

  client.setQueryData(SETTINGS_KEY, {
    ...snapshot,
    settings: {
      ...snapshot.settings,
      instanceName: 'MacBook',
      instanceColor: '#c586c0',
      instances: [{ name: 'Tower', url: tower, color: '#123456' }],
    },
  });

  const named = render(client);

  expect(named).toContain('>MacBook</span>');
  expect(named).toContain('background:#c586c0;color:#1b1f24');

  client.setQueryData(SETTINGS_KEY, snapshot);
  expect(render(client)).toBe('');
});

it('recognizes this Mac when another instance links to it by its shared address', async () => {
  const switched: unknown[][] = [];
  const opened: unknown[][] = [];

  page.window = {
    location: { origin: tower },
    open: (...args: unknown[]) => opened.push(args),
    visorDesktop: {
      instances: [
        { name: 'MacBook', url: mac },
        { name: 'Tower', url: tower },
      ],
      switchInstance: (...args: unknown[]) => switched.push(args),
    },
  };

  const shared = 'https://visor-macbook.example.com';

  await switchInstance(tower, '/', 'Tower');
  await switchInstance(shared, '/', 'MacBook');
  await switchInstance(shared, '/', 'Someone else');
  await switchInstance(shared);

  expect(switched).toEqual([
    [tower, undefined],
    [mac, undefined],
  ]);
  expect(opened).toEqual([
    [`${shared}/`, '_blank', 'noopener'],
    [`${shared}/`, '_blank', 'noopener'],
  ]);
});

it('knows only the loopback instance runs on this computer', () => {
  page.window = {
    location: { origin: tower },
    visorDesktop: {
      instances: [
        { name: 'MacBook', url: mac },
        { name: 'Tower', url: tower },
      ],
    },
  };

  const Probe = () => (
    <>
      {useInstanceAvailability().instances.map(
        ({ name, local, current }) => `${name}:${local}:${current};`,
      )}
    </>
  );

  expect(
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <Probe />
      </QueryClientProvider>,
    ),
  ).toBe('MacBook:true:false;Tower:false:true;');
});
