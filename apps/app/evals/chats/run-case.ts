import { mkdir } from 'node:fs/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Message } from '@earendil-works/pi-ai';
import { LiveDoc } from '@earendil-works/pi-durable';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import type { Application } from '~/server/runtime/application';
import { FIXTURE_OWNER, settleChat } from '~/server/runtime/application.fixture';
import { BoardDoc } from '~/server/workflow/documents';

import { isAnswered, measure, saidIn } from '../results/measure';
import type { ChatResult } from '../results/record';
import { createStandIns } from '../stand-ins/stand-ins';
import { createWatch } from '../stand-ins/watch';
import type { EvalCase } from './case';
import { openVisor, PROVIDER, THINKING } from './open';
import type { Setup } from './open';
import { writeProject } from './project';

const TIMEOUT_MS = 180_000;

const agentOf = (model: string) => ({
  provider: PROVIDER,
  modelId: model,
  thinkingLevel: THINKING,
});

const conversationOf = async (app: Application, key: string) => {
  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const id = board?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  if (!conversation) throw new Error(`No conversation for ${key}.`);

  return conversation;
};

const before = async <T>(deadline: number, work: Promise<T>) => {
  const late = Promise.withResolvers<never>();

  const timer = setTimeout(
    () => late.reject(new Error('took too long')),
    Math.max(0, deadline - Date.now()),
  );

  try {
    return await Promise.race([work, late.promise]);
  } finally {
    clearTimeout(timer);
  }
};

const startChat = (
  app: Application,
  { ticket, where, turns }: EvalCase,
  { model, root }: Setup,
  planningSource: PlanningSource | void,
) =>
  ticket
    ? app.jira.createTicket({ key: 'PROJ-7', ...ticket })
    : app.chats.createChat(
        {
          content: turns[0] ?? '',
          mode: 'folder',
          fromOwner: true,
          agent: agentOf(model),
          ...(where === 'project' ? { folder: root } : {}),
          ...(planningSource ? { planningSource } : {}),
        },
        FIXTURE_OWNER,
      );

const talk = async (
  app: Application,
  evalCase: EvalCase,
  setup: Setup,
  {
    source,
    heard,
  }: { source: PlanningSource | void; heard: (messages: readonly Message[]) => void },
) => {
  const { key } = await startChat(app, evalCase, setup, source);
  const conversation = await conversationOf(app, key);

  let seen = 0;

  const waitForAnswer = async (sent: string) => {
    const deadline = Date.now() + (evalCase.timeoutMs ?? TIMEOUT_MS);

    while (Date.now() < deadline) {
      await before(deadline, conversation.waitForIdle(BACKGROUND_CONTEXT));

      const { messages } = await conversation.context(BACKGROUND_CONTEXT);

      heard(messages);

      if (isAnswered(messages, sent, seen)) {
        seen = messages.length;

        return;
      }

      const live = await app.harness.snapshot(LiveDoc, conversation.id, BACKGROUND_CONTEXT);

      if (live?.runFailure) throw new Error(`no answer: ${JSON.stringify(live.runFailure)}`);

      // oxlint-disable-next-line visor/comments -- Pi Durable queues a message before the conversation stops being idle
      // A message just sent can leave the chat idle for a moment.
      await Bun.sleep(100);
    }

    throw new Error('took too long');
  };

  const [first = '', ...rest] = evalCase.ticket ? ['', ...evalCase.turns] : evalCase.turns;

  await waitForAnswer(first);

  for (const [index, turn] of rest.entries()) {
    await app.conversations.message(key, turn, 'followUp', `turn-${index + 2}`);
    await waitForAnswer(turn);
  }
};

const seedCase = (app: Application, evalCase: EvalCase, { root, profile, model }: Setup) =>
  evalCase.seed?.({
    app,
    root,
    profile,
    startChat: async (content) => {
      const { key } = await app.chats.createChat(
        { content, mode: 'folder', agent: { ...agentOf(model), thinkingLevel: 'low' } },
        FIXTURE_OWNER,
      );

      await settleChat(app, key);
    },
  });

const problemsOf = async (
  evalCase: EvalCase,
  outcome: Parameters<EvalCase['checks'][number]>[0],
) => {
  const found = await Promise.all(evalCase.checks.map(async (check) => check(outcome)));

  return [...new Set(found.filter((problem) => problem !== undefined))];
};

export const runCase = async (
  evalCase: EvalCase,
  setup: Setup,
): Promise<{
  result: Omit<ChatResult, 'name' | 'rep' | 'codemode'>;
  messages: readonly Message[];
}> => {
  const { root, profile, model } = setup;

  await mkdir(profile, { recursive: true });
  await writeProject(evalCase, { root, profile, model: `${PROVIDER}/${model}` });

  const watch = createWatch(createStandIns(evalCase, root));
  const app = await openVisor(evalCase, setup, watch.extension);
  const problems: string[] = [];

  let messages: readonly Message[] = [];
  let startedAt = Date.now();

  try {
    const source = await seedCase(app, evalCase, setup);

    watch.forget();
    startedAt = Date.now();

    await talk(app, evalCase, setup, {
      source,
      heard: (all) => {
        messages = all;
      },
    });
  } catch (error) {
    problems.push(`broke: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await app.close();
  }

  const seconds = (Date.now() - startedAt) / 1000;
  const calls = watch.calls().filter(({ name }) => name !== TOOL_NAMES.codemode);
  const { errors, ...measured } = measure(messages);

  problems.push(
    ...errors,
    ...(problems.length
      ? []
      : await problemsOf(evalCase, { calls, answer: saidIn(messages), root, profile })),
  );

  return {
    messages,
    result: {
      script: evalCase.script,
      problems,
      calls,
      scripts: watch.calls().length - calls.length,
      seconds,
      ...measured,
    },
  };
};
