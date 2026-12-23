/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { useQuery } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { inVm } from '@visor/shared/vms/in-vm';
import type { Split, SplitLine } from '@visor/shared/workflow/orchestration';
import { testQueryClient } from '@visor/testing/render.fixture';
import type { FC } from 'react';

import { snapshotKey } from '~/web/data/query-keys';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { REPOSITORY_INSTANCES_KEY } from './instances';
import { answeredBy, linkedView } from './instances-data.fixture';
import { SplitCard } from './SplitCard';

const orchestrator: Ticket = { ...generalTicket, kind: 'chat', key: 'chat-loader', lane: 'split' };
const KEY = snapshotKey(orchestrator.key);

const line = (id: string, title: string): SplitLine => ({
  id,
  title,
  brief: `${title}, and only that.`,
});

const split = (...lines: SplitLine[]): Split => ({
  mode: 'orchestrator',
  proposal: { lines },
  runs: [],
});

const proposal = split(
  line('modules', 'Split the loader into modules'),
  line('tests', 'Update the loader tests'),
);

const reproposed = split(line('cache', 'Remove the old cache'), line('notes', 'Write the notes'));

type Sent = { path: string; lines?: SplitLine[] };

type Options = { refuse?: string; stale?: boolean; initial?: Split };

/**
 * The split routes over a split the backend keeps, as the open conversation's snapshot reads it.
 * `refuse` refuses each edit; `stale` has the agent propose again just before Start arrives.
 */
const backend = ({ refuse, stale, initial = proposal }: Options = {}) => {
  const sent: Sent[] = [];
  const store = { split: initial };

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (!path.startsWith('/api/tickets/chat-loader/split')) return undefined;

    const { lines } = (await request.json()) as { lines: SplitLine[] };

    sent.push({ path, lines });

    if (refuse) return Response.json({ error: refuse }, { status: 400 });

    if (path.endsWith('/start') && stale) {
      store.split = reproposed;

      const error = 'The parts changed meanwhile. Look at them again, then press Start.';

      return Response.json({ error, code: 'stale' }, { status: 409 });
    }

    store.split = path.endsWith('/start')
      ? { mode: 'orchestrator', runs: [] }
      : { ...store.split, proposal: { lines } };

    return Response.json({ split: store.split });
  };

  return { sent, store, handleRequest };
};

type Fake = ReturnType<typeof backend>;

type CardProps = { fake: Fake; ticket?: Ticket };

const Card: FC<CardProps> = ({ fake, ticket = orchestrator }) => {
  const shown = useQuery({
    queryKey: KEY,
    queryFn: () => ({ split: fake.store.split }),
    staleTime: Infinity,
  }).data;

  return shown?.split ? <SplitCard orchestrator={ticket} split={shown.split} /> : null;
};

type Handler = (request: Request) => Response | Promise<Response> | undefined;

const render = async (
  fake: Fake,
  instances?: Handler,
  ticket?: Ticket,
  queryClient = testQueryClient(),
) => {
  queryClient.setQueryData(KEY, { split: fake.store.split });

  const view = await renderWebComponent(<Card fake={fake} ticket={ticket} />, {
    queryClient,
    handleRequest: (request) => instances?.(request) ?? fake.handleRequest(request),
  });

  return { ...view, queryClient };
};

const titles = (lines?: SplitLine[]) => lines?.map((item) => item.title);

const firstTitle = () => screen.getByRole('textbox', { name: 'Part 1 title' });

it('saves an edit, then Start sends the lines the owner sees', async () => {
  const fake = backend();
  const { user } = await render(fake);

  expect(screen.getByText('Or reply to change the split')).toBeTruthy();

  const title = screen.getByRole('textbox', { name: 'Part 2 title' });

  await user.clear(title);
  await user.type(title, 'Rewrite the loader tests');
  await user.click(screen.getByRole('button', { name: 'Start 2 conversations' }));

  await waitFor(() =>
    expect(fake.sent.map(({ path }) => path)).toEqual([
      '/api/tickets/chat-loader/split',
      '/api/tickets/chat-loader/split/start',
    ]),
  );

  for (const { lines } of fake.sent) {
    expect(titles(lines)).toEqual(['Split the loader into modules', 'Rewrite the loader tests']);
  }
});

it('starts without saving again once the edit has saved on its own', async () => {
  const fake = backend();
  const { user, queryClient } = await render(fake);

  await user.type(firstTitle(), ' now');
  await waitFor(() => {
    expect(fake.sent).toHaveLength(1);
    expect(queryClient.isMutating()).toBe(0);
  });
  await user.click(screen.getByRole('button', { name: 'Start 2 conversations' }));

  await waitFor(() =>
    expect(fake.sent.map(({ path }) => path)).toEqual([
      '/api/tickets/chat-loader/split',
      '/api/tickets/chat-loader/split/start',
    ]),
  );
  expect(titles(fake.sent[1]?.lines)).toEqual([
    'Split the loader into modules now',
    'Update the loader tests',
  ]);
});

it('adds a part with a title and a brief, and never removes the last one', async () => {
  const fake = backend({ initial: split(line('modules', 'Split the loader')) });
  const { user } = await render(fake);

  expect(
    screen.getByRole('button', { name: 'Remove Split the loader' }).hasAttribute('disabled'),
  ).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Add a part' }));
  await user.type(
    screen.getByRole('textbox', { name: 'Title of the new part' }),
    'Port the fixtures',
  );
  await user.type(
    screen.getByRole('textbox', { name: 'Brief for the new part' }),
    'Move them over.',
  );
  await user.click(screen.getByRole('button', { name: 'Add' }));

  expect(screen.getByRole('button', { name: 'Start 2 conversations' })).toBeTruthy();
  await waitFor(() =>
    expect(fake.sent.map(({ lines }) => titles(lines))).toEqual([
      ['Split the loader', 'Port the fixtures'],
    ]),
  );
});

it('keeps the refusal in place and starts nothing when the edit is refused', async () => {
  const fake = backend({ refuse: "/fixture/elsewhere is not one of the owner's projects." });
  const { user } = await render(fake);

  await user.type(firstTitle(), ' now');
  await user.click(screen.getByRole('button', { name: 'Start 2 conversations' }));

  const alert = await screen.findByRole('alert');

  expect(alert.textContent).toContain("is not one of the owner's projects.");
  expect(fake.sent.map(({ path }) => path)).toEqual(['/api/tickets/chat-loader/split']);
});

it('drops a draft the owner left unsaved once the agent proposes again', async () => {
  const fake = backend();
  const { user, queryClient } = await render(fake);

  await user.clear(firstTitle());
  expect(screen.getByRole('alert').textContent).toContain('Name this part.');

  fake.store.split = reproposed;
  act(() => {
    queryClient.setQueryData(KEY, { split: reproposed });
  });

  await waitFor(() => expect(firstTitle()).toHaveProperty('value', 'Remove the old cache'));
  expect(screen.queryByRole('alert')).toBeNull();

  await user.type(screen.getByRole('textbox', { name: 'Part 2 title' }), ' too');
  await waitFor(() =>
    expect(fake.sent.map(({ lines }) => titles(lines))).toEqual([
      ['Remove the old cache', 'Write the notes too'],
    ]),
  );
});

it('says the split changed and shows the new one when Start finds it changed', async () => {
  const fake = backend({ stale: true });
  const { user } = await render(fake);

  await user.click(screen.getByRole('button', { name: 'Start 2 conversations' }));

  const alert = await screen.findByRole('alert');

  expect(alert.textContent).toContain('The parts changed meanwhile.');
  expect(titles(fake.sent[0]?.lines)).toEqual([
    'Split the loader into modules',
    'Update the loader tests',
  ]);
  await waitFor(() => expect(firstTitle()).toHaveProperty('value', 'Remove the old cache'));
});

it('offers the new runs of a split under way as more', async () => {
  await render(
    backend({
      initial: {
        ...proposal,
        runs: [
          { key: 'chat-cache', line: 'cache', title: 'Remove the old cache', state: 'working' },
        ],
      },
    }),
  );

  expect(screen.getByRole('button', { name: 'Start 2 more' })).toBeTruthy();
});

it('in a chat, starts runs that each stop where their line says', async () => {
  const lines = [
    { ...line('modules', 'Split the loader into modules'), project: '/fixture/chambers' },
    { ...line('notes', 'Write the notes'), chat: true as const },
  ];

  const fake = backend({ initial: { ...split(...lines), mode: 'chat' } });
  const queryClient = testQueryClient();

  queryClient.setQueryData(KEY, { split: fake.store.split });
  queryClient.setQueryData(SETTINGS_KEY, settingsFixture);

  const { user } = await renderWebComponent(<Card fake={fake} />, {
    queryClient,
    handleRequest: fake.handleRequest,
  });

  expect(screen.getByRole('heading', { name: 'Start runs from this chat' })).toBeTruthy();
  expect(
    screen.getByText(
      'This chat stays a chat. Each run stops where its line says and reports back here.',
    ),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Start 2 runs' })).toBeTruthy();

  const stops = screen.getByRole('button', { name: /Stops after, for Split the loader/ });

  expect(stops.textContent).toContain('Stops after Validate');
  expect(screen.queryByRole('button', { name: /Stops after, for Write the notes/ })).toBeNull();
  expect(screen.queryByText('Opens a pull request')).toBeNull();

  await user.click(stops);
  await user.click(await screen.findByRole('option', { name: 'Stops after Publish' }));

  expect(screen.getByText('Opens a pull request')).toBeTruthy();
  await waitFor(() => expect(fake.sent[0]?.lines?.[0]?.stopsAfter).toBe('publish'));
});

const TOWER = 'https://tower.example.test';
const REPOSITORY = 'github.com/acme/chambers';

type TowerAnswer = {
  online: boolean;
  repository: 'has' | 'missing' | 'unknown';
  canClone: boolean;
};

const tower = (answer: TowerAnswer, answered: Promise<void> = Promise.resolve()) => {
  const state = { answer, asked: 0 };

  const handle: Handler = (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/link') return Response.json(linkedView);

    if (path !== '/api/link/repository') return undefined;

    state.asked += 1;

    return answered.then(() => Response.json(answeredBy(TOWER, state.answer)));
  };

  return { state, handle };
};

const onTower = split(line('modules', 'Split the loader into modules'), {
  ...line('tests', 'Update the loader tests'),
  project: '/projects/chambers',
  instance: TOWER,
});

const start = () => screen.getByRole('button', { name: 'Start 2 conversations' });

it('offers a linked instance to a part, but not in a VM', async () => {
  const instances = tower({ online: true, repository: 'has', canClone: false }).handle;
  const here = await render(backend(), instances);

  expect(await screen.findAllByRole('button', { name: /Instance$/u })).toHaveLength(2);
  here.unmount();

  const workspace = inVm('/projects/chambers');
  const linked = testQueryClient();

  linked.setQueryData(['link'], linkedView);
  await render(backend(), instances, { ...orchestrator, workspace }, linked);
  expect(firstTitle()).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Instance$/u })).toBeNull();
});

it('holds Start while Tower has no checkout and no clone directory, and frees it once Tower has one', async () => {
  const fake = backend({ initial: onTower });
  const instances = tower({ online: true, repository: 'missing', canClone: false });
  const { queryClient, user } = await render(fake, instances.handle);

  const refusal = `Tower hasn't got ${REPOSITORY} and can't clone it. Add it as a project on Tower, or set a Clone directory in Tower's Settings, Projects. Or pick another instance.`;

  await waitFor(() => expect(screen.getAllByText(refusal, { exact: false })).toHaveLength(2));
  expect(screen.getByRole('status').textContent).toBe(
    `"Update the loader tests" can't start yet. ${refusal}`,
  );
  expect(start().hasAttribute('disabled')).toBe(true);
  await user.click(start());
  expect(fake.sent).toEqual([]);

  // The card asks again on its own; here the test asks for it.
  instances.state.answer = { online: true, repository: 'has', canClone: false };
  await act(() => queryClient.invalidateQueries({ queryKey: REPOSITORY_INSTANCES_KEY }));

  await waitFor(() => expect(start().hasAttribute('disabled')).toBe(false));
  expect(screen.queryByText(refusal, { exact: false })).toBeNull();
});

it("holds Start while Tower doesn't answer, saying so", async () => {
  await render(
    backend({ initial: onTower }),
    tower({ online: false, repository: 'unknown', canClone: false }).handle,
  );

  await waitFor(() =>
    expect(
      screen.getAllByText("Tower didn't answer. Wait until it does, or pick another instance.", {
        exact: false,
      }),
    ).toHaveLength(2),
  );
  expect(start().hasAttribute('disabled')).toBe(true);
});

it('lets Start go to an instance that clones first, and says it will', async () => {
  await render(
    backend({ initial: onTower }),
    tower({ online: true, repository: 'missing', canClone: true }).handle,
  );

  expect(
    await screen.findByText(`Tower clones ${REPOSITORY} first, then starts the run.`),
  ).toBeTruthy();
  await waitFor(() => expect(start().hasAttribute('disabled')).toBe(false));
  expect(screen.queryByRole('status')).toBeNull();
});

it("keeps Start as it was when Tower can't tell", async () => {
  await render(
    backend({ initial: onTower }),
    tower({ online: true, repository: 'unknown', canClone: false }).handle,
  );

  await waitFor(() => expect(start().hasAttribute('disabled')).toBe(false));
  expect(screen.queryByRole('status')).toBeNull();
});

it('holds Start while Tower is still being asked', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();

  await render(
    backend({ initial: onTower }),
    tower({ online: true, repository: 'has', canClone: false }, promise).handle,
  );

  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Checking Tower'));
  expect(start().hasAttribute('disabled')).toBe(true);

  resolve();
  await waitFor(() => expect(start().hasAttribute('disabled')).toBe(false));
});

it('reads the instances again at once when Start is refused', async () => {
  const instances = tower({ online: true, repository: 'has', canClone: false });
  const away = "Tower didn't answer. Wait until it does, or pick another instance.";

  const { user } = await render(backend({ initial: onTower, refuse: away }), instances.handle);

  await waitFor(() => expect(start().hasAttribute('disabled')).toBe(false));

  const asked = instances.state.asked;

  instances.state.answer = { online: false, repository: 'unknown', canClone: false };
  await user.click(start());

  await waitFor(() => expect(instances.state.asked).toBeGreaterThan(asked));
  await waitFor(() => expect(start().hasAttribute('disabled')).toBe(true));
});
