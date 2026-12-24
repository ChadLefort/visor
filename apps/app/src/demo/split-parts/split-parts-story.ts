import { join } from 'node:path';

import { DEVBOX, MAC_MINI } from '../linked';
import { callTool, reply, resultsIn, stageIn, textOf } from '../replies/replies';
import type { Asked, Message } from '../replies/replies';
import type { Story } from '../stories/story';
import { FIX_FILES, FIX_PART, MACHINE_PARTS, OVEN_FILES } from './parts';

const ASKED = /^Split this: the e2e tests on mac-mini/i;
const STARTED = 'The owner started ';
const ALL_BACK = 'No run is still working.';

const proposal = (repository: string, inProject: boolean) => [
  callTool('Looking at why chamber 09 has no cake.', 'read', {
    path: inProject ? FIX_PART.path : join(repository, FIX_PART.path),
  }),
  callTool('The oven gets one try. A small fix, with a lot to test around it.', 'tool_search', {
    query: 'runs',
  }),
  callTool('The two heavy parts go to other machines, the fix stays here.', 'run', {
    action: 'start',
    parts: [
      ...MACHINE_PARTS.map(({ title, brief, instance }) => ({
        title,
        brief,
        project: repository,
        instance,
      })),
      { title: FIX_PART.title, brief: FIX_PART.brief, project: repository },
    ],
  }),
];

const splitReply = (repository: string, { messages, results, prompt }: Asked) => {
  const last = messages.at(-1);
  const said = last?.role === 'user' ? textOf(last) : '';

  if (said.includes(ALL_BACK)) {
    return reply('All three are back. Together they pass, and chamber 09 gets its cake.');
  }

  if (said.startsWith(STARTED)) return reply('All three are working.');

  return proposal(repository, prompt?.includes(repository) ?? false)[results];
};

const fixSteps = () => [
  callTool('Creating the worktree.', 'prepare_workspace', {
    branch: FIX_PART.branch,
    services: [],
  }),
  callTool('Giving the oven three tries.', 'write', {
    path: FIX_PART.path,
    content: FIX_FILES[FIX_PART.path],
  }),
];

const FIX_REPORTS: Record<string, string> = {
  research: 'One slow answer from the oven, and the cake is gone.',
  branch: 'The branch is ready.',
  implement: 'A slow oven gets another try.',
  validate: FIX_PART.answer,
};

const fixReply = (messages: Message[]) => {
  const start = messages.findLastIndex((message) => stageIn(message));
  const stage = (messages[start] && stageIn(messages[start])) ?? 'research';
  const done = resultsIn(messages.slice(start + 1));
  const next = stage === 'implement' ? fixSteps()[done] : undefined;
  const summary = FIX_REPORTS[stage] ?? 'Done.';

  return (
    next ??
    callTool(summary, 'stage', {
      action: 'finish',
      stage,
      outcome: 'completed',
      summary,
      ...(stage === 'research' ? { skipStages: ['reproduce'] } : {}),
    })
  );
};

export const splitPartsStory = (repository: string) =>
  ({
    files: OVEN_FILES,
    settings: { instanceName: 'MacBook' },
    machines: [MAC_MINI, DEVBOX],
    reply: (asked) => {
      const [first = ''] = asked.owner;

      if (ASKED.test(first)) return splitReply(repository, asked);

      return first.includes(FIX_PART.brief) ? fixReply(asked.messages) : undefined;
    },
  }) satisfies Story;
