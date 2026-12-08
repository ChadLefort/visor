import { expect, it } from 'bun:test';
import { rm } from 'node:fs/promises';

import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import {
  createRegistry,
  defineDoc,
  Harness,
  MemoryStorage,
  ResetEntry,
} from '@earendil-works/pi-durable';
import type { Conversation } from '@earendil-works/pi-durable';

import { buildPiForkJsonl, capturePiForkSource, PI_FORK_MAX_BYTES } from './context';
import { fixtureMessages, forkFixture } from './pi-handoff.fixture';

const openHarness = () =>
  Harness.open(
    new MemoryStorage(),
    {
      models: createModels(),
      registry: createRegistry(),
    },
    context,
  );

const lowThinkingAgent = () => ({
  model: { provider: 'fixture', modelId: 'fixture-model' },
  thinkingLevel: 'low' as const,
});

it('reopens genuine structured context and metadata using only the public SessionManager', async () => {
  const fixture = await forkFixture();

  try {
    const artifact = await fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id);
    const manager = SessionManager.open(artifact.sessionPath);
    const restored = manager.buildSessionContext();

    expect(restored.messages.slice(0, 3)).toEqual(fixtureMessages());
    expect(restored.model).toEqual({ provider: 'fixture', modelId: 'fixture-model' });
    expect(restored.thinkingLevel).toBe('high');
    expect(manager.getCwd()).toBe(artifact.cwd);
    expect(manager.getCwd()).not.toBe(fixture.cwd);
    expect(manager.getHeader()?.parentSession).toBeUndefined();
    expect(restored.messages.at(-1)).toMatchObject({ role: 'custom', display: true });
    expect(artifact.jsonl).toContain("changes don't sync back");
    expect(artifact.jsonl).not.toContain('quiescence');
    expect(artifact.jsonl).not.toContain('ownerScope');
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('restores the current model chosen after a historical reply without rewriting reply metadata', async () => {
  const fixture = await forkFixture();

  try {
    const source = {
      ...fixture.source,
      model: { provider: 'current-provider', modelId: 'selected-after-history' },
      thinkingLevel: 'low' as const,
    };

    const fork = await fixture.artifacts.create(
      'owner',
      'PROJ-42',
      {
        requestId: 'new-model-choice',
        checkpointId: source.checkpointId,
      },
      async () => source,
    );

    const artifact = await fixture.artifacts.read('owner', 'PROJ-42', fork.id);
    const reopened = SessionManager.open(artifact.sessionPath).buildSessionContext();

    expect(reopened.model).toEqual(source.model);
    expect(reopened.thinkingLevel).toBe('low');
    expect(reopened.messages.slice(0, 3)).toEqual(fixtureMessages());
    expect(reopened.messages[1]).toMatchObject({
      role: 'assistant',
      provider: 'fixture',
      model: 'fixture-model',
      thinkingLevel: 'high',
    });
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('captures full current main context beyond the UI limit without reviewer history or provider calls', async () => {
  const harness = await openHarness();

  try {
    const main = await harness.root(context);

    const reviewer = await harness.createConversation(
      { ownership: { kind: 'ownerless' } },
      context,
    );

    await main.commit(async (tx) => {
      for (let index = 0; index < 250; index++) {
        await tx.appendEntry(main.id, {
          kind: 'pi.user',
          model: [{ role: 'user', content: `main ${index}`, timestamp: index }],
        });
      }

      await tx.appendEntry(reviewer.id, {
        kind: 'pi.user',
        model: [{ role: 'user', content: 'hidden reviewer history', timestamp: 0 }],
      });
    }, context);

    const source = await capturePiForkSource(main, context, lowThinkingAgent(), '/tmp');

    expect(source.messages).toHaveLength(250);
    expect(source.messages[0]).toMatchObject({ content: 'main 0' });
    expect(JSON.stringify(source)).not.toContain('hidden reviewer');
    expect((await harness.inspect(context)).scheduling).toBe('paused');

    const same = await capturePiForkSource(main, context, lowThinkingAgent(), '/tmp');

    expect(same.checkpointId).toBe(source.checkpointId);

    const changed = await capturePiForkSource(main, context, { thinkingLevel: 'high' }, '/tmp');

    expect(changed.checkpointId).not.toBe(source.checkpointId);
  } finally {
    await harness.close(context);
  }
});

const privateDocument = defineDoc<{ cookie: string }>({
  kind: 'fixture.private-state',
  version: 1,
  scope: 'session',
  checkpointWhen: () => false,
  initial: () => ({ cookie: 'fixture-private-cookie-not-exported' }),
});

const writeResetHistory = (main: Conversation) =>
  main.commit(async (tx) => {
    await tx.doc(privateDocument);
    await tx.appendEntry(main.id, {
      kind: 'pi.user',
      model: [{ role: 'user', content: 'old history outside reset', timestamp: 0 }],
    });
    await tx.appendEntry(ResetEntry, main.id, {
      head: 'self',
      model: [{ role: 'user', content: 'Genuine handoff summary', timestamp: 1000 }],
    });

    const omitted = await tx.appendEntry(main.id, {
      kind: 'pi.user',
      model: [{ role: 'user', content: 'omitted context', timestamp: 2000 }],
    });

    await tx.appendEntry(main.id, {
      kind: 'fixture.edit',
      edits: [{ target: omitted.id, action: 'omit' }],
    });
    await tx.appendEntry(main.id, {
      kind: 'pi.user',
      model: [{ role: 'user', content: 'current retained message', timestamp: 3000 }],
    });
  }, context);

it('exports the SDK-projected reset context, omitting hidden history, context edits and private documents', async () => {
  const harness = await openHarness();

  try {
    const main = await harness.root(context);

    await writeResetHistory(main);

    const source = await capturePiForkSource(main, context, {}, '/tmp');

    expect(source.hasContextBoundary).toBe(true);
    expect(source.messages).toHaveLength(2);

    const exported = buildPiForkJsonl(source, {
      id: 'fixture-export',
      ticketKey: 'PROJ-42',
      createdAt: new Date(0).toISOString(),
    });

    expect(exported.jsonl).toContain('Genuine handoff summary');
    expect(exported.jsonl).toContain('current retained message');
    expect(exported.jsonl).not.toContain('omitted context');
    expect(exported.jsonl).not.toContain('old history outside reset');
    expect(exported.jsonl).not.toContain('fixture-private-cookie');
    expect(exported.jsonl).toContain('older raw history is not included');
  } finally {
    await harness.close(context);
  }
});

it('discloses existing compaction scope and rejects credential-shaped, oversized and partial history', async () => {
  const fixture = await forkFixture();

  const metadata = {
    id: fixture.fork.id,
    ticketKey: 'PROJ-42',
    createdAt: new Date(0).toISOString(),
  };

  try {
    expect(
      buildPiForkJsonl({ ...fixture.source, hasContextBoundary: true }, metadata).jsonl,
    ).toContain('older raw history is not included');
    expect(() =>
      buildPiForkJsonl(
        {
          ...fixture.source,
          messages: [{ role: 'user', content: 'password=fixture-secret-value', timestamp: 0 }],
        },
        metadata,
      ),
    ).toThrow('may contain credentials');
    expect(() =>
      buildPiForkJsonl(
        {
          ...fixture.source,
          messages: [{ role: 'user', content: 'password: "fixture-secret-value"', timestamp: 0 }],
        },
        metadata,
      ),
    ).toThrow('may contain credentials');

    for (const content of [
      'const password = process.env.PASSWORD;',
      'secret: config.clientSecret,',
      'token = readToken(); password = getPassword();',
      'export PASSWORD=$DB_PASSWORD_VALUE',
      'GitHub tokens start with ghp_ and OpenAI keys with sk-.',
      'const curve = doc.publicKeyJwk.kty.crv; const rows = keyJson.data.items;',
    ]) {
      expect(
        buildPiForkJsonl(
          { ...fixture.source, messages: [{ role: 'user', content, timestamp: 0 }] },
          metadata,
        ).jsonl,
      ).toContain('Pi fork');
    }

    // A real token that starts with a word and a dot still blocks.
    for (const content of [
      'MAPBOX_ACCESS_TOKEN=sk.eyJ1IjoiZml4dHVyZSJ9.fixture',
      'Cookie: connect.sid=s%3Afixture-session-value',
      'Try ghp_fixtureTokenValue0123456789 next.',
      'The key was sk-fixture-key-value-0123456789.',
      'Slack gave xoxb-fixture-0123456789.',
      'AKIAFIXTURE012345678 is the access key.',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJvd25lciJ9.c2lnbmF0dXJl',
    ]) {
      expect(() =>
        buildPiForkJsonl(
          { ...fixture.source, messages: [{ role: 'user', content, timestamp: 0 }] },
          metadata,
        ),
      ).toThrow('may contain credentials');
    }

    expect(() =>
      buildPiForkJsonl(
        {
          ...fixture.source,
          messages: [{ role: 'user', content: 'x'.repeat(PI_FORK_MAX_BYTES), timestamp: 0 }],
        },
        metadata,
      ),
    ).toThrow('not truncated');

    const assistant = fixtureMessages()[1];

    if (assistant?.role !== 'assistant') throw new Error('Missing fixture assistant.');

    expect(() =>
      buildPiForkJsonl(
        { ...fixture.source, messages: [{ ...assistant, stopReason: 'pending' }] },
        metadata,
      ),
    ).toThrow('settle');
    expect(() => buildPiForkJsonl({ ...fixture.source, messages: [] }, metadata)).toThrow(
      'no model context',
    );
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});
