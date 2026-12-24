import { typingTime } from '../motion/typed';

export const PAGES = ['ticket', 'chat', 'pull request'] as const;

export type Page = (typeof PAGES)[number];

export const TASK = 'Make the chamber board readable on phones';
export const TYPE_AT = 0.3;
const HOP = 0.8;
const START_AT = TYPE_AT + typingTime(TASK) + 0.9;
const STAY = 3.5;

interface Stop {
  at: number;
  page: Page;
  told: string;
}

const FIRST: Stop = { at: 0, page: 'ticket', told: 'It starts as a ticket on your board.' };

const STOPS: readonly Stop[] = [
  FIRST,
  { at: START_AT, page: 'chat', told: 'Start it, and the chat keeps the ticket at the top.' },
  {
    at: START_AT + STAY,
    page: 'pull request',
    told: 'The pull request it opens is linked to both.',
  },
  {
    at: START_AT + STAY * 2,
    page: 'ticket',
    told: 'The ticket lists the pull request and the chat.',
  },
  { at: START_AT + STAY * 3, page: 'chat', told: 'So the next one is always a click away.' },
];

export const LINKED_REST = START_AT + STAY * 3 + HOP;
export const LINKED_LOOP = Math.ceil(START_AT + STAY * 4 + 0.5);

const share = (since: number) => Math.min(1, Math.max(0, since / HOP));

const openedAt = (page: Page, t: number) => {
  const first = STOPS.find((stop) => stop.page === page) ?? FIRST;

  return first === FIRST ? 1 : share(t - first.at);
};

export const linkedAt = (t: number) => {
  const index = STOPS.findLastIndex(({ at }) => t >= at);
  const { at, page, told } = STOPS[index] ?? FIRST;
  const from = STOPS[index - 1]?.page;

  return {
    on: page,
    told,
    hop: from && t < at + HOP ? { from, to: page, share: share(t - at) } : undefined,
    opened: { chat: openedAt('chat', t), 'pull request': openedAt('pull request', t) },
  };
};
