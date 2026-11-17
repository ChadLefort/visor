// A to-do app with a signed-in owner, as its routes and Start see one, with fixture models only.
import { expect } from 'bun:test';
import { tmpdir } from 'node:os';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { Todo } from '@visor/shared/todo-list';
import type { CreateTicket } from '@visor/shared/types';

import { createApiHandler } from '@/server/api';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { openApplication } from '@/server/runtime/application';
import { createFixtureModels, seedProjects } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createMemorySettings } from '@/server/settings/settings.fixture';

import { TodoListDoc } from './documents';
import { createTodoStart } from './start';

export const cleanups: (() => Promise<void>)[] = [];

/** Closes what a test opened; each to-do test calls it after each test. */
export const closeTodos = async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
};

export const draft = { title: 'Water the plants', notes: 'The **big** fern first.' };

/**
 * An app with a signed-in owner. `jira` reads what Jira says is assigned to the owner, whose
 * tickets start in `workspace`.
 */
export const fixture = async ({
  assigned = [] as CreateTicket[],
  jira = async (): Promise<CreateTicket[]> => assigned,
  workspace = tmpdir(),
} = {}) => {
  const origin = loadConfig().origin;
  const owner = await createAuthFixture(origin);
  const config = loadConfig({ JIRA_WORKSPACE: workspace });
  const models = createFixtureModels();

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
    modelOptions: models.options,
    jiraReader: () => jira(),
  });

  await seedProjects(app, config.jiraProjects?.PROJ ?? []);

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
  });

  const request = (path: string, cookie?: string, input?: unknown, from = config.origin) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method: input === undefined ? 'GET' : 'POST',
        headers: {
          Host: new URL(config.origin).host,
          Origin: from,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      }),
    );

  const signedIn = await request('/api/auth/sign-in/username', undefined, owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  const create = async (input: object = draft): Promise<Todo> => {
    const response = await request('/api/todos', cookie, input);

    expect(response.status).toBe(201);

    return response.json();
  };

  return { app, models, config, request, cookie, create, owner: owner.owner };
};

export type Started = { todo: Todo; key: string };

export type Fixture = Awaited<ReturnType<typeof fixture>>;

export const press = ({ request, cookie }: Fixture, todo: Pick<Todo, 'id' | 'revision'>) =>
  request(`/api/todos/${todo.id}/start`, cookie, { revision: todo.revision, action: 'run' });

// Every request the model is sent, each as one string.
export const modelRequests = ({ models }: Fixture) => {
  const seen: string[] = [];

  models.faux.setResponses(
    Array.from({ length: 20 }, () => (context: unknown) => {
      seen.push(JSON.stringify(context));

      return fauxAssistantMessage('Fixture response. No external action was taken.');
    }),
  );

  return seen;
};

export const changeStored = (app: Fixture['app'], id: string, change: (todo: Todo) => void) =>
  app.root.commit(async (tx) => {
    const stored = (await tx.doc(TodoListDoc, app.root.id)).todos[id];

    if (stored) change(stored);
  }, BACKGROUND_CONTEXT);

export const TASK = 'task-12345678-1234-4234-8234-123456789abc';

const refuse = async (): Promise<never> => {
  throw new Error('The fixture makes no work.');
};

/**
 * Start over the app's own to-dos and Board, with every way it makes work failing as it begins:
 * after a project's Board task is made, before a chat or a ticket's run exists.
 */
const failingStart = ({ app, owner }: Fixture) =>
  createTodoStart({
    harness: () => app.harness,
    root: () => app.root,
    context: BACKGROUND_CONTEXT,
    owner,
    readSettings: () => app.settings.read(),
    startChat: () => refuse,
    jira: { createTicket: refuse, readAssignedJiraTickets: refuse, readJiraBoard: refuse },
    startLocalTask: refuse,
    agentFor: refuse,
  });

/** A press of `failingStart`, as the owner's. */
export const pressFailing = (started: Fixture, todo: Pick<Todo, 'id' | 'revision'>) =>
  failingStart(started).startTodo(
    todo.id,
    { revision: todo.revision, action: 'run' },
    { session: { owner: started.owner }, authorized: async () => true },
  );
