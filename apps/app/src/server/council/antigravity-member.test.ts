import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { createFakeTurn } from '@visor/antigravity/fake-turn';
import { eventually } from '@visor/testing/eventually.fixture';

import {
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const COUNCIL = `---
bestOfN:
  workers:
    - agent: Checker
      model: antigravity/gemini-fake
  reviewers:
    - model: fixture/fixture
---
Check $@`;

const CHECKER = '---\ndescription: Checks things\ntools: read, bash\n---\nYou check.';

test("a council worker on Antigravity answers within its agent's tools: commands that read, and no edits", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-antigravity-council-'));

  await mkdir(join(root, 'councils'), { recursive: true });
  await mkdir(join(root, 'agents'), { recursive: true });
  await writeFile(join(root, 'councils', 'check.md'), COUNCIL);
  await writeFile(join(root, 'agents', 'Checker.md'), CHECKER);

  const { parts, relay, log } = createFakeTurn({ folder: root });
  const antigravity = fauxProvider({ provider: 'antigravity', models: [{ id: 'gemini-fake' }] });
  const fixture = fauxProvider({ provider: 'fixture', models: [{ id: 'fixture' }] });
  const models = createModels();

  fixture.setResponses(Array.from({ length: 10 }, () => fauxAssistantMessage('Looks right.')));
  models.setProvider({ ...antigravity.provider, stream: relay as never, streamSimple: relay });
  models.setProvider(fixture.provider);

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () =>
        Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
      readGlobalSettings: () => ({ defaultProvider: 'fixture', defaultModel: 'fixture' }),
    },
    turnParts: parts,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { key } = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, FIXTURE_OWNER);

  await settleChat(app, key);
  await app.council.mention(key, '@council:check the listing');

  const proposal = (await app.conversations.snapshot(key)).council?.proposal;

  if (!proposal) throw new Error('No proposal.');

  await app.council.start(key, {
    id: proposal.id,
    request: proposal.request,
    lineup: proposal.lineup,
  });

  const run = await eventually(async () => {
    const latest = (await app.conversations.snapshot(key)).council?.runs[0];

    return latest?.phase === 'done' || latest?.phase === 'failed' ? latest : undefined;
  });

  expect(run.members[0]).toMatchObject({
    role: 'worker',
    state: 'done',
    model: 'antigravity/gemini-fake',
  });

  const sent = (await readFile(log, 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { method?: string; params?: unknown; answer?: unknown });

  expect(sent.some(({ method }) => method === 'session/set_mode')).toBe(false);
  expect(sent.flatMap(({ answer }) => (answer ? [answer] : []))).toEqual([
    { outcome: { outcome: 'selected', optionId: 'allow' } },
    { outcome: { outcome: 'selected', optionId: 'reject' } },
  ]);
});
