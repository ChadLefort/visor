import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { ConversationId } from '@earendil-works/pi-durable';
import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import {
  DEFAULT_WORKFLOW,
  RESEARCH_ONLY_WORKFLOW,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';
import type { NamedWorkflow, WorkflowConfig } from '@visor/shared/workflow/workflow-config';

import { publicFailure } from '~/lib/public-error.server';
import { readTicket, readTickets } from '~/server/conversations/tickets';
import { FIXTURE_OWNER } from '~/server/runtime/application.fixture';
import { ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

const defaultOnly = () => DEFAULT_WORKFLOW;

const openHarness = () =>
  Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

const AT = '2026-11-07T00:00:00.000Z';

const storeItem = async (harness: Harness, fields: Partial<StoredItem> & { key: string }) => {
  const conversation = await harness.createConversation(
    { ownership: { kind: 'ownerless' } },
    BACKGROUND_CONTEXT,
  );

  await conversation.commit(async (tx) => {
    (await tx.doc(ItemDoc, conversation.id)).item = {
      source: 'local',
      kind: 'coding',
      stage: 'research',
      summary: 'Fixture',
      description: '',
      conversationId: conversation.id,
      mode: 'manual',
      status: 'running',
      results: [],
      createdAt: AT,
      updatedAt: AT,
      owner: FIXTURE_OWNER,
      sourceRepo: '/fixture/repo',
      ...fields,
    };
  }, BACKGROUND_CONTEXT);

  return conversation.id;
};

it('strips private ticket fields at every depth and detaches nested drafts', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);
    const { id } = conversation;

    const at = '2026-11-07T00:00:00.000Z';

    const nested = {
      results: [
        {
          stage: 'research',
          outcome: 'returned',
          summary: 'Next part',
          recordedAt: at,
          blockers: ['Which part?'],
          returnedTo: 'implement',
          part: {
            branch: 'first',
            pullRequest: { number: 1, url: 'https://github.com/fixture/repo/pull/1' },
          },
        },
      ],
      services: [{ service: 'web', kind: 'client', origin: 'http://localhost:3000' }],
      phone: [{ service: 'web', urls: ['http://10.0.1.2:3000'] }],
      container: { project: 'fixture' },
      links: [{ kind: 'url', target: 'https://example.com', title: 'Fixture' }],
      pullRequest: { number: 2, url: 'https://github.com/fixture/repo/pull/2' },
      pushHold: { pull: 'fixture/repo#2', since: at },
      linkedTicket: { key: 'PROJ-2', summary: 'Linked fixture' },
      browser: {
        id: 'browser',
        url: 'https://example.com',
        active: 'tab',
        tabs: [
          {
            id: 'tab',
            url: 'https://example.com',
            title: 'Fixture',
            favicon: 'https://example.com/icon.png',
          },
        ],
      },
      resolvedComments: [{ id: 'comment-1', reason: 'Done', at }],
      agentComments: [
        { id: 'comment-2', path: 'file.ts', line: 1, endLine: 2, text: 'Check this', at },
      ],
      commentReplies: [{ id: 'reply-1', to: 'comment-2', text: 'Checked', at }],
    } satisfies Partial<StoredItem>;

    // Simulate future private fields at every object depth, not just the ticket's top level.
    const privateNested = (value: unknown): unknown => {
      if (Array.isArray(value)) {
        return value.map(privateNested);
      }

      if (!value || typeof value !== 'object') {
        return value;
      }

      return {
        ...Object.fromEntries(
          Object.entries(value).map(([key, child]) => [key, privateNested(child)]),
        ),
        privateNested: 'nested-secret',
      };
    };

    const item: StoredItem = {
      key: 'PROJ-1',
      source: 'local',
      kind: 'coding',
      summary: 'Fixture',
      description: '',
      conversationId: id,
      mode: 'manual',
      status: 'waiting',
      stage: 'research',
      createdAt: '2026-11-07T00:00:00.000Z',
      updatedAt: '2026-11-07T00:00:00.000Z',
      ...(privateNested(nested) as typeof nested),
      linkedPulls: [
        {
          number: 3,
          url: 'https://github.com/fixture/repo/pull/3',
          privateNested: 'nested-secret',
        } as { number: number; url: string },
      ],
      owner: FIXTURE_OWNER,
      sourceRepo: '/fixture/repo',
      guarded: true,
      stagePlan: ['branch', 'implement'],
      commentIds: ['comment-1'],
    };

    await conversation.commit(async (tx) => {
      (await tx.doc(ItemDoc, id)).item = { ...item, futurePrivate: 'secret' } as StoredItem;
    }, BACKGROUND_CONTEXT);

    const wire = await conversation.commit(
      async (tx) => JSON.stringify(await readTicket(tx, id, defaultOnly)),
      BACKGROUND_CONTEXT,
    );

    expect(wire).not.toContain('nested-secret');

    const ticket = await conversation.commit(
      (tx) => readTicket(tx, id, defaultOnly),
      BACKGROUND_CONTEXT,
    );

    expect(ticket).toMatchObject({ key: 'PROJ-1', repository: '/fixture/repo', ...nested });
    expect(ticket.pullRequests?.map((pull) => pull.number)).toEqual([1, 3, 2]);
    expect(JSON.stringify(ticket)).not.toContain('nested-secret');
    expect(ticket.conversationId).toBe(String(id));

    for (const field of [
      'owner',
      'sourceRepo',
      'guarded',
      'stagePlan',
      'commentIds',
      'futurePrivate',
    ]) {
      expect(ticket).not.toHaveProperty(field);
    }
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it.each([
  { invalid: { key: { secret: 'private-key' } }, paths: [['key']] },
  { invalid: { kind: 'private-kind' }, paths: [['kind']] },
  { invalid: { results: null }, paths: [['results']] },
  {
    invalid: {
      services: [{ service: 'private-service', kind: 'private-kind', origin: 'private-origin' }],
      agentComments: [
        {
          id: 'private-comment',
          path: 'private-file',
          line: 'private-line',
          endLine: 1,
          text: 'private-text',
          at: 'private-time',
        },
      ],
    },
    paths: [
      ['services', 0, 'kind'],
      ['agentComments', 0, 'line'],
    ],
  },
])(
  'drops and logs an invalid ticket without losing valid tickets: $paths',
  async ({ invalid, paths }) => {
    const harness = await Harness.open(
      new MemoryStorage(),
      { models: createModels(), registry: createRegistry() },
      BACKGROUND_CONTEXT,
    );

    const logging = getConfig()!;
    const records: LogRecord[] = [];

    try {
      await configure({
        sinks: {
          capture: (record) => {
            records.push(record);
          },
        },
        loggers: [
          { category: ['visor', 'snapshot'], sinks: ['capture'], lowestLevel: 'warning' },
          { category: ['logtape', 'meta'], lowestLevel: 'warning' },
        ],
        reset: true,
      });

      const first = await harness.root(BACKGROUND_CONTEXT);

      const broken = await harness.createConversation(
        { ownership: { kind: 'ownerless' } },
        BACKGROUND_CONTEXT,
      );

      const last = await harness.createConversation(
        { ownership: { kind: 'ownerless' } },
        BACKGROUND_CONTEXT,
      );

      const at = '2026-11-07T00:00:00.000Z';

      await harness.commit(async (tx) => {
        for (const [index, conversation] of [first, broken, last].entries()) {
          const item: StoredItem = {
            key: `PROJ-${index + 1}`,
            source: 'local',
            kind: 'coding',
            summary: 'private-summary',
            description: 'private-description',
            conversationId: conversation.id,
            mode: 'manual',
            status: 'running',
            stage: 'research',
            createdAt: at,
            updatedAt: at,
            results: [
              {
                stage: 'research',
                outcome: 'completed',
                summary: 'Finished research',
                recordedAt: at,
                part: {
                  pullRequest: {
                    number: 1,
                    url: 'https://github.com/fixture/repo/pull/1',
                    privateNested: 'private-pull',
                  },
                  privateNested: 'private-part',
                } as { branch?: string; pullRequest?: { number: number; url: string } },
              },
            ],
            linkedPulls: [
              {
                number: 2,
                url: 'https://github.com/fixture/repo/pull/2',
                privateNested: 'private-linked-pull',
              } as { number: number; url: string },
            ],
            owner: FIXTURE_OWNER,
          };

          (await tx.doc(ItemDoc, conversation.id)).item = {
            ...item,
            ...(conversation === broken ? invalid : {}),
            futurePrivate: 'private-top-level',
          } as unknown as StoredItem;
        }
      }, BACKGROUND_CONTEXT);

      const tickets = await harness.commit(
        (tx) => readTickets(tx, { first: first.id, broken: broken.id, last: last.id }, defaultOnly),
        BACKGROUND_CONTEXT,
      );

      expect(tickets.map((ticket) => ticket.key)).toEqual(['PROJ-1', 'PROJ-3']);

      for (const ticket of tickets) {
        expect(ticket.status).toBe('waiting');
        expect(ticket.results[0]?.part?.pullRequest).toEqual({
          number: 1,
          url: 'https://github.com/fixture/repo/pull/1',
        });
        expect(ticket.pullRequests?.map((pull) => pull.number)).toEqual([1, 2]);
        expect(JSON.stringify(ticket)).not.toContain('privateNested');
        expect(ticket).not.toHaveProperty('owner');
        expect(ticket).not.toHaveProperty('futurePrivate');
      }

      expect(records).toHaveLength(1);
      expect(records[0]?.level).toBe('warning');
      expect(records[0]?.properties).toEqual({
        ticketId: 'key' in invalid ? String(broken.id) : 'PROJ-2',
        paths,
      });
      expect(JSON.stringify(records)).not.toContain('private-');

      const failure = await harness
        .commit((tx) => readTicket(tx, broken.id, defaultOnly), BACKGROUND_CONTEXT)
        .catch((error: unknown) => error);

      expect(publicFailure(failure)).toEqual({
        status: 404,
        code: 'not-found',
        error: 'Ticket not found.',
      });
    } finally {
      await harness.close(BACKGROUND_CONTEXT);
      await configure({ ...logging, reset: true });
    }
  },
);

it('names a ticket’s stages from its plan, or before it has one, from the workflow', async () => {
  const harness = await openHarness();

  const renamed: WorkflowConfig = {
    ...DEFAULT_WORKFLOW,
    stages: DEFAULT_WORKFLOW.stages.map((stage) =>
      stage.id === 'review'
        ? { ...stage, name: 'Code review' }
        : stage.id === 'babysit'
          ? { ...stage, enabled: false }
          : stage,
    ),
  };

  const stagesOf = async (fields: Partial<StoredItem>) => {
    const id = await storeItem(harness, { key: 'PROJ-1', ...fields });

    return (await harness.commit((tx) => readTicket(tx, id, () => renamed), BACKGROUND_CONTEXT))
      .stages;
  };

  const names = async (fields: Partial<StoredItem>) =>
    (await stagesOf(fields)).map((stage) => stage.name);

  try {
    expect(await names({})).toEqual([
      'Research',
      'Branch',
      'Reproduce',
      'Implement',
      'Validate',
      'Code review',
      'Publish',
    ]);
    expect(
      await stagesOf({
        stagePlan: ['research', 'review', 'babysit'],
        stageOutline: ['research', 'old-step', 'review', 'babysit'],
      }),
    ).toEqual([
      { id: 'research', name: 'Research' },
      { id: 'old-step', name: 'Old step' },
      { id: 'review', name: 'Code review' },
      { id: 'babysit', name: 'Babysit' },
    ]);
    expect(await names({ kind: 'general' })).toEqual(['Research']);
    expect(await names({ kind: 'chat' })).toEqual([]);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it('names each ticket’s stages from its own workflow, and the default’s once its own is gone', async () => {
  const harness = await openHarness();

  try {
    const [research] = RESEARCH_ONLY_WORKFLOW.stages;
    const implement = DEFAULT_WORKFLOW.stages.find((stage) => stage.id === 'implement');

    if (!research || !implement) {
      throw new Error('No stages to build from.');
    }

    const spike: NamedWorkflow = {
      id: 'spike',
      name: 'Spike',
      stages: [
        { ...research, id: 'explore', name: 'Explore' },
        { ...implement, name: 'Try it' },
      ],
    };

    const workflowOf = workflowLookup({ workflow: DEFAULT_WORKFLOW, workflows: [spike] });
    const entries: Record<string, ConversationId> = {};

    // An item from before workflows had names stores none; one may name a workflow since removed.
    const items = [
      { key: 'SPIKE-1', stage: 'explore', workflow: 'spike' },
      { key: 'OLD-1', stage: 'research' },
      { key: 'GONE-1', stage: 'research', workflow: 'removed' },
    ];

    for (const fields of items) entries[fields.key] = await storeItem(harness, fields);

    const conversationOf = (key: string) => {
      const id = entries[key];

      if (!id) {
        throw new Error(`No conversation for ${key}.`);
      }

      return id;
    };

    const tickets = await harness.commit(
      (tx) => readTickets(tx, entries, workflowOf),
      BACKGROUND_CONTEXT,
    );

    const stages = Object.fromEntries(
      tickets.map((ticket) => [ticket.key, ticket.stages.map((stage) => stage.name)]),
    );

    const standard = DEFAULT_WORKFLOW.stages.map((stage) => stage.name);

    expect(stages).toEqual({
      'SPIKE-1': ['Explore', 'Try it'],
      'OLD-1': standard,
      'GONE-1': standard,
    });

    const one = await harness.commit(
      (tx) => readTicket(tx, conversationOf('SPIKE-1'), workflowOf),
      BACKGROUND_CONTEXT,
    );

    expect(one.stages.map((stage) => stage.id)).toEqual(['explore', 'implement']);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it('sends a Jira document description as Markdown, with the document it came from', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.createConversation(
      { ownership: { kind: 'ownerless' } },
      BACKGROUND_CONTEXT,
    );

    const document = JSON.stringify({
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Fix the *login* page' }] }],
    });

    const at = '2026-11-07T00:00:00.000Z';

    await conversation.commit(async (tx) => {
      (await tx.doc(ItemDoc, conversation.id)).item = {
        key: 'PROJ-2',
        source: 'jira',
        kind: 'coding',
        summary: 'Fixture',
        description: document,
        conversationId: conversation.id,
        mode: 'manual',
        status: 'running',
        stage: 'research',
        results: [],
        createdAt: at,
        updatedAt: at,
        owner: FIXTURE_OWNER,
      };
    }, BACKGROUND_CONTEXT);

    const ticket = await harness.commit(
      (tx) => readTicket(tx, conversation.id, defaultOnly),
      BACKGROUND_CONTEXT,
    );

    expect(ticket.description).toBe(String.raw`Fix the \*login\* page`);
    expect(ticket.descriptionDocument).toBe(document);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});
