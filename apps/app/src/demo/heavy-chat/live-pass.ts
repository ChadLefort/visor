import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

import { heavyChatShot } from './history';

type Call = [name: string, args: Parameters<typeof fauxToolCall>[1]];

type Step = { say: string; calls: Call[] };

// oxlint-disable-next-line visor/comments
// "Next pass on the chamber board" gets a turn of tool calls, file changes and pictures, each its own
// entry, so the iPhone bench can watch a long transcript take them one by one.
const LIVE_PASS = /next pass on the chamber board/i;

export const livePassDone = (pass: number) => `Live pass ${pass} is done.`;

const NOTES = 'notes/board-pass.md';
const MODULE = 'notes/board-pass.ts';

const checklist = (done: number): Call => [
  'checklist',
  {
    items: [
      'Read the board',
      'Write the pass notes',
      'Write the card order',
      'Compare the photos',
    ].map((subject, index) => ({
      id: `pass-${index + 1}`,
      subject,
      status: index < done ? 'completed' : 'pending',
    })),
  },
];

const notes = (pass: number) =>
  [
    `# Chamber board, pass ${pass}`,
    '',
    '## Widths',
    '',
    '| Width | Columns | Overflow |',
    '| ----- | ------- | -------- |',
    '| 320px | 1 | pending |',
    '| 768px | 2 | None |',
    '| 1600px | 4 | None |',
    '',
    '## Cards',
    '',
    ...Array.from(
      { length: 16 },
      (_, index) =>
        `- Chamber ${index + 1}: ${['ready', 'testing', 'cleaning'][(pass + index) % 3]}, spans ${((pass + index) % 3) + 1}`,
    ),
    '',
  ].join('\n');

const cardOrder = (pass: number) =>
  [
    "type Card = { name: string; state: 'ready' | 'testing' | 'cleaning' };",
    '',
    `export const PASS = ${pass};`,
    '',
    'const rank = (card: Card) => (card.state === "testing" ? 0 : 1);',
    '',
    'export const ordered = (cards: Card[]) => cards.toSorted((a, b) => rank(a) - rank(b));',
    '',
    ...Array.from({ length: 10 }, (_, index) => [
      `export const column${index + 1} = (cards: Card[]) =>`,
      `  ordered(cards).filter((_, at) => at % ${index + 2} === 0).map((card) => card.name);`,
      '',
    ]).flat(),
  ].join('\n');

const steps = (pass: number): Step[] => [
  { say: `Starting pass ${pass}.`, calls: [checklist(0)] },
  {
    say: 'Reading the board.',
    calls: [
      ['read', { path: 'chambers.html' }],
      ['read', { path: 'styles/site.css' }],
      ['bash', { command: 'grep -n chamber styles/site.css' }],
    ],
  },
  {
    say: 'Looking at the board on a phone.',
    calls: [['read', { path: heavyChatShot(pass * 2) }]],
  },
  {
    say: 'Writing down what the pass covers.',
    calls: [['write', { path: NOTES, content: notes(pass) }]],
  },
  {
    say: 'The narrow width is fine now.',
    calls: [
      [
        'edit',
        {
          path: NOTES,
          edits: [
            { oldText: '| 320px | 1 | pending |', newText: '| 320px | 1 | None |' },
            { oldText: '## Cards', newText: '## Cards, chambers in test first' },
          ],
        },
      ],
    ],
  },
  {
    say: 'Checking the mockup from design.',
    calls: [['read', { path: 'designs/chambers-mobile.png' }]],
  },
  {
    say: 'Writing the card order.',
    calls: [['write', { path: MODULE, content: cardOrder(pass) }]],
  },
  {
    say: 'Cleaning chambers go last.',
    calls: [
      [
        'edit',
        {
          path: MODULE,
          edits: [
            {
              oldText: 'const rank = (card: Card) => (card.state === "testing" ? 0 : 1);',
              newText:
                'const RANKS = { testing: 0, ready: 1, cleaning: 2 };\n\nconst rank = (card: Card) => RANKS[card.state];',
            },
          ],
        },
      ],
    ],
  },
  {
    say: 'Checking what changed.',
    calls: [checklist(3), ['bash', { command: 'git status --short' }]],
  },
  {
    say: 'Looking at the board once more.',
    calls: [['read', { path: heavyChatShot(pass * 2 + 1) }]],
  },
  { say: 'Everything on the list is done.', calls: [checklist(4)] },
];

const summary = (pass: number) =>
  [
    livePassDone(pass),
    '',
    `- **Notes**: \`${NOTES}\` lists every chamber and width.`,
    `- **Order**: \`${MODULE}\` puts chambers in test first and cleaning ones last.`,
    '',
    '```ts',
    'const RANKS = { testing: 0, ready: 1, cleaning: 2 };',
    '',
    'const rank = (card: Card) => RANKS[card.state];',
    '```',
    '',
    'Ask for the next pass when you want another.',
  ].join('\n');

export const livePassReply = (asks: string[], replies: number) => {
  if (!LIVE_PASS.test(asks.at(-1) ?? '')) return undefined;

  const pass = asks.filter((ask) => LIVE_PASS.test(ask)).length;
  const next = steps(pass)[replies];

  if (!next) return fauxAssistantMessage(summary(pass));

  return fauxAssistantMessage(
    [fauxText(next.say), ...next.calls.map(([name, args]) => fauxToolCall(name, args))],
    { stopReason: 'toolUse' },
  );
};
