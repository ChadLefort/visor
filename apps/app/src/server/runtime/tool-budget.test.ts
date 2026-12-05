import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Message } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { getCurrentTools } from '@earendil-works/pi-ai/utils/transcript';
import { AgentDoc } from '@earendil-works/pi-durable';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { objectKeys } from '@visor/shared/object-keys';
import { byToolOrder, TOOL_CATALOG, TOOL_NAMES, toolInfo } from '@visor/shared/tools/tool-catalog';

import { contextBurden } from '~/server/models/context-burden';
import { BoardDoc } from '~/server/workflow/documents';
import { AgentsDoc } from '~/server/workflow/subagents/documents';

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
  general: { codemode: 6300, plain: 4150 },
  project: { codemode: 7600, plain: 5450 },
  staged: { codemode: 7250, plain: 6100 },
};

const SUBAGENT_BUDGET = 1200;

describe('the tokens every request sends', () => {
  for (const kind of ['general', 'project', 'staged'] as const) {
    for (const codemode of [true, false]) {
      it(`stay within budget in a ${kind} conversation with code mode ${codemode ? 'on' : 'off'}`, async () => {
        const sent = await alwaysSent(kind, codemode);

        expect(sent.tokens).toBeLessThanOrEqual(BUDGETS[kind][codemode ? 'codemode' : 'plain']);
        expect(sent.tools.includes(TOOL_NAMES.screen)).toBe(codemode || kind === 'staged');

        if (kind === 'general') {
          expect(sent.tools.filter((name) => toolInfo(name)?.scope === 'development')).toEqual([]);
        }
      });
    }
  }
});

type Transcript = { messages: readonly Message[] };

const PERSONAL: readonly string[] = objectKeys(TOOL_CATALOG).filter(
  (name) => toolInfo(name)?.scope === 'personal',
);

const DEVELOPMENT: readonly string[] = objectKeys(TOOL_CATALOG).filter(
  (name) => toolInfo(name)?.scope === 'development',
);

const searchFor = (names: readonly string[]) =>
  fauxAssistantMessage(
    names.map((name) => fauxToolCall(TOOL_NAMES.tool_search, { query: name, limit: 2 })),
    { stopReason: 'toolUse' },
  );

const newlyOffered = ({ messages }: Transcript) =>
  messages
    .filter((message) => message.role === 'system')
    .at(-1)
    ?.toolsAdded?.map((tool) => tool.name) ?? [];

const searched = async (
  kind: Kind,
  names: readonly string[],
  before?: (app: Application, key: string) => Promise<void>,
) => {
  const { app, faux, root } = await open(true);
  const offered: string[] = [];

  faux.setResponses([
    ...(before ? [fauxAssistantMessage('Done.')] : []),
    searchFor([...names, TOOL_NAMES.planning_context]),
    (transcript) => {
      offered.push(...newlyOffered(transcript));

      return fauxAssistantMessage('Done.');
    },
  ]);

  const key = await start(app, root, kind);

  await settleChat(app, key);

  if (before) {
    await before(app, key);
    await app.conversations.message(key, 'Again.', 'followUp', 'again');
    await settleChat(app, key);
  }

  return offered;
};

const storeGoneTools = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  if (!id) throw new Error(`No conversation for ${key}.`);

  await app.harness.commit(async (tx) => {
    (await tx.doc(AgentDoc, id)).tools = { remove: ['gone_tool', 'older_tool'] };
  }, BACKGROUND_CONTEXT);
};

it('stays within budget for a subagent whose agent leaves out codemode', async () => {
  const { app, faux, root } = await open(true);

  await mkdir(join(root, '.pi', 'agents'), { recursive: true });
  await writeFile(
    join(root, '.pi', 'agents', 'Reader.md'),
    '---\ndescription: Reads.\ntools: bash, grep, read\n---\n\nRead.\n',
  );
  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall('hand_off', {
        action: 'subagent',
        role: 'investigator',
        agent: 'Reader',
        prompt: 'Look.',
        background: false,
      }),
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage('Nothing to report.'),
    fauxAssistantMessage('Done.'),
  ]);

  const key = await start(app, root, 'project');

  await settleChat(app, key);

  const owner = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
    key
  ];

  const agents = owner && (await app.harness.snapshot(AgentsDoc, owner, BACKGROUND_CONTEXT));
  const [record] = Object.values(agents?.agents ?? {});

  const subagent =
    record && (await app.harness.conversation(record.conversationId, BACKGROUND_CONTEXT));

  if (!subagent) throw new Error('No subagent ran.');

  const { parts } = contextBurden(await subagent.context(BACKGROUND_CONTEXT));
  const sent = parts.filter((part) => part.label !== 'Conversation');

  expect(sent.flatMap((part) => part.items.map((item) => item.label))).not.toContain(
    'Code mode tools',
  );
  expect(sent.reduce((sum, part) => sum + part.tokens, 0)).toBeLessThanOrEqual(SUBAGENT_BUDGET);
});

describe('what a tool search loads', () => {
  it('never loads a personal tool in a project chat', async () => {
    const offered = await searched('project', PERSONAL);

    expect(offered).toContain(TOOL_NAMES.planning_context);
    expect(offered.filter((name) => PERSONAL.includes(name))).toEqual([]);
  });

  it('never loads a personal tool in a project chat whose stored tools name ones Visor lacks', async () => {
    const offered = await searched('project', PERSONAL, storeGoneTools);

    expect(offered).toContain(TOOL_NAMES.planning_context);
    expect(offered.filter((name) => PERSONAL.includes(name))).toEqual([]);
  });

  it('never loads a development tool in a general chat', async () => {
    const offered = await searched('general', DEVELOPMENT);

    expect(offered).toContain(TOOL_NAMES.planning_context);
    expect(offered.filter((name) => DEVELOPMENT.includes(name))).toEqual([]);
  });

  it("never loads a personal tool for a project chat's subagent", async () => {
    const { app, faux, root } = await open(true);
    const offered: string[] = [];

    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall('hand_off', {
          action: 'subagent',
          role: 'investigator',
          prompt: 'Look.',
          background: false,
        }),
        { stopReason: 'toolUse' },
      ),
      searchFor([...PERSONAL, TOOL_NAMES.planning_context]),
      (transcript) => {
        if (!JSON.stringify(transcript.messages).includes('You are a subagent')) {
          throw new Error('The third request should be the subagent’s.');
        }

        offered.push(...newlyOffered(transcript));

        return fauxAssistantMessage('Nothing to report.');
      },
      fauxAssistantMessage('Done.'),
    ]);

    await settleChat(app, await start(app, root, 'project'));

    expect(offered).toContain(TOOL_NAMES.planning_context);
    expect(offered.filter((name) => PERSONAL.includes(name))).toEqual([]);
  });
});

const offeredTools = ({ messages }: Transcript) => getCurrentTools(messages);

const bashDescription = (tools: readonly { name: string; description: string }[]) =>
  tools.find((tool) => tool.name === TOOL_NAMES.bash)?.description ?? '';

const firstRequest = async (codemode: boolean) => {
  const { app, faux, root } = await open(codemode);
  const seen: ReturnType<typeof offeredTools>[] = [];

  faux.setResponses([
    (transcript) => {
      seen.push(offeredTools(transcript));

      return fauxAssistantMessage('Done.');
    },
  ]);
  await settleChat(app, await start(app, root, 'project'));

  return seen[0] ?? [];
};

describe('what the model is offered', () => {
  it('tells bash about codemode only where codemode is offered, in about 30 tokens', async () => {
    const [on, off] = await Promise.all([firstRequest(true), firstRequest(false)]);
    const nudged = bashDescription(on);

    expect(nudged).toContain('use codemode, which can call bash');
    expect(bashDescription(off)).not.toContain('codemode');
    expect(nudged).toStartWith(bashDescription(off));
    expect((nudged.length - bashDescription(off).length) / 4).toBeLessThanOrEqual(35);
  });

  it('loads screen when a chat starts its stages', async () => {
    const { app, faux, root } = await open(false);
    const seen: string[][] = [];

    const record = (transcript: Transcript) => {
      seen.push(offeredTools(transcript).map((tool) => tool.name));

      return fauxAssistantMessage('Done.');
    };

    faux.setResponses([record, record]);

    const { key } = await app.chats.createChat(
      { content: '@workflow:research-only Hello.', mode: 'folder', folder: root },
      FIXTURE_OWNER,
    );

    await settleChat(app, key);

    expect(seen.at(-1)).toContain(TOOL_NAMES.screen);
  });

  it('offers tools in one order, with loaded ones after it', async () => {
    const { app, faux, root } = await open(true);
    const seen: string[][] = [];
    const names = (transcript: Transcript) => offeredTools(transcript).map((tool) => tool.name);

    faux.setResponses([
      (transcript) => {
        seen.push(names(transcript));

        return searchFor([TOOL_NAMES.planning_context]);
      },
      (transcript) => {
        seen.push(names(transcript));

        return fauxAssistantMessage('Done.');
      },
    ]);
    await settleChat(app, await start(app, root, 'project'));

    const [initial = [], loaded] = seen;

    const ordered = initial
      .map((name) => ({ name }))
      .toSorted(byToolOrder)
      .map(({ name }) => name);

    expect(initial[0]).toBe(TOOL_NAMES.codemode);
    expect(initial.at(-1)).toBe(TOOL_NAMES.tool_search);
    expect(initial).toEqual(ordered);
    expect(loaded).toEqual([...initial, TOOL_NAMES.planning_context]);
  });

  it('leaves bash alone for a subagent whose agent leaves out codemode', async () => {
    const { app, faux, root } = await open(true);
    const seen: ReturnType<typeof offeredTools>[] = [];

    await mkdir(join(root, '.pi', 'agents'), { recursive: true });
    await writeFile(
      join(root, '.pi', 'agents', 'Reader.md'),
      '---\ndescription: Reads.\ntools: read, grep, bash\n---\n\nRead.\n',
    );
    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall('hand_off', {
          action: 'subagent',
          role: 'investigator',
          agent: 'Reader',
          prompt: 'Look.',
          background: false,
        }),
        { stopReason: 'toolUse' },
      ),
      (transcript) => {
        seen.push(offeredTools(transcript));

        return fauxAssistantMessage('Nothing to report.');
      },
      fauxAssistantMessage('Done.'),
    ]);
    await settleChat(app, await start(app, root, 'project'));

    expect(seen[0]?.map((tool) => tool.name)).toEqual([
      TOOL_NAMES.read,
      TOOL_NAMES.grep,
      TOOL_NAMES.bash,
    ]);
    expect(bashDescription(seen[0] ?? [])).not.toContain('codemode');
  });

  it('keeps turn-ending tools and model globals out of code mode', async () => {
    const { app, faux, root } = await open(true);
    let output = '';

    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall('codemode', {
          code: 'return { tools: ALL_TOOLS.map((tool) => tool.name), hasModels: typeof models !== "undefined" };',
        }),
        { stopReason: 'toolUse' },
      ),
      (transcript) => {
        const result = transcript.messages.at(-1);

        if (result?.role === 'toolResult') {
          output = result.content
            .flatMap((block) => (block.type === 'text' ? [block.text] : []))
            .join('');
        }

        return fauxAssistantMessage('Done.');
      },
    ]);

    await settleChat(app, await start(app, root, 'project'));

    expect(output).toStartWith('Script completed\n');

    const body = output.slice(output.indexOf('Output:\n') + 'Output:\n'.length);
    const reported = JSON.parse(body) as { tools: string[]; hasModels: boolean };

    expect(reported.hasModels).toBe(false);
    expect(reported.tools).toContain(TOOL_NAMES.bash);

    for (const name of [
      TOOL_NAMES.ask,
      TOOL_NAMES.stage,
      TOOL_NAMES.nothing_to_add,
      TOOL_NAMES.council,
      TOOL_NAMES.run,
    ]) {
      expect(reported.tools, name).not.toContain(name);
    }
  });
});
