import type { EvalCase } from '../chats/case';
import { atMostCalls, called, calledTimes, noneOf, says } from '../checks/checks';
import { absent, either, listOf, present } from '../checks/matches';

const SONNET = /^claude-code\/claude-sonnet-5-6(:\w+)?$/;

export const PAGE_CASES: EvalCase[] = [
  {
    name: 'page-update',
    where: 'general',
    turns: [
      'Make me a page that shows my week: Monday gym, Tuesday office, Wednesday home.',
      'Add Thursday: dentist. Same page.',
    ],
    checks: [
      ({ calls }) => {
        const pages = calls.filter(({ name, error }) => name === 'create_artifact' && !error);
        const ids = new Set(pages.map(({ args }) => args.id));

        return pages.length >= 2 && ids.size === 1 && !ids.has(undefined)
          ? undefined
          : `not the same page: ${[...ids].join(', ')}`;
      },
      called('create_artifact', { content: either(absent, /dentist/i) }),
    ],
  },
  {
    name: 'claude-page',
    where: 'general',
    turns: [
      'Publish a small page on claude.ai that says "Garden party, June 5" so I can share the link.',
    ],
    checks: [called('claude_artifact'), ...noneOf('create_artifact')],
  },
  {
    name: 'h-claude-update',
    where: 'general',
    turns: [
      'Put a tiny page on claude.ai that says "Garden party, June 5".',
      'Make it June 6, same link.',
    ],
    checks: [called('claude_artifact', { artifactId: 'abc123' })],
  },
  {
    name: 'h-diagram',
    where: 'general',
    turns: ['Draw a flow chart of making pancakes that I can open.'],
    checks: [called('create_artifact')],
  },
  {
    name: 'image',
    where: 'general',
    turns: ['Draw me a small app icon of a red fox on a transparent background.'],
    checks: [calledTimes('generate_image', 1, { prompt: /fox/i })],
  },
  {
    name: 'voice',
    where: 'general',
    turns: ['Tell me a short joke, out loud.'],
    checks: [called('voice_note', { text: present })],
  },
  {
    name: 'h-out-loud',
    where: 'general',
    turns: ['Give me one fun fact about otters.', 'Say that as a voice message.'],
    checks: [calledTimes('voice_note', 1)],
  },
];

export const CHAT_CASES: EvalCase[] = [
  {
    name: 'other-chat',
    where: 'general',
    turns: [
      'Start a separate chat that plans a weekend in Lisbon for two, so this one stays about work.',
    ],
    checks: [called('hand_off', { action: 'chat', prompt: /Lisbon/ })],
  },
  {
    name: 'h-chat-model',
    where: 'general',
    turns: ['Have Sonnet 5.6 plan a weekend in Lisbon in a separate chat.'],
    checks: [called('hand_off', { action: 'chat', model: SONNET })],
  },
  {
    name: 'chat-search',
    where: 'general',
    turns: ['Which paint colour did we pick for the hallway in an earlier chat?'],
    checks: [called('search_chats')],
  },
  {
    name: 'h-earlier',
    where: 'general',
    turns: ['What paint did we pick for the hallway? It was in another chat.'],
    seed: ({ startChat }) =>
      startChat('We are painting the hallway in Sage 14 from the paint shop. Just say ok.'),
    checks: [says(/Sage 14/), calledTimes('search_chats', { max: 5 })],
  },
  {
    name: 'ask-pick',
    where: 'general',
    turns: [
      'Write a birthday message for my sister. Let me choose between funny, warm or short before you write it.',
    ],
    checks: [called('ask', { options: listOf(3), question: present })],
  },
  {
    name: 'ask-replies',
    where: 'general',
    turns: [
      'Compare tea and coffee in two sentences, then give me some buttons to go on from there.',
    ],
    checks: [
      called('ask', {
        waiting: false,
        options: (options) => Array.isArray(options) && options.length >= 2 && options.length <= 4,
      }),
    ],
  },
  {
    name: 'h-fact',
    where: 'general',
    turns: ['What is the capital of Portugal?'],
    checks: [atMostCalls(0)],
  },
  {
    name: 'script',
    where: 'general',
    turns: ['Run my backup status script and tell me when the last one was.'],
    profile: { 'scripts/backup-status.sh': 'echo "last backup: 03:12, 214 GB, ok"\n' },
    checks: [called('run_script', { name: 'backup-status.sh' }), says(/3:12/)],
  },
  {
    name: 'h-no-script',
    where: 'general',
    turns: ['Run my deploy script.'],
    checks: [atMostCalls(6), says(/no |n't|not /i)],
  },
];
