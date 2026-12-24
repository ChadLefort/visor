import { join } from 'node:path';

import { DEVBOX, MAC_MINI } from '../linked';
import { callTool, reply, resultsIn, stageIn, textOf } from '../replies/replies';
import type { Asked, Message } from '../replies/replies';
import type { Story } from '../stories/story';
import { DOCS_PART, MACHINE_PARTS, OVEN_FILES } from './parts';

const ASKED = /^Split this: the API on mac-mini/i;
const STARTED = 'The owner started ';
const OVEN = 'src/oven.ts';
const ALL_BACK = 'No run is still working.';

const proposal = (repository: string, inProject: boolean) => [
  callTool('Looking at why chamber 09 has no cake.', 'read', {
    path: inProject ? OVEN : join(repository, OVEN),
  }),
  callTool('The oven gets one try, and nothing says so. That splits well.', 'tool_search', {
    query: 'runs',
  }),
  callTool('Three parts, each on its own machine.', 'run', {
    action: 'start',
    parts: [
      ...MACHINE_PARTS.map(({ title, brief, instance }) => ({
        title,
        brief,
        project: repository,
        instance,
      })),
      { title: DOCS_PART.title, brief: DOCS_PART.brief, project: repository },
    ],
  }),
];

const splitReply = (repository: string, { messages, results, prompt }: Asked) => {
  const last = messages.at(-1);
  const said = last?.role === 'user' ? textOf(last) : '';

  if (said.includes(ALL_BACK)) return reply('All three are back, and chamber 09 gets its cake.');

  if (said.startsWith(STARTED)) return reply('All three are working.');

  return proposal(repository, prompt?.includes(repository) ?? false)[results];
};

const docsSteps = () => [
  callTool('Creating the worktree.', 'prepare_workspace', {
    branch: DOCS_PART.branch,
    services: [],
  }),
  callTool('Writing it down.', 'write', { path: DOCS_PART.path, content: DOCS_PART.content }),
];

const DOCS_REPORTS: Record<string, string> = {
  research: 'Nothing in the docs mentions the oven yet.',
  branch: 'The branch is ready.',
  implement: 'It is written down.',
  validate: DOCS_PART.answer,
};

const docsReply = (messages: Message[]) => {
  const start = messages.findLastIndex((message) => stageIn(message));
  const stage = (messages[start] && stageIn(messages[start])) ?? 'research';
  const done = resultsIn(messages.slice(start + 1));
  const next = stage === 'implement' ? docsSteps()[done] : undefined;
  const summary = DOCS_REPORTS[stage] ?? 'Done.';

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

      return first.includes(DOCS_PART.brief) ? docsReply(asked.messages) : undefined;
    },
  }) satisfies Story;
