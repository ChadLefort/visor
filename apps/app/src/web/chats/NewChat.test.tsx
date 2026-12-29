/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { Project } from '@visor/shared/projects/projects';
import { todo } from '@visor/shared/todos/todo.fixture';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import { toastViews } from '@visor/ui/toasts/toast';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import type { DesktopBrowserBridge } from '~/desktop/interactions';
import { useSignOut } from '~/web/auth/useSignOut';
import { fixtureEvent } from '~/web/calendar/event.fixture';
import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { DashboardSearchSchema } from '~/web/router/search';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { recentDirectories } from './links/directories';
import { NewChat } from './NewChat';

const working = () => document.querySelector('.message-partial[role=status]');

const luna = {
  provider: 'openai-codex',
  id: 'gpt-6-luna',
  name: 'GPT-6 Luna',
  contextWindow: 272_000,
  thinkingLevels: ['off', 'high'],
};

const unavailableModel = (path: string) => {
  if (path === '/api/models/available') {
    return Response.json({
      models: [luna, { ...luna, provider: 'anthropic', id: 'claude-opus-5-5', name: 'Opus' }],
      runnable: ['anthropic/claude-opus-5-5'],
      availability: 'available',
      workspace: { path: null, branch: null },
    });
  }

  if (path === '/api/chat-agent') {
    return Response.json({
      settings: { provider: luna.provider, modelId: luna.id, thinkingLevel: 'high' },
      usage: { state: 'unavailable', account: null },
    });
  }

  return undefined;
};

type Options = {
  desktop?: DesktopBrowserBridge;
  answerModels?: (path: string) => Response | Promise<Response> | undefined;
  answerApi?: (
    path: string,
    url: URL,
    request: Request,
  ) => Response | Promise<Response | undefined> | undefined;
  link?: string;
  project?: Project;
  dashboard?: Dashboard;
};

const open = async ({
  answerModels,
  answerApi,
  link,
  project,
  dashboard,
  desktop,
}: Options = {}) => {
  const created: string[] = [];
  const bodies: unknown[] = [];
  const answers: ((response: Response) => void)[] = [];
  const search = new URLSearchParams({ prompt: 'Force push now', ...(link ? { link } : {}) });

  const view = await renderWebComponent(
    <NewChat project={project} onCreated={(key) => created.push(key)} />,
    {
      route: `/?${search}`,
      validateSearch: DashboardSearchSchema,
      ...(dashboard ? { dashboard } : {}),
      ...(desktop ? { desktop } : {}),
      handleRequest: async (request) => {
        const path = new URL(request.url).pathname;

        if (path === '/api/session') {
          return Response.json({
            authenticated: true,
            requiresAuth: true,
            owner: { id: 'owner', username: 'owner', name: 'Owner' },
          });
        }

        if (path === '/api/chats' && request.method === 'POST') {
          bodies.push(await request.json());

          return new Promise<Response>((resolve) => {
            answers.push(resolve);
          });
        }

        const models =
          answerModels?.(path) ?? (await answerApi?.(path, new URL(request.url), request));

        if (models) return models;

        return Response.json({ error: 'Not in this test.' }, { status: 404 });
      },
    },
  );

  const text = () => document.querySelector('.composer .cm-content')?.textContent;

  await waitFor(() => expect(text()).toBe('Force push now'));

  const send = async () => {
    await view.user.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(answers).toHaveLength(1));
  };

  return {
    ...view,
    created,
    bodies,
    text,
    send,
    answer: (response: Response) => answers.shift()?.(response),
  };
};

it('shows the first message and the turn starting as soon as it is sent, until the chat opens', async () => {
  const page = await open();

  await page.send();

  expect(screen.getByText('Force push now')).toBeTruthy();
  expect(working()?.textContent).toContain('thinking');
  expect(page.text()).not.toContain('Force push now');

  page.answer(Response.json({ key: 'chat-new', summary: 'Force push now' }));

  await waitFor(() => expect(page.created).toEqual(['chat-new']));
  expect(screen.getByText('Force push now')).toBeTruthy();
});

it('puts the message back in the box when the chat cannot start', async () => {
  const page = await open();

  await page.send();
  page.answer(Response.json({ error: 'Visor is restarting.' }, { status: 503 }));

  expect(await screen.findByText(/Visor is restarting/)).toBeTruthy();
  expect(page.text()).toBe('Force push now');
  expect(working()).toBeNull();
  expect(page.created).toEqual([]);
});

it("opens the model picker rather than start on a model that can't run, without a banner", async () => {
  const page = await open({ answerModels: unavailableModel });
  const send = await screen.findByRole('button', { name: 'Pick another model to send' });

  expect(screen.getByRole('button', { name: /GPT-6 Luna, unavailable/ })).toBeTruthy();
  expect(document.querySelector('.model-unavailable')).toBeNull();

  await page.user.click(send);

  const dialog = await screen.findByRole('dialog');

  expect(dialog.querySelector('.model-picker-alert strong')?.textContent).toBe(
    'GPT-6 Luna is unavailable',
  );
  expect(
    (dialog.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent),
  ).toEqual(['GPT-6 Luna is unavailable', "Codex isn't signed in here, or no longer offers it."]);
  expect(page.text()).toBe('Force push now');
  expect(working()).toBeNull();
  expect(page.created).toEqual([]);
});

it('says where to sign in when no model account is', async () => {
  await open({
    answerModels: (path) =>
      path === '/api/models/available'
        ? Response.json({
            models: [],
            runnable: [],
            availability: 'available',
            workspace: { path: null, branch: null },
          })
        : unavailableModel(path),
  });

  expect(await screen.findByText(/No model account is signed in/)).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Sign in under Providers' }).getAttribute('href'),
  ).toContain('/settings/providers');
});

it('starts a chat from a pull request linked to it, in a project or not', async () => {
  const pull = 'https://github.com/acme/bookshop/pull/1329';

  for (const project of [undefined, { name: 'bookshop', path: '/repos/bookshop' }]) {
    const page = await open({ link: pull, project });

    expect(screen.getByRole('link', { name: 'Pull request bookshop#1329' })).toBeTruthy();
    await page.send();
    expect(page.bodies).toEqual([
      expect.objectContaining({
        links: { pullRequest: pull },
        ...(project ? { folder: project.path } : {}),
      }),
    ]);
    page.unmount();
  }
});

it("starts the chat as usual when the picker can't open yet, for the server to say why", async () => {
  const refused = {
    provider: luna.provider,
    modelId: luna.id,
    kind: 'refused' as const,
    reason: 'OpenAI refused it (subscription)',
    since: '2026-11-09T08:00:00.000Z',
  };

  const page = await open({
    answerModels: (path) =>
      path === '/api/models/available' ? new Promise<Response>(() => {}) : unavailableModel(path),
    dashboard: { ...dashboard, modelAvailability: { marks: [refused], fallbacks: [] } },
  });

  await screen.findByRole('button', { name: 'Pick another model to send' });
  await page.user.click(screen.getByRole('button', { name: 'Pick another model to send' }));
  await waitFor(() => expect(page.bodies).toHaveLength(1));
  expect(screen.queryByRole('dialog')).toBeNull();
});

const bookshop = { name: 'bookshop', path: '/repos/bookshop' };

const HERE = { vm: null, label: 'This computer' };
const vmAt = (vm: string) => ({ vm, label: `${vm.split('/').at(-1)} VM`, description: vm });
const freshVm = { vm: NEW_VM, label: 'New VM' };

const runsIn = (answer: (query: URLSearchParams) => RunsIn) => (path: string, url: URL) =>
  path === '/api/chats/runs-in' ? Response.json(answer(url.searchParams)) : undefined;

const inRepos = runsIn(() => ({ vm: '/repos', choices: [HERE, vmAt('/repos')] }));

it('a chat runs where the server says unless another place is picked for it', async () => {
  const page = await open({ project: bookshop, answerApi: inRepos });

  await page.user.click(await screen.findByRole('button', { name: 'Runs in: repos VM' }));
  expect(await screen.findAllByRole('menuitemradio')).toHaveLength(2);
  await page.user.click(screen.getByRole('menuitemradio', { name: /This computer/ }));
  await screen.findByRole('button', { name: 'Runs in: This computer' });
  await page.send();
  expect(page.bodies).toEqual([expect.objectContaining({ folder: bookshop.path, vm: null })]);
  page.unmount();

  const untouched = await open({ project: bookshop, answerApi: inRepos });

  await untouched.send();
  expect(untouched.bodies[0]).not.toHaveProperty('vm');
});

it.each([
  ['Antigravity', { provider: 'antigravity' }, 'Antigravity isn’t available in VMs yet.'],
  [
    'a Pi package',
    { provider: 'packaged', notInVm: true },
    'VMs don’t get models from a Pi package.',
  ],
])(
  "won't send a chat in a VM on a default model from %s, and doesn't offer it",
  async (_, from, reason) => {
    const gemini = { ...luna, ...from, id: 'gemini-4', name: 'Gemini 4' };

    const models = (path: string) => {
      if (path === '/api/models/available') {
        return Response.json({
          models: [gemini, luna],
          runnable: [`${gemini.provider}/gemini-4`, 'openai-codex/gpt-6-luna'],
          availability: 'available',
          workspace: { path: null, branch: null },
        });
      }

      return path === '/api/chat-agent'
        ? Response.json({
            settings: { provider: gemini.provider, modelId: gemini.id, thinkingLevel: 'high' },
            usage: { state: 'unavailable', account: null },
          })
        : undefined;
    };

    const page = await open({ project: bookshop, answerModels: models, answerApi: inRepos });

    await page.user.click(
      await screen.findByRole('button', { name: 'Pick another model to send' }),
    );

    const dialog = await screen.findByRole('dialog');

    expect(dialog.querySelector('.model-picker-alert')?.textContent).toContain(
      `Gemini 4 is unavailable${reason}`,
    );
    expect(within(dialog).queryByRole('row', { name: /Gemini 4/ })).toBeNull();
    await page.user.click(within(dialog).getByRole('row', { name: /GPT-6 Luna/ }));
    await page.send();
    expect(page.bodies).toEqual([
      expect.objectContaining({
        agent: expect.objectContaining({ provider: 'openai-codex', modelId: 'gpt-6-luna' }),
      }),
    ]);
  },
);

it('offers no place to run while there is only this computer', async () => {
  await open({ project: bookshop, answerApi: runsIn(() => ({ vm: null, choices: [] })) });
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Runs in/ })).toBeNull());
});

const askingBackend = (files: string[]) => {
  const setups: unknown[] = [];

  const answerApi = async (path: string, _url: URL, request: Request) => {
    if (path === '/api/chats/runs-in') {
      return Response.json({
        asks: { project: bookshop.path, where: true, files: true },
        vm: null,
        choices: [HERE, { ...vmAt(bookshop.path), copies: true }],
      });
    }

    if (path === '/api/projects/files') {
      return Response.json({ files: files.map((path) => ({ path, picked: true })) });
    }

    if (path !== '/api/projects/setup') return undefined;

    setups.push(await request.json());

    return Response.json({ ok: true });
  };

  return { setups, answerApi };
};

it('asks once where a project runs and for its files, keeps the message, then starts it', async () => {
  const { setups, answerApi } = askingBackend(['.env', '.env.test']);
  const page = await open({ project: bookshop, answerApi });

  await screen.findByRole('button', { name: 'Runs in: This computer' });
  await page.user.click(screen.getByRole('button', { name: 'Send message' }));

  const dialog = await screen.findByRole('alertdialog');

  expect(page.bodies).toEqual([]);
  await page.user.click(within(dialog).getByRole('radio', { name: /This computer/ }));
  expect(within(dialog).queryByRole('checkbox')).toBeNull();
  await page.user.click(within(dialog).getByRole('radio', { name: /bookshop VM/ }));
  await page.user.click(await within(dialog).findByRole('checkbox', { name: '.env.test' }));
  await page.user.click(within(dialog).getByRole('button', { name: 'Start' }));

  await waitFor(() => expect(page.bodies).toHaveLength(1));
  expect(setups).toEqual([{ path: bookshop.path, vm: bookshop.path, files: ['.env'] }]);
  expect(page.bodies[0]).toMatchObject({ folder: bookshop.path, vm: bookshop.path });
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('starts one chat when Send is pressed again while the project’s files are checked', async () => {
  const files = Promise.withResolvers<Response>();
  let checks = 0;

  const page = await open({
    project: bookshop,
    answerApi: (path) => {
      if (path === '/api/chats/runs-in') {
        return Response.json({
          asks: { project: bookshop.path, where: false, files: true },
          vm: bookshop.path,
          choices: [HERE, { ...vmAt(bookshop.path), copies: true }],
        });
      }

      if (path === '/api/projects/setup') return Response.json({ ok: true });

      if (path !== '/api/projects/files') return undefined;

      checks++;

      return files.promise;
    },
  });

  await screen.findByRole('button', { name: 'Runs in: bookshop VM' });

  const send = screen.getByRole('button', { name: 'Send message' });

  await page.user.dblClick(send);
  await waitFor(() => expect(checks).toBe(1));
  await page.user.click(send);
  files.resolve(Response.json({ files: [] }));
  await waitFor(() => expect(page.bodies).toHaveLength(1));
  page.answer(Response.json({ key: 'chat-new', summary: 'Force push now' }));
  await waitFor(() => expect(page.created).toEqual(['chat-new']));
  expect(page.bodies).toHaveLength(1);
});

const slowly = (answerApi: NonNullable<Options['answerApi']>) => {
  const held = Promise.withResolvers<void>();

  return {
    release: held.resolve,
    answerApi: async (...asked: Parameters<typeof answerApi>) => {
      if (asked[0] === '/api/chats/runs-in') await held.promise;

      return answerApi(...asked);
    },
  };
};

it('still asks when Send is pressed before the project says where it runs', async () => {
  const { release, answerApi } = slowly(askingBackend([]).answerApi);
  const page = await open({ project: bookshop, answerApi });
  const send = screen.getByRole('button', { name: 'Send message' });

  await page.user.click(send);
  await waitFor(() => expect(send.hasAttribute('disabled')).toBe(true));
  release();

  const dialog = await screen.findByRole('alertdialog');

  expect(page.bodies).toEqual([]);
  expect(page.text()).toBe('Force push now');
  await page.user.click(within(dialog).getByRole('radio', { name: /This computer/ }));
  await page.user.click(within(dialog).getByRole('button', { name: 'Start' }));
  await waitFor(() => expect(page.bodies).toEqual([expect.objectContaining({ vm: null })]));
});

it('starts nothing when its page is left before the project says where it runs', async () => {
  const { release, answerApi } = slowly(inRepos);
  const page = await open({ project: bookshop, answerApi });

  await page.user.click(screen.getByRole('button', { name: 'Send message' }));
  page.unmount();
  release();
  await waitFor(() => expect(page.queryClient.isMutating()).toBe(0));
  expect(page.bodies).toEqual([]);
});

it('starts and saves nothing when its page is left while the project files are read', async () => {
  const files = Promise.withResolvers<Response>();
  const asked: string[] = [];

  const page = await open({
    project: bookshop,
    answerApi: (path) => {
      asked.push(path);

      if (path === '/api/chats/runs-in') {
        return Response.json({
          asks: { project: bookshop.path, where: false, files: true },
          vm: bookshop.path,
          choices: [HERE, { ...vmAt(bookshop.path), copies: true }],
        });
      }

      return path === '/api/projects/files' ? files.promise : undefined;
    },
  });

  await screen.findByRole('button', { name: 'Runs in: bookshop VM' });
  await page.user.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(asked).toContain('/api/projects/files'));
  page.unmount();
  files.resolve(Response.json({ files: [] }));
  await waitFor(() => expect(page.queryClient.isFetching()).toBe(0));
  expect(asked).not.toContain('/api/projects/setup');
  expect(page.bodies).toEqual([]);
});

it('starts and saves nothing when the question is closed', async () => {
  const { setups, answerApi } = askingBackend([]);
  const page = await open({ project: bookshop, answerApi });

  await screen.findByRole('button', { name: 'Runs in: This computer' });
  await page.user.click(screen.getByRole('button', { name: 'Send message' }));

  const dialog = await screen.findByRole('alertdialog');

  await page.user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect({ setups, bodies: page.bodies }).toEqual({ setups: [], bodies: [] });
});

it('gives back a message that could not start a chat after its page was left', async () => {
  const page = await open({ project: bookshop });

  await page.send();
  page.unmount();
  page.answer(Response.json({ error: 'The VM could not start.' }, { status: 503 }));
  await waitFor(() =>
    expect(Object.values(toastViews.getState()).at(-1)).toMatchObject({
      title: "Couldn't start your chat",
      detail: 'The VM could not start.',
    }),
  );
  expect(page.created).toEqual([]);

  await renderWebComponent(<NewChat project={bookshop} onCreated={() => {}} />);
  await waitFor(() => expect(page.text()).toBe('Force push now'));
});

const SignOut = () => {
  const logout = useSignOut();

  return (
    <button type="button" onClick={() => logout.mutate()}>
      Sign out
    </button>
  );
};

const visit = async (route: string) => {
  const view = await renderWebComponent(
    <>
      <NewChat onCreated={() => {}} />
      <SignOut />
    </>,
    {
      route,
      validateSearch: DashboardSearchSchema,
      handleRequest: (request) =>
        new URL(request.url).pathname === '/api/auth/sign-out'
          ? Response.json({ ok: true })
          : Response.json({ error: 'Not in this test.' }, { status: 404 }),
    },
  );

  const editor = await waitFor(() => {
    const dom = document.querySelector<HTMLElement>('.composer .cm-content');
    const found = dom && EditorView.findFromDOM(dom);

    if (!found) throw new Error('The message box is not up yet');

    return found;
  });

  return {
    text: () => editor.state.doc.toString(),
    write: (text: string) =>
      act(() => {
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text } });
      }),
    signOut: async () => {
      await view.user.click(screen.getByRole('button', { name: 'Sign out' }));
      await waitFor(() =>
        expect(view.queryClient.getQueryData(SESSION_KEY)).toMatchObject({ authenticated: false }),
      );
    },
    leave: view.unmount,
  };
};

it('keeps a half-typed first message for the next new chat, but not a prompt nobody touched', async () => {
  const first = await visit('/?prompt=Plan+the+trip');

  expect(first.text()).toBe('Plan the trip');
  first.leave();

  const second = await visit('/');

  expect(second.text()).toBe('');
  second.write('Half a thought');
  second.leave();

  const third = await visit('/');

  await waitFor(() => expect(third.text()).toBe('Half a thought'));
  third.write('');
  third.leave();

  expect((await visit('/')).text()).toBe('');
});

it('brings an edited prompt back once, and leaves it out of a chat about something else', async () => {
  const first = await visit('/?prompt=Plan+the+trip');

  first.write('Plan the trip to Oslo');
  first.leave();

  const other = await visit('/?prompt=Water+the+plants');

  expect(other.text()).toBe('Water the plants');
  other.leave();

  const again = await visit('/?prompt=Plan+the+trip');

  await waitFor(() => expect(again.text()).toBe('Plan the trip to Oslo'));
  again.write('');
  again.leave();
});

it('keeps nothing of a new chat once its owner signs out', async () => {
  const first = await visit('/');

  first.write('Something private');
  await first.signOut();
  first.leave();

  expect((await visit('/')).text()).toBe('');
});

it('opens no chat that started after its page was left', async () => {
  const page = await open();

  await page.send();
  page.unmount();
  page.queryClient.setQueryData(DASHBOARD_KEY, dashboard);
  page.answer(Response.json({ key: 'chat-new', summary: 'Force push now' }));
  await waitFor(() =>
    expect(page.queryClient.getQueryState(DASHBOARD_KEY)?.isInvalidated).toBe(true),
  );
  expect(page.created).toEqual([]);
});

const worktreePath = '/repos/.worktrees/PROJ-5334';
const prUrl = 'https://github.com/acme/bookshop/pull/1329';

const worktrees = [
  {
    path: worktreePath,
    branch: 'PROJ-5334-settings-update',
    ticket: 'PROJ-5334',
    usedAt: '2026-11-10T10:00:00.000Z',
  },
  { path: '/repos/.worktrees/spike', branch: 'spike' },
];

const openPull = {
  repository: 'acme/bookshop',
  number: 1329,
  title: 'Resources update',
  url: prUrl,
  author: 'owner',
  draft: false,
  state: 'open',
  branch: 'PROJ-5334-settings-update',
  base: 'main',
  additions: 1,
  deletions: 1,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-11-10T10:00:00.000Z',
};

const openProject = async (
  extra?: (path: string, url: URL) => Response | undefined,
  project: Project = bookshop,
) => {
  const pulls: ((response: Response) => void)[] = [];

  const page = await open({
    project,
    answerApi: (path, url) => {
      if (path === '/api/repositories/worktrees') return Response.json(worktrees);

      if (path === '/api/github/pulls') {
        return new Promise<Response>((resolve) => {
          pulls.push(resolve);
        });
      }

      return extra?.(path, url);
    },
  });

  const answerPulls = (authored: unknown[]) =>
    pulls
      .splice(0)
      .forEach((resolve) => resolve(Response.json({ login: 'owner', authored, reviewing: [] })));

  const where = (label: string) =>
    screen.getByRole('button', { name: `Where Visor edits: ${label}` });

  const pick = async (from: string, option: string) => {
    await waitFor(() => expect(where(from).hasAttribute('disabled')).toBe(false));

    const menu = page.aria.createTester('Menu', { root: where(from), interactionType: 'mouse' });

    await menu.open();

    const item = await waitFor(() => {
      const found = menu.getOptions().find((row) => row.textContent?.includes(option));

      if (!found) throw new Error(`${option} isn't in the menu.`);

      return found;
    });

    await page.user.click(item);
  };

  return { ...page, answerPulls, where, pick };
};

it('starts a project chat in a new worktree or back in its directory from the Where chip', async () => {
  const page = await openProject();

  await page.pick('In the directory', 'New worktree');
  expect(page.where('New worktree')).toBeTruthy();
  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({ folder: bookshop.path, mode: 'worktree' }),
  ]);
  expect(page.bodies[0]).not.toHaveProperty('links');
});

const withOwnVm = runsIn((query) => {
  if (query.get('mode') !== 'worktree') return { vm: null, choices: [HERE, vmAt(bookshop.path)] };

  return query.has('worktree')
    ? { vm: null, choices: [HERE, freshVm] }
    : { vm: null, choices: [HERE, vmAt(bookshop.path), freshVm] };
});

it('asks again where a chat can run when it moves to another directory', async () => {
  const page = await openProject(withOwnVm);

  await page.user.click(await screen.findByRole('button', { name: 'Runs in: This computer' }));
  expect(screen.queryByRole('menuitemradio', { name: /^New VM/ })).toBeNull();
  await page.user.click(await screen.findByRole('menuitemradio', { name: /^bookshop VM/ }));
  await page.pick('In the directory', 'New worktree');
  await page.user.click(await screen.findByRole('button', { name: 'Runs in: bookshop VM' }));
  await page.user.click(await screen.findByRole('menuitemradio', { name: /^New VM/ }));
  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({ folder: bookshop.path, mode: 'worktree', vm: NEW_VM }),
  ]);
});

it("links a picked worktree's ticket at once, and sends without waiting for its pull request", async () => {
  const page = await openProject();

  await page.pick('In the directory', 'PROJ-5334-settings-update');

  expect(page.where('PROJ-5334-settings-update')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' })).toBeTruthy();
  expect(screen.getByRole('status').textContent).toContain('finding PR…');

  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({
      folder: bookshop.path,
      mode: 'worktree',
      worktree: worktreePath,
      links: { linkedTicket: { key: 'PROJ-5334' } },
    }),
  ]);
});

it("adds a worktree's open pull request once GitHub answers, and Backspace drops a chip", async () => {
  const page = await openProject();

  await page.pick('In the directory', 'PROJ-5334-settings-update');
  page.answerPulls([openPull]);

  const pull = await screen.findByRole('link', { name: /^Pull request bookshop#1329/ });

  expect(screen.queryByText('finding PR…')).toBeNull();

  const ticket = screen.getByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' });

  act(() => ticket.focus());
  await page.user.keyboard('{Backspace}');
  expect(screen.queryByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' })).toBeNull();
  expect(document.activeElement?.closest('.link-chips')).toBeTruthy();
  expect(pull.isConnected).toBe(true);

  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({
      folder: bookshop.path,
      worktree: worktreePath,
      links: { pullRequest: prUrl },
    }),
  ]);
});

it('drops a pull request with its ×, and leaving the worktree takes its ticket too', async () => {
  const page = await openProject();

  await page.pick('In the directory', 'PROJ-5334-settings-update');
  page.answerPulls([openPull]);
  await page.user.click(
    await screen.findByRole('button', { name: /^Remove link to Pull request bookshop#1329/ }),
  );
  expect(screen.queryByRole('link', { name: /^Pull request/ })).toBeNull();
  expect(screen.queryByText('finding PR…')).toBeNull();

  await page.pick('PROJ-5334-settings-update', 'In the directory');
  expect(screen.queryByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' })).toBeNull();

  await page.send();
  expect(page.bodies).toEqual([expect.objectContaining({ folder: bookshop.path, mode: 'folder' })]);
  expect(page.bodies[0]).not.toHaveProperty('links');
});

it("starts linked to several tickets and pull requests, the worktree's own first", async () => {
  const other = {
    ...openPull,
    number: 1335,
    title: 'Filter settings',
    url: prUrl.replace('1329', '1335'),
  };

  const page = await openProject((path) =>
    path === '/api/jira/issues/suggestions'
      ? Response.json([
          {
            key: 'PROJ-5340',
            summary: 'Filter settings by section',
            status: 'To Do',
            statusCategory: 'new',
            type: 'Story',
            priority: 'Medium',
            updated: '2026-11-10T10:00:00.000Z',
          },
        ])
      : undefined,
  );

  await page.pick('In the directory', 'PROJ-5334-settings-update');
  page.answerPulls([openPull, other]);
  await screen.findByRole('link', { name: /^Pull request bookshop#1329/ });
  await page.user.click(
    screen.getByRole('button', { name: 'Link a todo, event, ticket or pull request' }),
  );
  await page.user.click(await screen.findByRole('menuitemcheckbox', { name: /PROJ-5340/ }));
  await page.user.click(await screen.findByRole('menuitemcheckbox', { name: /bookshop#1335/ }));
  await page.user.keyboard('{Escape}');

  expect(
    within(screen.getByRole('group', { name: 'Where and links' }))
      .getAllByRole('button', { name: /^Remove link to / })
      .map((button) => button.getAttribute('aria-label')),
  ).toEqual([
    'Remove link to Jira ticket PROJ-5334',
    'Remove link to Jira ticket PROJ-5340',
    expect.stringMatching(/^Remove link to Pull request bookshop#1329/),
    expect.stringMatching(/^Remove link to Pull request bookshop#1335/),
  ]);

  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({
      worktree: worktreePath,
      links: {
        linkedTicket: { key: 'PROJ-5334' },
        linkedTickets: [{ key: 'PROJ-5340', summary: 'Filter settings by section' }],
        pullRequest: prUrl,
        pullRequests: [other.url],
      },
    }),
  ]);
});

it('links a ticket picked from + Link, from the suggestions before any search', async () => {
  const page = await openProject((path) =>
    path === '/api/jira/issues/suggestions'
      ? Response.json([
          {
            key: 'PROJ-5340',
            summary: 'Filter settings by section',
            status: 'To Do',
            statusCategory: 'new',
            type: 'Story',
            priority: 'Medium',
            updated: '2026-11-10T10:00:00.000Z',
          },
        ])
      : undefined,
  );

  const add = screen.getByRole('button', { name: 'Link a todo, event, ticket or pull request' });

  await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
  await page.user.click(add);
  await page.user.click(await screen.findByRole('menuitemcheckbox', { name: /PROJ-5340/ }));

  expect(screen.getByRole('button', { name: 'Remove link to Jira ticket PROJ-5340' })).toBeTruthy();
  await page.user.keyboard('{Escape}');

  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({
      links: { linkedTicket: { key: 'PROJ-5340', summary: 'Filter settings by section' } },
    }),
  ]);
});

const plan = {
  ...todo,
  id: 'todo-11111111-1234-4234-8234-123456789abc',
  title: 'Plan the release',
};

const notes = {
  ...todo,
  id: 'todo-22222222-1234-4234-8234-123456789abc',
  title: 'Write the notes',
};

const openWithTodos = (link?: string) =>
  open({ link, dashboard: { ...dashboard, todos: [plan, notes] } });

const linkRow = () => screen.getByRole('group', { name: 'Where and links' });

const openPicker = async (page: Awaited<ReturnType<typeof open>>) => {
  const add = screen.getByRole('button', { name: 'Link a todo, event, ticket or pull request' });

  await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
  await page.user.click(add);
};

const todoItem = (title: string) => screen.findByRole('menuitemradio', { name: new RegExp(title) });

it('shows a todo the chat was started from as a chip in the Link row, marked in + Link', async () => {
  const page = await openWithTodos(plan.id);
  const removes = screen.getAllByRole('button', { name: 'Remove link to Plan the release' });

  expect(removes).toHaveLength(1);
  expect(linkRow().contains(removes[0] ?? null)).toBe(true);

  await openPicker(page);

  const linked = await todoItem('Plan the release');

  expect(linked.textContent).toContain('Linked');
  expect(linked.getAttribute('aria-checked')).toBe('true');
  expect((await todoItem('Write the notes')).getAttribute('aria-checked')).toBe('false');
  await page.user.keyboard('{Escape}');

  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({ planningSource: { kind: 'todo', id: plan.id } }),
  ]);
  expect(page.bodies[0]).not.toHaveProperty('links');
});

it('removing a linked todo takes it out of the row, + Link and the chat it starts', async () => {
  const page = await openWithTodos(plan.id);

  await page.user.click(screen.getByRole('button', { name: 'Remove link to Plan the release' }));
  expect(within(linkRow()).queryByText('Plan the release')).toBeNull();

  await openPicker(page);

  const item = await todoItem('Plan the release');

  expect(item.textContent).not.toContain('Linked');
  expect(item.getAttribute('aria-checked')).toBe('false');
  await page.user.keyboard('{Escape}');

  await page.send();
  expect(page.bodies[0]).not.toHaveProperty('planningSource');
});

it('links a todo picked from + Link as the same chip, beside a ticket, and a second replaces it', async () => {
  const page = await openWithTodos('PROJ-42');

  await openPicker(page);
  await page.user.click(await todoItem('Plan the release'));
  expect(screen.getByRole('button', { name: 'Remove link to Plan the release' })).toBeTruthy();

  await page.user.click(await todoItem('Write the notes'));
  expect(screen.queryByRole('button', { name: 'Remove link to Plan the release' })).toBeNull();
  await page.user.keyboard('{Escape}');
  expect(
    within(linkRow())
      .getAllByRole('button', { name: /^Remove link to / })
      .map((button) => button.getAttribute('aria-label')),
  ).toEqual(['Remove link to Write the notes', 'Remove link to Jira ticket PROJ-42']);

  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({
      links: { linkedTicket: { key: 'PROJ-42' } },
      planningSource: { kind: 'todo', id: notes.id },
    }),
  ]);
});

it('links an event picked from + Link in place of a todo, and starts the chat from it', async () => {
  const start = new Date(Date.now() + 86_400_000);

  start.setUTCMinutes(0, 0, 0);

  const event = {
    ...fixtureEvent,
    title: 'Release review',
    time: {
      kind: 'timed' as const,
      start: start.toISOString(),
      end: new Date(start.getTime() + 3_600_000).toISOString(),
      timeZone: 'UTC',
    },
  };

  const page = await open({
    link: plan.id,
    dashboard: { ...dashboard, todos: [plan, notes] },
    answerApi: (path) => {
      if (path === '/api/calendar/sources') return Response.json({ events: [event], home: [] });

      return path === `/api/calendar/${event.id}` ? Response.json(event) : undefined;
    },
  });

  await openPicker(page);

  const item = await screen.findByRole('menuitemradio', { name: /Release review/ });

  expect(item.closest('[role="group"]')?.firstChild?.textContent).toBe('Events');
  await page.user.click(item);
  await page.user.keyboard('{Escape}');
  expect(screen.queryByRole('button', { name: 'Remove link to Plan the release' })).toBeNull();
  expect(
    await within(linkRow()).findByRole('button', { name: 'Remove link to Release review' }),
  ).toBeTruthy();

  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({ planningSource: { kind: 'event', id: event.id } }),
  ]);
});

const openGlobal = async (desktop?: Options['desktop']) => {
  const checked: string[] = [];

  const page = await open({
    ...(desktop ? { desktop } : {}),
    answerApi: (path, url) => {
      if (path === '/api/folders') {
        return Response.json([{ path: '/home/owner/homelab', label: '~/homelab' }]);
      }

      if (path !== '/api/folders/check') return undefined;

      const directory = url.searchParams.get('path') ?? '';

      checked.push(directory);

      return directory.includes('.ssh')
        ? Response.json(
            {
              error:
                'Hidden directories and ~/Library hold settings and secrets, so nothing works there.',
            },
            { status: 400 },
          )
        : Response.json({
            path: directory.replace('~', '/home/owner'),
            label: directory.replace('/home/owner', '~'),
          });
    },
  });

  return { ...page, checked };
};

const globalWhere = (label: string) =>
  screen.getByRole('button', { name: `Where Visor works: ${label}` });

const openGlobalMenu = async (page: Awaited<ReturnType<typeof open>>, label: string) => {
  await waitFor(() => expect(globalWhere(label).hasAttribute('disabled')).toBe(false));

  const menu = page.aria.createTester('Menu', {
    root: globalWhere(label),
    interactionType: 'mouse',
  });

  await menu.open();

  return menu;
};

const pressItem = async (
  page: Awaited<ReturnType<typeof open>>,
  menu: Awaited<ReturnType<typeof openGlobalMenu>>,
  text: string,
) => {
  const item = menu.getOptions().find((row) => row.textContent?.includes(text));

  if (!item) throw new Error(`${text} isn't in the menu.`);

  await page.user.click(item);
};

it('starts a chat outside projects in a directory typed with suggestions, and remembers it', async () => {
  const page = await openGlobal();

  await pressItem(page, await openGlobalMenu(page, 'No directory'), 'Choose directory…');
  expect(await screen.findByRole('searchbox', { name: 'Directory path' })).toBeTruthy();
  await page.user.click(await screen.findByRole('menuitem', { name: '~/homelab' }));

  await waitFor(() => expect(globalWhere('homelab')).toBeTruthy());
  expect(page.checked).toEqual(['/home/owner/homelab']);

  await page.send();
  expect(page.bodies).toEqual([
    expect.objectContaining({ folder: '/home/owner/homelab', mode: 'folder' }),
  ]);
  page.answer(Response.json({ key: 'chat-new', summary: 'Force push now' }));
  await waitFor(() => expect(recentDirectories.getState().paths).toEqual(['/home/owner/homelab']));
  expect(recentDirectories.getState().labels).toEqual({ '/home/owner/homelab': '~/homelab' });
});

it('says why a directory is refused, and keeps the chat where it was', async () => {
  const page = await openGlobal();

  await pressItem(page, await openGlobalMenu(page, 'No directory'), 'Choose directory…');

  const field = await screen.findByRole('searchbox', { name: 'Directory path' });

  act(() => field.focus());
  fireEvent.change(field, { target: { value: '~/.ssh' } });
  await page.user.keyboard('{Enter}');

  expect((await screen.findByRole('alert')).textContent).toContain('Hidden directories');
  expect(globalWhere('No directory')).toBeTruthy();

  await page.user.keyboard('{Escape}{Escape}');
  await waitFor(() =>
    expect(screen.queryByRole('searchbox', { name: 'Directory path' })).toBeNull(),
  );
  expect(screen.getByRole('alert').textContent).toContain('Hidden directories');
  await pressItem(page, await openGlobalMenu(page, 'No directory'), 'No directory');
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
});

it('choosing again clears the last refusal', async () => {
  const page = await openGlobal();

  await pressItem(page, await openGlobalMenu(page, 'No directory'), 'Choose directory…');

  const field = await screen.findByRole('searchbox', { name: 'Directory path' });

  act(() => field.focus());
  fireEvent.change(field, { target: { value: '~/.ssh' } });
  await page.user.keyboard('{Enter}');
  await screen.findByRole('alert');
  await page.user.keyboard('{Escape}{Escape}');
  await waitFor(() =>
    expect(screen.queryByRole('searchbox', { name: 'Directory path' })).toBeNull(),
  );

  await pressItem(page, await openGlobalMenu(page, 'No directory'), 'Choose directory…');
  await screen.findByRole('searchbox', { name: 'Directory path' });
  expect(screen.queryByRole('alert')).toBeNull();
});

it("lists recent directories, and uses the desktop app's directory dialog in place of typing", async () => {
  act(() =>
    recentDirectories.setState({
      paths: ['/home/owner/notes'],
      labels: { '/home/owner/notes': '~/notes' },
    }),
  );

  const page = await openGlobal(fakeDesktopBridge({ chooseFolder: async () => '/home/owner/lab' }));

  const menu = await openGlobalMenu(page, 'No directory');

  expect(menu.getMenu()?.textContent).toContain('Recent directories');
  expect(
    menu
      .getOptions()
      .find((row) => row.textContent?.includes('notes'))
      ?.querySelector('[slot="description"]')?.textContent,
  ).toBe('~/notes');
  await pressItem(page, menu, 'Choose directory…');

  await waitFor(() => expect(globalWhere('lab')).toBeTruthy());
  expect(screen.queryByRole('searchbox', { name: 'Directory path' })).toBeNull();

  await pressItem(page, await openGlobalMenu(page, 'lab'), 'notes');
  expect(globalWhere('notes')).toBeTruthy();
});

it("Home's usage ring shows top right unless Customize turned it off", async () => {
  await open();

  expect((await screen.findByRole('button', { name: /^Usage/ })).getAttribute('data-corner')).toBe(
    'top-right',
  );
});

it('with the usage ring off, Home shows none', async () => {
  await open({ dashboard: { ...dashboard, home: { usage: 'off' } } });

  await screen.findByRole('link', { name: 'Customize Home' });
  expect(screen.queryByRole('button', { name: /^Usage/ })).toBeNull();
});
