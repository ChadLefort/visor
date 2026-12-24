import { callTool, reply } from '../replies/replies';
import type { ChatReply } from '../replies/replies';

const WATCH_CAKE = /^watch the cake/i;

export const watchesCake = ([first = '']: string[]) => WATCH_CAKE.test(first);

export const askHowLate = (say: string) =>
  callTool(say, 'ask', {
    question: 'How late can the cake be?',
    options: [{ label: '5 minutes' }, { label: '10 minutes' }],
  });

export const minutesIn = (answer: string) => /\d+/.exec(answer)?.[0] ?? '10';

export const lateFor = (minutes: string) =>
  `${minutes} minutes it is. After that, chamber 09 turns red.`;

export const cakeChatReply: ChatReply = ({ owner, results }) => {
  if (!watchesCake(owner)) return undefined;

  const [, answer] = owner;

  if (answer === undefined) return askHowLate('On it. One thing first.');

  const minutes = minutesIn(answer);

  if (results === 1) {
    return callTool(lateFor(minutes), 'write', {
      path: 'src/cake.ts',
      content: `export const CAKE_LATE_MINUTES = ${minutes};\n`,
    });
  }

  return reply('Done. Your phone buzzes if the cake is late.');
};
