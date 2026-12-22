import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { AgentDoc } from '@earendil-works/pi-durable';
import { ItemLinksSchema, NewChatSchema } from '@visor/shared/chats/chats';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import { eventually } from '@visor/testing/eventually.fixture';

import type { GhCommand } from '~/server/github/commands';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

import { createChatStarter, parseNewChat } from './actions';

const roots: string[] = [];

const noPlanningLink = () => async () => {};

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

it("opens a chat with a skill's text when its first message is /skill:name, titled as typed", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-chat-skills-'));

  roots.push(root);
  await mkdir(join(root, 'pr-description'));
  await writeFile(
    join(root, 'pr-description', 'SKILL.md'),
    '---\nname: pr-description\ndescription: Write PR descriptions.\n---\n\n# PR descriptions\n',
  );

  const admitted: Parameters<Engine['admit']>[0][] = [];

  const engine = {
    admit: async (input: Parameters<Engine['admit']>[0]) => {
      admitted.push(input);

      return { key: input.key };
    },
  } as unknown as Engine;

  const createChat = createChatStarter({
    linkAdmittedChat: noPlanningLink,
    engine: () => engine,
    settings: async () => ({
      workflow: DEFAULT_WORKFLOW,
      skillsRoot: root,
      agentsRoot: root,
    }),
    profileAgents: join(root, 'no-fixture-agents'),
    projects: async () => [],
    owner: { id: 'owner', username: 'owner', name: 'Owner' },
  });

  await createChat({ content: '/skill:pr-description for #42', mode: 'folder' });

  const [chat] = admitted;

  expect(chat?.summary).toBe('/skill:pr-description for #42');
  expect(chat?.description).toContain('<skill name="pr-description"');
  expect(chat?.description).toContain('# PR descriptions');
  expect(chat?.description).toEndWith('for #42');
});

it('opens a chat with only an image, and still needs one or a message', async () => {
  const admitted: Parameters<Engine['admit']>[0][] = [];

  const engine = {
    admit: async (input: Parameters<Engine['admit']>[0]) => {
      admitted.push(input);

      return { key: input.key };
    },
  } as unknown as Engine;

  const createChat = createChatStarter({
    linkAdmittedChat: noPlanningLink,
    engine: () => engine,
    settings: async () => ({
      workflow: DEFAULT_WORKFLOW,
      skillsRoot: tmpdir(),
      agentsRoot: join(tmpdir(), 'no-fixture-agents'),
    }),
    profileAgents: join(tmpdir(), 'no-fixture-agents'),
    projects: async () => [],
    owner: { id: 'owner', username: 'owner', name: 'Owner' },
  });

  const image = { mimeType: 'image/png', data: 'iVBORw0KGgo=' } as const;

  await createChat({ content: '', images: [image], mode: 'folder' });

  expect(admitted[0]).toMatchObject({ summary: 'Chat', images: [image] });
  expect(() => parseNewChat({ content: ' ', mode: 'folder' })).toThrow('an image');
});

it("keeps a chat's background out of its first message and title, for Visor to read", async () => {
  const admitted: Parameters<Engine['admit']>[0][] = [];

  const engine = {
    admit: async (input: Parameters<Engine['admit']>[0]) => {
      admitted.push(input);

      return { key: input.key };
    },
  } as unknown as Engine;

  const createChat = createChatStarter({
    linkAdmittedChat: noPlanningLink,
    engine: () => engine,
    settings: async () => ({
      workflow: DEFAULT_WORKFLOW,
      skillsRoot: tmpdir(),
      agentsRoot: join(tmpdir(), 'no-fixture-agents'),
    }),
    profileAgents: join(tmpdir(), 'no-fixture-agents'),
    projects: async () => [],
    owner: { id: 'owner', username: 'owner', name: 'Owner' },
  });

  await createChat({ content: 'Why that?', context: 'The parent chat.', mode: 'folder' });

  expect(admitted[0]).toMatchObject({
    summary: 'Why that?',
    description: 'Why that?',
    sendNote: { context: 'The parent chat.' },
  });
});

it('starts a directory chat in a worktree on the board, but not in any other directory', async () => {
  const worktree = await mkdtemp(join(tmpdir(), 'visor-chat-worktree-'));
  const admitted: Parameters<Engine['admit']>[0][] = [];

  roots.push(worktree);

  const engine = {
    admit: async (input: Parameters<Engine['admit']>[0]) => {
      admitted.push(input);

      return { key: input.key };
    },
  } as unknown as Engine;

  const createChat = createChatStarter({
    linkAdmittedChat: noPlanningLink,
    engine: () => engine,
    settings: async () => ({
      workflow: DEFAULT_WORKFLOW,
      skillsRoot: tmpdir(),
      agentsRoot: join(tmpdir(), 'no-fixture-agents'),
    }),
    profileAgents: join(tmpdir(), 'no-fixture-agents'),
    projects: async () => [],
    owner: { id: 'owner', username: 'owner', name: 'Owner' },
    worktrees: async () => [worktree],
  });

  await createChat({ content: 'About this line', folder: worktree, mode: 'folder' });

  expect(admitted[0]).toMatchObject({ sourceRepo: worktree, workspaceMode: 'folder' });
  await expect(
    createChat({ content: 'Elsewhere', folder: tmpdir(), mode: 'folder' }),
  ).rejects.toThrow('Choose one of your projects');
  await expect(
    createChat({ content: 'Branch off', folder: worktree, mode: 'worktree' }),
  ).rejects.toThrow('Choose one of your projects');
});

it('has a repository’s own checkout as a worktree only in the VM made for it', async () => {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'visor-chat-vm-')));
  const admitted: Parameters<Engine['admit']>[0][] = [];

  roots.push(project);
  await Bun.spawn(['git', 'init', '--quiet', '--initial-branch', 'PROJ-1', project]).exited;

  const engine = {
    admit: async (input: Parameters<Engine['admit']>[0]) => {
      admitted.push(input);

      return { key: input.key };
    },
  } as unknown as Engine;

  const startIn = (vmFolder?: string) =>
    createChatStarter({
      linkAdmittedChat: noPlanningLink,
      engine: () => engine,
      settings: async () => ({
        workflow: DEFAULT_WORKFLOW,
        skillsRoot: tmpdir(),
        agentsRoot: join(tmpdir(), 'no-fixture-agents'),
      }),
      profileAgents: join(tmpdir(), 'no-fixture-agents'),
      projects: async () => [project],
      owner: { id: 'owner', username: 'owner', name: 'Owner' },
      vmFolder,
    })({ content: 'Start it', folder: project, mode: 'worktree', worktree: project });

  await expect(startIn()).rejects.toThrow("Choose one of the project's worktrees.");
  await startIn(project);

  expect(admitted).toMatchObject([{ sourceRepo: project, workspace: project, branch: 'PROJ-1' }]);
});

const PULL_URL = 'https://github.com/acme/bookshop/pull/1329';

const pullAnswer = JSON.stringify({
  data: {
    viewer: { login: 'owner' },
    repository: {
      pullRequest: {
        repository: { nameWithOwner: 'acme/bookshop' },
        number: 1329,
        title: 'Footer links',
        url: PULL_URL,
        headRefName: 'PROJ-5334-footer-links',
        state: 'OPEN',
      },
    },
  },
});

type Read = (answer: string | Error) => void;

// GitHub through a stand-in gh whose pull request read waits until the test answers it.
const openWithPull = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-chat-pull-'));
  const reads: Read[] = [];
  const readers: ((read: Read) => void)[] = [];
  const models = createFixtureModels();
  const requests: TranscriptContext[] = [];

  roots.push(root);
  models.faux.setResponses(
    Array.from({ length: 10 }, () => (transcript: TranscriptContext) => {
      requests.push(transcript);

      return fauxAssistantMessage('Looking.');
    }),
  );

  const gh: GhCommand = async (args) => {
    if (!args.some((arg) => arg.includes('pullRequest(number'))) {
      return JSON.stringify({ data: {} });
    }

    const answer = await new Promise<string | Error>((resolve) => {
      const reader = readers.shift();

      if (reader) reader(resolve);
      else reads.push(resolve);
    });

    if (answer instanceof Error) throw answer;

    return answer;
  };

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    modelOptions: models.options,
    integrationCommands: { gh },
  });

  const answer = async (value: string | Error) => {
    const read =
      reads.shift() ??
      (await new Promise<Read>((resolve) => {
        readers.push(resolve);
      }));

    read(value);
  };

  const chat = async (key: string) =>
    (await app.dashboard()).chats?.find((item) => item.key === key);

  return { app, reads, requests, answer, chat };
};

const startFromPull = async (app: Application, linkedTicket?: { key: string }) => {
  const input = NewChatSchema.parse({
    content: 'Review it',
    mode: 'folder',
    links: { pullRequest: PULL_URL, ...(linkedTicket ? { linkedTicket } : {}) },
  });

  return app.chats.createChat(input, FIXTURE_OWNER);
};

it('starts a chat from a pull request at once, and links its ticket when GitHub answers', async () => {
  const { app, requests, answer, chat } = await openWithPull();

  try {
    const started = await startFromPull(app);

    await settleChat(app, started.key);
    expect(requests).toHaveLength(1);
    expect(started.pullRequests).toEqual([{ number: 1329, url: PULL_URL }]);
    expect(started.linkedTicket).toBeUndefined();

    await answer(pullAnswer);
    await eventually(async () => (await chat(started.key))?.linkedTicket?.key === 'PROJ-5334');
    await app.conversations.message(started.key, 'And the tests?', 'followUp', 'next');
    await settleChat(app, started.key);
    expect(requests).toHaveLength(2);

    const [first, next] = requests;

    const system = (request?: TranscriptContext) =>
      request?.messages.filter((message) => message.role === 'system');

    // The agent hears of it in a note that only appends: the prompt's sections stay as they were,
    // rather than all being sent again around a new one.
    expect(system(next)).toEqual(system(first));
    expect(JSON.stringify(next?.messages)).toContain('This chat is about Jira PROJ-5334');
    expect(JSON.stringify((await app.conversations.snapshot(started.key)).messages)).not.toContain(
      'Jira PROJ-5334',
    );
  } finally {
    await app.close();
  }
});

it('keeps a ticket linked while GitHub was still answering', async () => {
  const { app, answer, chat, requests } = await openWithPull();

  try {
    const started = await startFromPull(app);

    await app.conversations.link(started.key, { linkedTicket: { key: 'PROJ-1' } });
    await answer(pullAnswer);

    const later = await startFromPull(app);

    await answer(pullAnswer);
    await eventually(async () => (await chat(later.key))?.linkedTicket?.key === 'PROJ-5334');
    expect((await chat(started.key))?.linkedTicket).toEqual({ key: 'PROJ-1' });
    await app.conversations.message(started.key, 'Go on', 'followUp', 'go-on');
    await settleChat(app, started.key);

    const goOn = requests.find((request) => JSON.stringify(request.messages).includes('Go on'));

    expect(JSON.stringify(goOn?.messages)).not.toContain('Jira PROJ-5334');
  } finally {
    await app.close();
  }
});

it("keeps the ticket the owner chose, and doesn't ask GitHub for one", async () => {
  const { app, reads } = await openWithPull();

  try {
    const started = await startFromPull(app, { key: 'PROJ-1' });

    expect(started.linkedTicket).toEqual({ key: 'PROJ-1' });
    expect(reads).toEqual([]);
  } finally {
    await app.close();
  }
});

it("leaves a chat linked to just its pull request when GitHub can't read it", async () => {
  const { app, answer, chat } = await openWithPull();

  try {
    const started = await startFromPull(app);

    await answer(new Error('gh is signed out'));

    const later = await startFromPull(app);

    await answer(pullAnswer);
    await eventually(async () => (await chat(later.key))?.linkedTicket?.key === 'PROJ-5334');

    const after = await chat(started.key);

    expect(after?.pullRequests).toEqual([{ number: 1329, url: PULL_URL }]);
    expect(after?.linkedTicket).toBeUndefined();
  } finally {
    await app.close();
  }
});

it('tells the agent when the owner links or unlinks, without showing it in the transcript', async () => {
  const { app, requests } = await openWithPull();

  try {
    const started = await app.chats.createChat(
      NewChatSchema.parse({ content: 'Hello', mode: 'folder' }),
      FIXTURE_OWNER,
    );

    await settleChat(app, started.key);
    expect(requests).toHaveLength(1);
    await app.conversations.link(
      started.key,
      ItemLinksSchema.parse({
        linkedTicket: { key: 'PROJ-3', summary: 'Fix it' },
        pullRequest: PULL_URL,
      }),
    );
    await app.conversations.link(started.key, { unlinkPullRequest: PULL_URL });
    await app.conversations.message(started.key, 'Go on', 'followUp', 'go-on');
    await settleChat(app, started.key);
    expect(requests).toHaveLength(2);

    const heard = JSON.stringify(requests[1]?.messages);

    expect(heard).toContain('This chat is about Jira PROJ-3 (Fix it)');
    expect(heard).toContain(`This chat is about pull request ${PULL_URL}.`);
    expect(heard).toContain(`The owner unlinked pull request ${PULL_URL} from this chat.`);
    expect(JSON.stringify((await app.conversations.snapshot(started.key)).messages)).not.toContain(
      'Jira PROJ-3',
    );
  } finally {
    await app.close();
  }
});

it('starts a chat linked to several tickets and pull requests, and tells the agent of each', async () => {
  const { app, requests, chat } = await openWithPull();
  const other = 'https://github.com/acme/bookshop/pull/1400';

  try {
    const started = await app.chats.createChat(
      NewChatSchema.parse({
        content: 'Look at both',
        mode: 'folder',
        links: {
          linkedTicket: { key: 'PROJ-1' },
          linkedTickets: [{ key: 'PROJ-2', summary: 'Sub task' }, { key: 'PROJ-1' }],
          pullRequest: PULL_URL,
          pullRequests: [PULL_URL, other],
        },
      }),
      FIXTURE_OWNER,
    );

    await settleChat(app, started.key);
    expect(await chat(started.key)).toMatchObject({
      linkedTicket: { key: 'PROJ-1' },
      linkedTickets: [{ key: 'PROJ-2', summary: 'Sub task' }],
      pullRequest: { number: 1329, url: PULL_URL },
      pullRequests: [
        { number: 1400, url: other },
        { number: 1329, url: PULL_URL },
      ],
    });

    const heard = JSON.stringify(requests[0]);

    expect(heard).toContain('This chat is about Jira PROJ-1.');
    expect(heard).toContain('This chat is about Jira PROJ-2 (Sub task).');
    expect(heard).toContain(`This chat is about pull request ${PULL_URL}.`);
    expect(heard).toContain(`This chat is about pull request ${other}.`);
  } finally {
    await app.close();
  }
});

it("links more tickets to a running chat, and the next one takes the primary's place", async () => {
  const { app, requests, chat } = await openWithPull();

  try {
    const started = await app.chats.createChat(
      NewChatSchema.parse({
        content: 'Hello',
        mode: 'folder',
        links: { linkedTicket: { key: 'PROJ-1' } },
      }),
      FIXTURE_OWNER,
    );

    await settleChat(app, started.key);
    await app.conversations.link(
      started.key,
      ItemLinksSchema.parse({ linkedTickets: [{ key: 'PROJ-2' }] }),
    );
    await app.conversations.link(
      started.key,
      ItemLinksSchema.parse({ linkedTickets: [{ key: 'PROJ-3' }] }),
    );
    expect(await chat(started.key)).toMatchObject({
      linkedTicket: { key: 'PROJ-1' },
      linkedTickets: [{ key: 'PROJ-2' }, { key: 'PROJ-3' }],
    });

    await app.conversations.link(started.key, ItemLinksSchema.parse({ unlinkTicket: 'PROJ-1' }));

    const after = await chat(started.key);

    expect(after?.linkedTicket).toEqual({ key: 'PROJ-2' });
    expect(after?.linkedTickets).toEqual([{ key: 'PROJ-3' }]);

    await app.conversations.message(started.key, 'Go on', 'followUp', 'go-on');
    await settleChat(app, started.key);

    const heard = JSON.stringify(requests.at(-1)?.messages);

    expect(heard).toContain('This chat is about Jira PROJ-2.');
    expect(heard).toContain('This chat is about Jira PROJ-3.');
    expect(heard).toContain('The owner unlinked Jira PROJ-1 from this chat.');
  } finally {
    await app.close();
  }
});

const gitIn = (cwd: string, ...args: string[]) => {
  const run = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', ...args],
    { cwd },
  );

  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
};

const openWithWorktree = async (home?: string) => {
  const root = await realpath(await mkdtemp(join(home ?? tmpdir(), 'visor-chat-worktree-')));
  const repository = join(root, 'site');
  const worktree = join(root, '.worktrees', 'fix');
  const models = createFixtureModels();
  const requests: TranscriptContext[] = [];

  roots.push(root);
  gitIn(root, 'init', '-q', '-b', 'main', 'site');
  gitIn(repository, 'commit', '-q', '--allow-empty', '-m', 'base');
  gitIn(repository, 'worktree', 'add', '-q', '-b', 'PROJ-12-fix', worktree);
  models.faux.setResponses(
    Array.from({ length: 4 }, () => (transcript: TranscriptContext) => {
      requests.push(transcript);

      return fauxAssistantMessage('Looking.');
    }),
  );

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') },
    modelOptions: models.options,
    ...(home ? { home } : {}),
  });

  await app.projects.addProject({ path: repository });

  return { app, root, repository, worktree, requests };
};

it("starts a chat in a project's worktree, as the project's, linked from the first turn", async () => {
  const { app, root, repository, worktree, requests } = await openWithWorktree();

  try {
    const chat = await app.chats.createChat(
      NewChatSchema.parse({
        content: 'Pick up the review',
        folder: repository,
        mode: 'worktree',
        worktree,
        links: { linkedTicket: { key: 'PROJ-12' }, pullRequest: PULL_URL },
      }),
      FIXTURE_OWNER,
    );

    expect(chat).toMatchObject({
      repository,
      workspace: worktree,
      branch: 'PROJ-12-fix',
      workspaceMode: 'worktree',
      linkedTicket: { key: 'PROJ-12' },
      pullRequests: [{ number: 1329, url: PULL_URL }],
    });
    await settleChat(app, chat.key);
    expect(requests).toHaveLength(1);

    const heard = JSON.stringify(requests[0]);

    const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
      chat.key
    ];

    expect(heard).toContain('This chat is about Jira PROJ-12.');
    expect(heard).toContain(PULL_URL);
    expect(id && (await app.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT))?.cwd).toBe(
      worktree,
    );

    await expect(
      app.chats.createChat(
        { content: 'Elsewhere', folder: repository, mode: 'worktree', worktree: root },
        FIXTURE_OWNER,
      ),
    ).rejects.toThrow("Choose one of the project's worktrees.");
    await expect(
      app.chats.createChat(
        { content: 'Elsewhere', folder: worktree, mode: 'worktree' },
        FIXTURE_OWNER,
      ),
    ).rejects.toThrow('Choose one of your projects');
  } finally {
    await app.close();
  }
});

it("starts the owner's chat in any directory of theirs, plain or a repository, and refuses the rest", async () => {
  // A home of the test's own, which the app is told is the owner's: never the one the process has.
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-owner-home-')));
  const { app, requests } = await openWithWorktree(home);
  const plain = join(home, 'homelab');

  roots.push(home);

  await mkdir(plain, { recursive: true });
  await mkdir(join(home, '.ssh'), { recursive: true });
  await symlink(join(home, '.ssh'), join(home, 'keys'));

  try {
    const chat = await app.chats.createChat(
      { content: 'Check the stacks', folder: '~/homelab', mode: 'folder' },
      FIXTURE_OWNER,
    );

    expect(chat).toMatchObject({ repository: plain, plainFolder: true, workspaceMode: 'folder' });
    await settleChat(app, chat.key);
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(requests[0])).toContain('It is not a git repository');

    for (const [directory, reason] of [
      ['~/.ssh', 'Hidden directories'],
      ['~/keys', 'Hidden directories'],
      ['~', 'is too broad'],
      ['/etc', "not one of the system's"],
    ]) {
      await expect(
        app.chats.createChat({ content: 'No', folder: directory, mode: 'folder' }, FIXTURE_OWNER),
      ).rejects.toThrow(reason);
    }
  } finally {
    await app.close();
  }
});

it("never lets an agent's or a cron's starter work in a directory outside the owner's projects", async () => {
  const plain = await realpath(await mkdtemp(join(tmpdir(), 'visor-agent-chosen-')));
  const admitted: unknown[] = [];

  roots.push(plain);

  const createChat = createChatStarter({
    linkAdmittedChat: noPlanningLink,
    engine: () =>
      ({
        admit: async (input: Parameters<Engine['admit']>[0]) => {
          admitted.push(input);

          return { key: input.key };
        },
      }) as unknown as Engine,
    settings: async () => ({
      workflow: DEFAULT_WORKFLOW,
      skillsRoot: tmpdir(),
      agentsRoot: join(tmpdir(), 'no-fixture-agents'),
    }),
    profileAgents: join(tmpdir(), 'no-fixture-agents'),
    projects: async () => [],
    owner: { id: 'owner', username: 'owner', name: 'Owner' },
  });

  await expect(createChat({ content: 'Somewhere', folder: plain, mode: 'folder' })).rejects.toThrow(
    'Choose one of your projects',
  );
  expect(admitted).toEqual([]);
});

it('sends literal text word for word: no skill, subagent, workflow or comment is read in it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-chat-literal-'));

  roots.push(root);
  await mkdir(join(root, 'tidy'));
  await writeFile(
    join(root, 'tidy', 'SKILL.md'),
    '---\nname: tidy\ndescription: Tidy.\n---\n\n# Tidy\n',
  );

  const admitted: Parameters<Engine['admit']>[0][] = [];

  const engine = {
    admit: async (input: Parameters<Engine['admit']>[0]) => {
      admitted.push(input);

      return { key: input.key };
    },
  } as unknown as Engine;

  const createChat = createChatStarter({
    linkAdmittedChat: noPlanningLink,
    engine: () => engine,
    settings: async () => ({ workflow: DEFAULT_WORKFLOW, skillsRoot: root, agentsRoot: root }),
    profileAgents: join(root, 'no-fixture-agents'),
    projects: async () => [],
    owner: { id: 'owner', username: 'owner', name: 'Owner' },
    mentionInstances: () => [{ name: 'Studio', url: 'https://studio.example', handle: 'studio' }],
    literal: true,
  });

  for (const content of [
    '@subagent review the login',
    '/skill:tidy the desk',
    '@workflow:research-only look first @studio',
  ]) {
    await createChat({ content, mode: 'folder' });

    const chat = admitted.at(-1);

    expect(chat?.description).toBe(content);
    expect(chat?.sendNote).toEqual({ handOffs: [] });
    expect(chat).toMatchObject({ literal: true });
  }

  // The same text the owner wrote hands nothing to the instance it names: only the composer hands
  // a chat to another instance, so the mention stays words for the agent here.
  const owners = createChatStarter({
    linkAdmittedChat: noPlanningLink,
    engine: () => engine,
    settings: async () => ({ workflow: DEFAULT_WORKFLOW, skillsRoot: root, agentsRoot: root }),
    profileAgents: join(root, 'no-fixture-agents'),
    projects: async () => [],
    owner: { id: 'owner', username: 'owner', name: 'Owner' },
    mentionInstances: () => [{ name: 'Studio', url: 'https://studio.example', handle: 'studio' }],
  });

  await owners({ content: 'look first @studio', mode: 'folder' });
  expect(admitted.at(-1)?.sendNote).toEqual({ handOffs: [] });
  expect(admitted.at(-1)?.description).toBe('look first @studio');
});
