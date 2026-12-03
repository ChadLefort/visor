import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { TOOL_NAMES, toolInfo } from '@visor/shared/tools/tool-catalog';

import type { Application } from './application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from './application.fixture';
import { loadConfig } from './config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

type Kind = 'general' | 'project' | 'staged';

const open = async (codemode: boolean) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-tool-budget-'));

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  const { options, faux } = createFixtureModels();

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({ JIRA_WORKSPACE: root }),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'profile', 'state.sqlite'),
      ...(codemode ? {} : { disabledTools: [TOOL_NAMES.codemode] }),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, faux, root };
};

const start = async (app: Application, root: string, kind: Kind) => {
  if (kind === 'staged') {
    await app.jira.createTicket({ key: 'PROJ-1', summary: 'Budget', description: '' });

    return 'PROJ-1';
  }

  const chat = await app.chats.createChat(
    { content: 'Hello.', mode: 'folder', ...(kind === 'project' ? { folder: root } : {}) },
    FIXTURE_OWNER,
  );

  return chat.key;
};

const alwaysSent = async (kind: Kind, codemode: boolean) => {
  const { app, root } = await open(codemode);
  const key = await start(app, root, kind);

  await settleChat(app, key);

  const { parts } = await app.conversations.contextBurden(key);
  const part = (label: string) => parts.find((item) => item.label === label);

  return {
    tokens: (part('Instructions')?.tokens ?? 0) + (part('Tools')?.tokens ?? 0),
    tools: part('Tools')?.items.map((item) => item.label) ?? [],
  };
};

const BUDGETS: Record<Kind, { codemode: number; plain: number }> = {
  general: { codemode: 9250, plain: 7300 },
  project: { codemode: 10_500, plain: 8550 },
  staged: { codemode: 10_100, plain: 8150 },
};

const outOfScope = (kind: Kind, tools: readonly string[]) =>
  tools.filter(
    (name) => toolInfo(name)?.scope === (kind === 'general' ? 'development' : 'personal'),
  );

describe('the tokens every request sends', () => {
  for (const kind of ['general', 'project', 'staged'] as const) {
    for (const codemode of [true, false]) {
      it(`stay within budget in a ${kind} conversation with code mode ${codemode ? 'on' : 'off'}`, async () => {
        const sent = await alwaysSent(kind, codemode);

        expect(sent.tokens).toBeLessThanOrEqual(BUDGETS[kind][codemode ? 'codemode' : 'plain']);
        expect(outOfScope(kind, sent.tools)).toEqual([]);
      });
    }
  }

  it("keeps personal tools from a project chat's subagents", async () => {
    const { app, faux, root } = await open(true);
    const offered: string[][] = [];

    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall('delegate', { role: 'investigator', assignment: 'Look.' }),
        {
          stopReason: 'toolUse',
        },
      ),
      (transcript) => {
        if (!JSON.stringify(transcript.messages).includes('You are a subagent')) {
          throw new Error('The second request should be the subagent’s.');
        }

        offered.push(
          transcript.messages.flatMap((message) =>
            message.role === 'system' ? (message.toolsAdded ?? []).map((tool) => tool.name) : [],
          ),
        );

        return fauxAssistantMessage('Nothing to report.');
      },
      fauxAssistantMessage('Done.'),
    ]);

    await settleChat(app, await start(app, root, 'project'));

    expect(offered[0]).toContain(TOOL_NAMES.read);
    expect(outOfScope('project', offered[0] ?? [])).toEqual([]);
  });
});
