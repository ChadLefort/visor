import { afterEach, expect, test } from 'bun:test';
import { statSync } from 'node:fs';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Message } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { ConversationId } from '@earendil-works/pi-durable';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { openOwnedStore } from '~/server/database/owned-store';
import type { OwnedStore } from '~/server/database/owned-store';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { AgentsDoc } from '~/server/workflow/subagents/documents';

import { createRemovedHistory } from './removed-history';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const said = (message: Message | undefined) => JSON.stringify(message?.content ?? '');

const answer = ({ messages }: { messages: Message[] }) =>
  messages.at(-1)?.role === 'user' &&
  said(messages.find(({ role }) => role === 'user')).includes('Ask for a review.')
    ? fauxAssistantMessage(
        fauxToolCall('hand_off', {
          action: 'subagent',
          role: 'reviewer',
          prompt: 'Review it.',
          background: false,
        }),
        { stopReason: 'toolUse' },
      )
    : fauxAssistantMessage('Done.');

const openApp = async (store: OwnedStore, database: string) => {
  const { options, faux } = createFixtureModels();

  faux.setResponses(Array.from({ length: 20 }, () => answer));

  const app = await openFixtureApplication({
    config: loadConfig({ VISOR_DATABASE: database }),
    storage: await store.openStorage(),
    removedHistory: createRemovedHistory(store),
    modelOptions: options,
  });

  cleanups.push(() => app.close());

  return app;
};

const openProfile = async () => {
  const { store, database, close } = await createAuthFixture();

  cleanups.push(close);

  return { store, database, app: await openApp(store, database) };
};

const reopenProfile = async (database: string) => {
  const store = await openOwnedStore({ database });

  cleanups.push(() => store.close());

  return { store, app: await openApp(store, database) };
};

const waitForIdle = async (app: Application, id: ConversationId) =>
  (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);

const startChat = async (app: Application, content: string) => {
  const { key } = await app.chats.createChat({ content, mode: 'folder' }, FIXTURE_OWNER);
  const id = await app.conversations.conversationId(key);

  await waitForIdle(app, id);

  return { key, id };
};

const subagentOf = async (app: Application, chat: ConversationId) => {
  const doc = await app.harness.snapshot(AgentsDoc, chat, BACKGROUND_CONTEXT);
  const [agent] = Object.values(doc?.agents ?? {});

  if (!agent) throw new Error('The chat started no subagent.');

  return agent.conversationId;
};

const entriesOf = (store: OwnedStore, id: ConversationId) =>
  store.connection
    .query<{ id: number }, [number]>('SELECT id FROM entries WHERE conversation_id = ?')
    .all(id).length;

const mentions = (store: OwnedStore, text: string) =>
  ['entries', 'tasks', 'submissions', 'conversations', 'documents']
    .map((table) => `SELECT record AS stored FROM ${table}`)
    .concat('SELECT content AS stored FROM document_revisions')
    .flatMap((rows) =>
      store.connection
        .query<{ stored: string }, [string]>(`SELECT stored FROM (${rows}) WHERE instr(stored, ?)`)
        .all(text),
    ).length;

test('removing a chat deletes its messages and its subagents at once, and other chats go on', async () => {
  const { store, app } = await openProfile();
  const removed = await startChat(app, 'Forget the walrus. Ask for a review.');
  const kept = await startChat(app, 'Remember the heron.');
  const subagent = await subagentOf(app, removed.id);
  const before = entriesOf(store, kept.id);

  expect(entriesOf(store, subagent)).toBeGreaterThan(0);

  await app.chats.remove(removed.key);

  expect(entriesOf(store, removed.id)).toBe(0);
  expect(entriesOf(store, subagent)).toBe(0);
  expect(entriesOf(store, kept.id)).toBe(before);

  const next = await startChat(app, 'Still here.');

  expect(entriesOf(store, next.id)).toBeGreaterThan(0);
});

const rowsOf = (store: OwnedStore, id: ConversationId) =>
  ['entries', 'tasks', 'submissions'].map((table) =>
    store.connection
      .query(`SELECT id, record FROM ${table} WHERE conversation_id = ? ORDER BY id`)
      .all(id),
  );

test('the next start deletes everything else a removed chat left, and nothing of the others', async () => {
  const { store, database, app } = await openProfile();
  const removed = await startChat(app, 'Forget the walrus. Ask for a review.');
  const kept = await startChat(app, 'Remember the heron. Ask for a review.');
  const subagent = await subagentOf(app, kept.id);

  await app.chats.remove(removed.key);

  const before = [kept.id, subagent].map((id) => rowsOf(store, id));

  expect(before.flat().every((rows) => rows.length > 0)).toBe(true);
  expect(mentions(store, 'walrus')).toBeGreaterThan(0);

  await app.close();
  await store.close();

  const reopened = await reopenProfile(database);

  expect(mentions(reopened.store, 'walrus')).toBe(0);
  expect([kept.id, subagent].map((id) => rowsOf(reopened.store, id))).toEqual(before);
  expect(await subagentOf(reopened.app, kept.id)).toBe(subagent);

  const conversation = await reopened.app.harness.conversation(kept.id, BACKGROUND_CONTEXT);

  await conversation?.submit({ type: 'input', content: 'Go on.' }, BACKGROUND_CONTEXT);
  await waitForIdle(reopened.app, kept.id);

  expect(entriesOf(reopened.store, kept.id)).toBeGreaterThan(before[0]?.[0]?.length ?? 0);
});

test('a removed chat whose work has not ended yet waits for a later start', async () => {
  const { store, app } = await openProfile();
  const { id } = await startChat(app, 'Forget the walrus.');
  const history = createRemovedHistory(store);
  const count = () => rowsOf(store, id).map((rows) => rows.length);
  const before = count();

  await app.close();

  const setStatus = (status: string) =>
    store.connection.query('UPDATE tasks SET status = ? WHERE conversation_id = ?').run(status, id);

  setStatus('running');
  await history.sweep([]);
  expect(count()).toEqual(before);

  setStatus('terminal');
  await history.sweep([]);
  expect(count()).toEqual([0, 0, 0]);
});

test('shrinking gives the disk back what removed chats left empty', async () => {
  const { store, database, app } = await openProfile();
  const { key } = await startChat(app, `Forget the walrus. ${'walrus '.repeat(200_000)}`);

  await app.chats.remove(key);

  const size = statSync(database).size;

  await createRemovedHistory(store).shrink();

  expect(statSync(database).size).toBeLessThan(size / 2);
});
