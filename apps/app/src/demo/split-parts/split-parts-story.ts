import { join } from 'node:path';

import { DEVBOX, MAC_MINI } from '../linked';
import { callTool, reply, resultsIn, stageIn, textOf } from '../replies/replies';
import type { Asked, Message } from '../replies/replies';
import type { Story } from '../stories/story';
import { HEAVY_RUN_FILES, playHeavyRuns } from './heavy-runs/heavy-runs';
import { FIX_PART, MACHINE_PARTS, OVEN_FILES } from './parts';
import type { MachinePart } from './parts';

const ASKED = /^Split this: the e2e tests on mac-mini/i;
const OVEN = 'src/oven.ts';
const STARTED = 'The owner started ';
const ALL_BACK = 'No run is still working.';

const proposal = (repository: string, inProject: boolean) => [
  callTool('Looking at why chamber 09 has no cake.', 'read', {
    path: inProject ? OVEN : join(repository, OVEN),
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

type LocalPart = Pick<MachinePart, 'brief' | 'branch' | 'files' | 'answer'> & {
  run?: string;
};

const PARTS: LocalPart[] = [...MACHINE_PARTS, FIX_PART];

const stepsOf = ({ files, run }: LocalPart) => [
  ...Object.entries(files).map(([path, content]) =>
    callTool(`Writing \`${path}\`.`, 'write', { path, content }),
  ),
  ...(run ? [callTool('Running all of it.', 'bash', { command: run })] : []),
];

const partReply = (part: LocalPart, messages: Message[]) => {
  const start = messages.findLastIndex((message) => stageIn(message));
  const stage = (messages[start] && stageIn(messages[start])) ?? 'research';
  const done = resultsIn(messages.slice(start + 1));

  const worktree = callTool('Creating the worktree.', 'prepare_workspace', {
    branch: part.branch,
    services: [],
  });

  const next = stage === 'implement' ? [worktree, ...stepsOf(part)][done] : undefined;

  const summary = stage === 'implement' || stage === 'validate' ? part.answer : 'Ready to go on.';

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
    files: { ...OVEN_FILES, ...HEAVY_RUN_FILES },
    settings: { instanceName: 'MacBook' },
    machines: [MAC_MINI, DEVBOX],
    play: () => playHeavyRuns(),
    reply: (asked) => {
      const [first = ''] = asked.owner;

      if (ASKED.test(first)) return splitReply(repository, asked);

      const part = PARTS.find(({ brief }) => first.includes(brief));

      return part && partReply(part, asked.messages);
    },
  }) satisfies Story;
