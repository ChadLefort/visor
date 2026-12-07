import { join } from 'node:path';

import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

import type { Application } from '~/server/runtime/application';

import { demoTurns, result, screenshot, seedChatHistory } from '../long-chat';
import type { DemoMessage } from '../long-chat';

export const HEAVY_CHAT_TITLE = 'Rebuild the chamber board with me';

export const HEAVY_CHAT_ROUNDS = 60;

export const heavyChatReply = (round: number) => `Round ${round} of the chamber board is in.`;

const PHOTO = join(import.meta.dir, '../assets/phone-chambers.jpg');

const LIVE_SHOTS = 12;

export const heavyChatShot = (shot: number) => `designs/board-shots/${shot % LIVE_SHOTS}.png`;

// oxlint-disable-next-line visor/comments
// The phone keeps a decoded picture by its length and last bytes, so each copy carries a JPEG
// comment segment of its own length, after the JFIF header, and is decoded again.
const photoData = (photo: Uint8Array, copy: number) => {
  const header =
    photo[2] === 0xff && photo[3] === 0xe0 ? 4 + ((photo[4] ?? 0) << 8) + (photo[5] ?? 0) : 2;

  const length = copy * 3 + 2;

  return Buffer.concat([
    photo.subarray(0, header),
    Uint8Array.from([0xff, 0xfe, length >> 8, length & 0xff]),
    new Uint8Array(copy * 3).fill(0x20),
    photo.subarray(header),
  ]).toString('base64');
};

const STYLES = 'styles/site.css';
const PAGE = 'chambers.html';
const moduleOf = (round: number) => `src/board/round-${round}.ts`;

const styles = (round: number) =>
  Array.from({ length: 14 }, (_, index) => {
    const chamber = round + index;

    return `${index * 4 + 1}\t.chamber-${chamber} {\n${index * 4 + 2}\t  grid-column: span ${(chamber % 3) + 1};\n${index * 4 + 3}\t  min-height: ${120 + (chamber % 5) * 24}px;\n${index * 4 + 4}\t}`;
  }).join('\n');

const page = (round: number) =>
  Array.from(
    { length: 30 },
    (_, index) =>
      `${index + 1}\t    <article class="chamber chamber-${round + index}" data-state="${['ready', 'testing', 'cleaning'][(round + index) % 3]}"><h2>Chamber ${round + index}</h2></article>`,
  ).join('\n');

const matches = (round: number) =>
  Array.from(
    { length: 12 },
    (_, index) =>
      `${index % 2 ? PAGE : STYLES}:${index * 7 + 3}: chamber-${round + index} ${index % 2 ? 'data-state' : 'grid-column'}`,
  ).join('\n');

const moduleLines = (round: number) => [
  "import { chambers } from './chambers';",
  '',
  `export type Round${round}Card = { name: string; state: 'ready' | 'testing' | 'cleaning'; span: number };`,
  '',
  `const SPAN_${round} = ${(round % 3) + 1};`,
  '',
  `export const round${round}Cards = (): Round${round}Card[] =>`,
  '  chambers',
  `    .filter((chamber) => chamber.number % ${(round % 4) + 2} === 0)`,
  '    .map((chamber) => ({',
  '      name: `Chamber ${chamber.number}`,',
  '      state: chamber.state,',
  `      span: chamber.state === 'testing' ? SPAN_${round} + 1 : SPAN_${round},`,
  '    }));',
  '',
  ...Array.from({ length: 8 }, (_, index) => [
    `export const row${index + 1}Of${round} = (cards: Round${round}Card[]) =>`,
    `  cards.filter((card) => card.span === ${(index % 3) + 1}).map((card) => card.name);`,
    '',
  ]).flat(),
  `export const round${round}Summary = (cards: Round${round}Card[]) =>`,
  "  cards.map((card) => `${card.name}: ${card.state}`).join('\\n');",
  '',
];

// oxlint-disable-next-line visor/comments
// The edit tool's result carries a unified patch, which the transcript draws as the diff.
const patch = (round: number) => {
  const path = moduleOf(round - 1);
  const span = ((round - 1) % 3) + 1;

  return [
    `--- ${path}`,
    `+++ ${path}`,
    '@@ -3,5 +3,6 @@',
    ` export type Round${round - 1}Card = { name: string; state: 'ready' | 'testing' | 'cleaning'; span: number };`,
    ' ',
    `-const SPAN_${round - 1} = ${span};`,
    `+const SPAN_${round - 1} = ${span + 1};`,
    `+const TESTING_FIRST_${round - 1} = true;`,
    ' ',
    ` export const round${round - 1}Cards = (): Round${round - 1}Card[] =>`,
    '@@ -12,3 +13,3 @@',
    '       state: chamber.state,',
    `-      span: chamber.state === 'testing' ? SPAN_${round - 1} + 1 : SPAN_${round - 1},`,
    `+      span: chamber.state === 'testing' ? SPAN_${round - 1} * 2 : SPAN_${round - 1},`,
    '     }));',
    '',
  ].join('\n');
};

const testRun = (round: number) =>
  [
    'bun test v1.3.0',
    '',
    ...Array.from(
      { length: 48 },
      (_, index) =>
        `(pass) round ${round} > row ${index + 1} keeps chambers in test first [${((round * 7 + index * 3) % 40) / 10}ms]`,
    ),
    '',
    ' 48 pass',
    ' 0 fail',
    `Ran 48 tests across 1 file. [${120 + (round % 9) * 11}.00ms]`,
  ].join('\n');

const history = (round: number) =>
  [
    ...Array.from(
      { length: 24 },
      (_, index) =>
        ` src/board/round-${Math.max(round - index, 1)}.ts | ${(round + index) % 40} ${'+'.repeat((round + index) % 12)}${'-'.repeat(index % 7)}`,
    ),
    ` 24 files changed, ${round * 3} insertions(+), ${round} deletions(-)`,
    ...Array.from(
      { length: 20 },
      (_, index) =>
        `${(0x9e_37_79_b1 * (round * 31 + index + 1)).toString(16).slice(0, 9)} Chamber ${Math.max(round - index, 1)}: keep cards readable on phones`,
    ),
  ].join('\n');

const script = (round: number) =>
  [
    "const { output } = await tools.bash({ command: 'ls src/board' });",
    String.raw`const files = output.trim().split('\n');`,
    `const widest = files.filter((file) => file.includes('${round % 10}'));`,
    '',
    'console.log(`${files.length} modules, ${widest.length} to check`);',
  ].join('\n');

const reply = (round: number, mockup: string) =>
  [
    heavyChatReply(round),
    '',
    `## What changed in round ${round}`,
    '',
    `- **Grid**: chamber ${round} spans ${(round % 3) + 1} columns, and chambers in test come first.`,
    `- **Cards**: ${(round % 4) + 2} of them moved up a row on phones.`,
    `  - The widest is now ${240 + (round % 6) * 20}px.`,
    `- **Tests**: 48 pass for \`${moduleOf(round)}\`.`,
    '',
    '```css',
    ...Array.from({ length: 6 }, (_, index) => [
      `.chamber-${round + index} {`,
      `  grid-column: span ${((round + index) % 3) + 1};`,
      `  min-height: ${120 + ((round + index) % 5) * 24}px;`,
      '}',
      '',
    ]).flat(),
    '```',
    ...(round % 3 === 0
      ? [
          '',
          '| Width | Columns | Overflow |',
          '| ----- | ------- | -------- |',
          `| 320px | 1 | ${round % 2 ? 'None' : '8px'} |`,
          '| 768px | 2 | None |',
          '| 1600px | 4 | None |',
        ]
      : []),
    ...(round % 4 === 0 ? ['', `![Chamber board on a phone](${mockup})`] : []),
    '',
    round % 2
      ? 'Send a photo of the board on your phone and I will compare it.'
      : 'Your photo matches what I see, apart from the last row.',
  ].join('\n');

type Round = { round: number; at: number; photo: Uint8Array };

const ask = ({ round, at, photo }: Round): DemoMessage => {
  const text =
    round % 2
      ? `Next, chamber ${round}. Keep the cards readable on phones.`
      : `Here is chamber ${round} on my phone. What is off in the last row?`;

  if (round % 2) return { role: 'user', content: text, timestamp: at };

  return {
    role: 'user',
    content: [
      { type: 'text', text },
      { type: 'image', data: photoData(photo, round), mimeType: 'image/jpeg' },
      ...(round % 6 === 0
        ? [{ type: 'image' as const, data: screenshot(200 + round * 8), mimeType: 'image/png' }]
        : []),
    ],
    timestamp: at,
  };
};

const lookAround = ({ round, at }: Round): DemoMessage[] => {
  const id = (name: string) => `board-${round}-${name}`;

  return [
    fauxAssistantMessage(
      [
        fauxText(`Reading the board for chamber ${round}.`),
        fauxToolCall('read', { path: STYLES }, { id: id('styles') }),
        fauxToolCall('read', { path: PAGE }, { id: id('page') }),
        fauxToolCall('grep', { pattern: `chamber-${round}`, path: '.' }, { id: id('grep') }),
      ],
      { stopReason: 'toolUse', timestamp: at + 1000 },
    ),
    result(id('styles'), 'read', [{ type: 'text', text: styles(round) }], at + 2000),
    result(id('page'), 'read', [{ type: 'text', text: page(round) }], at + 2000),
    result(id('grep'), 'grep', [{ type: 'text', text: matches(round) }], at + 2000),
  ];
};

const change = ({ round, at }: Round): DemoMessage[] => {
  const id = `board-${round}-change`;

  if (round % 2) {
    const path = moduleOf(round);
    const content = moduleLines(round).join('\n');

    return [
      fauxAssistantMessage(
        [
          fauxText(`Writing the cards for chamber ${round}.`),
          fauxToolCall('write', { path, content }, { id }),
        ],
        { stopReason: 'toolUse', timestamp: at + 3000 },
      ),
      result(
        id,
        'write',
        [{ type: 'text', text: `Wrote ${content.length} bytes to ${path}.` }],
        at + 3500,
      ),
    ];
  }

  const path = moduleOf(round - 1);
  const span = ((round - 1) % 3) + 1;

  const edits = [
    {
      oldText: `const SPAN_${round - 1} = ${span};`,
      newText: `const SPAN_${round - 1} = ${span + 1};\nconst TESTING_FIRST_${round - 1} = true;`,
    },
    {
      oldText: `SPAN_${round - 1} + 1 : SPAN_${round - 1}`,
      newText: `SPAN_${round - 1} * 2 : SPAN_${round - 1}`,
    },
  ];

  return [
    fauxAssistantMessage(
      [
        fauxText('Putting chambers in test first, as your photo shows.'),
        fauxToolCall('edit', { path, edits }, { id }),
      ],
      { stopReason: 'toolUse', timestamp: at + 3000 },
    ),
    result(id, 'edit', [{ type: 'text', text: `Edited ${path}.` }], at + 3500, {
      patch: patch(round),
      firstChangedLine: 5,
    }),
  ];
};

const check = ({ round, at }: Round): DemoMessage[] => {
  const id = (name: string) => `board-${round}-${name}`;

  return [
    fauxAssistantMessage(
      [
        fauxText('Running the tests.'),
        fauxToolCall('bash', { command: 'bun test src/board 2>&1 | tail -54' }, { id: id('test') }),
      ],
      { stopReason: 'toolUse', timestamp: at + 4000 },
    ),
    result(id('test'), 'bash', [{ type: 'text', text: testRun(round) }], at + 5000),
    fauxAssistantMessage(
      [
        fauxToolCall(
          'bash',
          { command: 'git diff --stat main && git log --oneline -20' },
          { id: id('history') },
        ),
      ],
      { stopReason: 'toolUse', timestamp: at + 5200 },
    ),
    result(id('history'), 'bash', [{ type: 'text', text: history(round) }], at + 5500),
    ...(round % 3 === 0
      ? [
          fauxAssistantMessage(
            [
              fauxText('Counting the modules with a script.'),
              fauxToolCall('codemode', { code: script(round) }, { id: id('script') }),
            ],
            { stopReason: 'toolUse', timestamp: at + 5600 },
          ),
          result(
            id('script'),
            'codemode',
            [{ type: 'text', text: `${round} modules, ${Math.ceil(round / 10)} to check` }],
            at + 5800,
          ),
        ]
      : []),
  ];
};

const pictures = ({ round, at, photo }: Round): DemoMessage[] => {
  const id = (name: string) => `board-${round}-${name}`;

  return [
    fauxAssistantMessage(
      [
        fauxText('Checking the board at phone width.'),
        fauxToolCall(
          'screen',
          { action: 'screenshot', screen: 'chamber-board' },
          { id: id('screen') },
        ),
      ],
      { stopReason: 'toolUse', timestamp: at + 6000 },
    ),
    result(
      id('screen'),
      'screen',
      [
        {
          type: 'image',
          data: photoData(photo, HEAVY_CHAT_ROUNDS * 2 + round),
          mimeType: 'image/jpeg',
        },
      ],
      at + 6500,
    ),
    ...(round % 4 === 0
      ? [
          fauxAssistantMessage(
            [
              fauxText('Looking at the photo design sent.'),
              fauxToolCall('read', { path: 'designs/phone-chambers.jpg' }, { id: id('photo') }),
            ],
            { stopReason: 'toolUse', timestamp: at + 7000 },
          ),
          result(
            id('photo'),
            'read',
            [
              {
                type: 'image',
                data: photoData(photo, HEAVY_CHAT_ROUNDS + round),
                mimeType: 'image/jpeg',
              },
            ],
            at + 7500,
          ),
        ]
      : []),
  ];
};

const research = ({ round, at }: Round): DemoMessage[] => {
  if (round % 5) return [];

  const id = (name: string) => `board-${round}-${name}`;
  const url = 'https://aperture.example/handbook/chamber-cards';

  const items = ['Read the board', 'Change the cards', 'Run the tests', 'Compare the photo'].map(
    (subject, index) => ({ id: `step-${index + 1}`, subject, status: 'completed' }),
  );

  return [
    fauxAssistantMessage(
      [
        fauxText('Checking how the handbook stacks cards.'),
        fauxToolCall(
          'web_search',
          { query: `chamber card grid ${round} columns` },
          { id: id('search') },
        ),
        fauxToolCall('web_fetch', { url }, { id: id('fetch') }),
      ],
      { stopReason: 'toolUse', timestamp: at + 8000 },
    ),
    result(
      id('search'),
      'web_search',
      [{ type: 'text', text: `1. Chamber cards (${url})\n2. Grid spans on phones (${url}#spans)` }],
      at + 8500,
    ),
    result(
      id('fetch'),
      'web_fetch',
      [
        {
          type: 'text',
          text: '# Chamber cards\n\nStack cards in one column below 720px. Chambers in test come first.',
        },
      ],
      at + 8500,
    ),
    fauxAssistantMessage(
      [
        fauxText('Everything on the list is done.'),
        fauxToolCall('checklist', { items }, { id: id('list') }),
      ],
      { stopReason: 'toolUse', timestamp: at + 9000 },
    ),
    result(id('list'), 'checklist', [{ type: 'text', text: 'Checklist updated.' }], at + 9200),
  ];
};

const heavyChatMessages = (repository: string, photo: Uint8Array, started: number) =>
  Array.from({ length: HEAVY_CHAT_ROUNDS }, (_, index) => {
    const round: Round = { round: index + 1, at: started + (index + 1) * 60_000, photo };

    return [
      ask(round),
      ...lookAround(round),
      ...change(round),
      ...check(round),
      ...pictures(round),
      ...research(round),
      fauxAssistantMessage(reply(round.round, join(repository, 'designs/chambers-mobile.png')), {
        timestamp: round.at + 10_000,
      }),
    ];
  }).flat();

export const writeLiveShots = (repository: string) =>
  Promise.all(
    Array.from({ length: LIVE_SHOTS }, (_, shot) =>
      Bun.write(
        join(repository, heavyChatShot(shot)),
        Buffer.from(screenshot(300 + shot * 16), 'base64'),
      ),
    ),
  );

export const seedHeavyChat = async (app: Application, repository: string) => {
  await writeLiveShots(repository);

  return seedChatHistory(
    app,
    { content: HEAVY_CHAT_TITLE, folder: repository },
    demoTurns(
      heavyChatMessages(
        repository,
        await Bun.file(PHOTO).bytes(),
        Date.now() - HEAVY_CHAT_ROUNDS * 60_000,
      ),
    ),
  );
};
