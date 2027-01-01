import { dirname, join } from 'node:path';

import { parseNewChat } from '~/server/chats/actions';
import { markCompletionViewed } from '~/server/notices/cleared';
import type { Application } from '~/server/runtime/application';

import { demoUntil } from '../idle';
import { TURRETS } from '../projects/project-looks';
import { callTool, reply, resultsIn, stageIn, textOf } from '../replies/replies';
import type { Asked, Message } from '../replies/replies';
import type { PlayCommand } from '../sealed';
import type { Story } from '../stories/story';

const WORKING_MS = 60 * 60_000;

const ASKED =
  'Get the enrichment center ready for the open day. Split it into runs so it all moves at once.';

const TITLE = 'Open day';
const STARTED = 'The owner started ';
const WAITING_TICKETS = new Set(['TEST-428', 'TEST-431']);

type Held = { at: string; say: string; command: string; output: string };

type Part = {
  title: string;
  brief: string;
  branch: string;
  model: string;
  project?: string;
  summary: string;
  held?: Held;
  question?: string;
};

const OPEN_DAY_PARTS: Part[] = [
  {
    title: 'Signs for visitors',
    brief: 'Put a sign on every chamber card that says if visitors may go in.',
    branch: 'visitor-signs',
    model: 'anthropic/claude-sonnet-5-6:medium',
    summary: 'Every chamber card now says if visitors may go in.',
  },
  {
    title: 'Book a tour',
    brief: 'Let visitors pick a time and book a tour of the chambers.',
    branch: 'book-a-tour',
    model: 'anthropic/claude-opus-5-6:high',
    summary: 'Visitors can book a tour.',
    held: {
      at: 'implement',
      say: 'Trying the form at every size.',
      command: 'bun run tour --every-size',
      output: 'Checking 320px\nChecking 768px\n',
    },
  },
  {
    title: 'Map for phones',
    brief: 'Show visitors a map of the open chambers that works on a phone.',
    branch: 'visitor-map',
    model: 'openai-codex/gpt-6.3-astra:medium',
    summary: 'The map works on a phone.',
    held: {
      at: 'validate',
      say: 'Running the map tests.',
      command: 'bun test src/map.test.ts',
      output: 'src/map.test.ts:\n(pass) shows only open chambers\n',
    },
  },
  {
    title: 'Friendlier turrets',
    brief: 'Have the turrets greet visitors before they say anything else.',
    branch: 'friendlier-turrets',
    model: 'openai-codex/gpt-6.3-astra:high',
    project: TURRETS,
    summary: 'The turrets greet visitors first.',
    question: 'Should the turrets also say goodbye, or only hello?',
  },
  {
    title: 'Cake for everyone',
    brief: 'Work out how many cakes the open day needs and add them to the board.',
    branch: 'cake-for-everyone',
    model: 'anthropic/claude-opus-5-6:medium',
    summary: 'The board counts the cakes.',
    held: {
      at: 'implement',
      say: 'Counting the visitors first.',
      command: 'bun run visitors --count',
      output: 'Reading 48 bookings\n',
    },
  },
];

const askOwner = (question: string) =>
  callTool(question, 'ask', { question, options: [{ label: 'Only hello' }, { label: 'Both' }] });

const NEWS = 'The run "';

const newsReply = (messages: Message[], said: string) => {
  const waiting = OPEN_DAY_PARTS.find(({ question }) => question);
  const asks = (message: Message) => textOf(message).includes('It asks: ');
  const asked = messages.findIndex((message) => message.role === 'user' && asks(message));
  const since = asked < 0 ? [] : messages.slice(asked);

  const answer = since.find(
    (message) => message.role === 'user' && !textOf(message).startsWith(NEWS),
  );

  if (waiting?.question && asked >= 0 && !answer) return askOwner(waiting.question);

  if (waiting && said && !said.startsWith(NEWS)) {
    return callTool('Passing that on.', 'run', {
      action: 'message',
      run: waiting.title,
      message: said,
    });
  }

  return reply('The others are still working.');
};

const splitReply = (repository: string, { messages, results }: Asked) => {
  const last = messages.at(-1);
  const said = last?.role === 'user' ? textOf(last) : '';

  if (said.startsWith(STARTED)) return reply('All five are working.');

  const steps = [
    callTool('This splits well, so I am lining up runs.', 'tool_search', { query: 'runs' }),
    callTool('Five parts can go at the same time, each on its own branch.', 'run', {
      action: 'start',
      parts: OPEN_DAY_PARTS.map(({ title, brief, model, project }) => ({
        title,
        brief,
        model,
        project: project ? join(dirname(repository), project) : repository,
        stopsAfter: 'validate',
      })),
    }),
  ];

  return steps[results] ?? newsReply(messages, said);
};

const finish = (stage: string, summary: string) =>
  callTool(summary, 'stage', {
    action: 'finish',
    stage,
    outcome: 'completed',
    summary,
    ...(stage === 'research' ? { skipStages: ['reproduce'] } : {}),
  });

const partReply = ({ branch, summary, held, question }: Part, messages: Message[]) => {
  const start = messages.findLastIndex((message) => stageIn(message));
  const stage = (messages[start] && stageIn(messages[start])) ?? 'research';

  const steps = [
    ...(stage === 'implement'
      ? [callTool('Creating the worktree.', 'prepare_workspace', { branch, services: [] })]
      : []),
    ...(stage === 'implement' && question ? [askOwner(question)] : []),
    ...(stage === held?.at ? [callTool(held.say, 'bash', { command: held.command })] : []),
  ];

  return steps[resultsIn(messages.slice(start + 1))] ?? finish(stage, summary);
};

const play: PlayCommand = (command) => {
  const held = OPEN_DAY_PARTS.find((part) => part.held?.command === command)?.held;

  return held && { output: held.output, done: Bun.sleep(WORKING_MS) };
};

const readAnswers = async (app: Application) => {
  const { tickets, chats = [] } = await app.dashboard();

  for (const { key, completion, unseenCompletion } of [...tickets, ...chats]) {
    if (unseenCompletion && completion) {
      await markCompletionViewed(app.notices, { key, completion: completion.id });
    }
  }
};

const startRuns = async (app: Application, repository: string) => {
  await readAnswers(app);

  const { key } = await app.chats.createChat(
    parseNewChat({ content: ASKED, folder: repository, mode: 'folder' }),
  );

  const split = async () => (await app.conversations.snapshot(key)).split;

  await app.conversations.rename(key, TITLE);
  await demoUntil(app, async () => Boolean((await split())?.proposal));
  await app.split.startSplit(key, (await split())?.proposal?.lines);
  await demoUntil(app, async () => {
    const states = (await split())?.runs.map(({ state }) => state) ?? [];

    return states.includes('handed-back') && states.includes('waiting');
  });
  await demoUntil(app, async () =>
    Boolean((await app.conversations.snapshot(key)).ticket.question),
  );
};

export const openDayStory = (repository: string) =>
  ({
    play: () => play,
    reply: (asked) => {
      const [first = ''] = asked.owner;

      if (first === ASKED) return splitReply(repository, asked);

      const part = OPEN_DAY_PARTS.find(({ brief }) => first.includes(brief));

      return part && partReply(part, asked.messages);
    },
    runs: (key) => !WAITING_TICKETS.has(key),
    settle: startRuns,
  }) satisfies Story;
