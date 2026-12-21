import type { AdfNode } from '~/server/jira/adf';

export const LARGE_TICKET_KEY = 'LAB-460';

const text = (value: string, marks?: AdfNode['marks']): AdfNode => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});

const code = (value: string) => text(value, [{ type: 'code' }]);

const strong = (value: string) => text(value, [{ type: 'strong' }]);

const paragraph = (...content: (string | AdfNode)[]): AdfNode => ({
  type: 'paragraph',
  content: content.map((part) => (typeof part === 'string' ? text(part) : part)),
});

const items = (...lines: (string | AdfNode)[][]) =>
  lines.map((parts) => ({ type: 'listItem', content: [paragraph(...parts)] }));

const bullets = (...lines: (string | AdfNode)[][]): AdfNode => ({
  type: 'bulletList',
  content: items(...lines),
});

const steps = (...lines: (string | AdfNode)[][]): AdfNode => ({
  type: 'orderedList',
  attrs: { order: 1 },
  content: items(...lines),
});

const cell = (type: 'tableHeader' | 'tableCell', value: string): AdfNode => ({
  type,
  attrs: {},
  content: [paragraph(value)],
});

const table = (headers: string[], rows: string[][]): AdfNode => ({
  type: 'table',
  attrs: { isNumberColumnEnabled: false, layout: 'default' },
  content: [
    { type: 'tableRow', content: headers.map((header) => cell('tableHeader', header)) },
    ...rows.map((row) => ({
      type: 'tableRow',
      content: row.map((value) => cell('tableCell', value)),
    })),
  ],
});

const TRIAL_HEADERS = [
  'Trial',
  'Chamber setup',
  'Cubes (start to end)',
  'Subjects waiting',
  'Slowest door p95',
  'Longest test',
  'Restarts',
  'Verdict',
];

const SETUPS = ['standard layout', 'A: wider doors', 'B: extra lifts', 'C: slower lasers'];

// The same rows from the same seed every time, so runs of the bench compare like with like.
const trialRows = (count: number, seed: number) =>
  Array.from({ length: count }, (_, index) => {
    const n = (index + 1) * 7919 + seed * 104_729;
    const from = 2 + (n % 5);

    return [
      `t${(n % 46_656).toString(36).padStart(3, '0')}`,
      SETUPS[n % SETUPS.length] ?? '',
      `${from} to ${from + (n % 6)}`,
      String(n % 40),
      n % 5 ? `${(n % 900) + 40} ms` : 'none',
      `${(n % 50) + 10} min`,
      String(n % 4),
      n % 3 ? 'passed' : 'needs a second look at the lift timings',
    ];
  });

const STAGE_HEADERS = ['Stage', 'Typical', 'Slowest'];

const STAGES = [
  ['whole test', '24 min', '41 min'],
  ['briefing', '3 min', '6 min'],
  ['first puzzle', '8 min', '15 min'],
  ['cake reward', '1 min', '2 min'],
  ['exit and cleanup', '2 min / 1 min', '5 min / 3 min'],
];

const status = (value: string, color: string): AdfNode => ({
  type: 'status',
  attrs: { text: value, color, localId: `status-${value.toLowerCase()}` },
});

const doc = (...content: AdfNode[]): AdfNode & { version: number } => ({
  type: 'doc',
  version: 1,
  content,
});

const point = (lead: string, rest: string): (string | AdfNode)[] => [strong(lead), ` ${rest}`];

export const LARGE_TICKET_DESCRIPTION = doc(
  paragraph(strong('Background:')),
  paragraph(
    'The chamber schedule ran long on most evenings this month. The overrun shows up in ',
    code('chamber_queue'),
    ' and in the ',
    code('/schedule'),
    ' page, which test subjects watch while they wait.',
  ),
  paragraph('Status: ', status('IN PROGRESS', 'blue'), ' Owner: ', {
    type: 'mention',
    attrs: { id: 'demo-cave', text: '@Cave Lindqvist' },
  }),
  bullets(
    point('Subjects arrive on time.', 'The waiting room fills before the first chamber opens.'),
    point(
      'Lifts are the bottleneck.',
      'Two lifts serve six chambers, so subjects queue between tests.',
    ),
    point(
      'Lasers are not the problem.',
      'Their timing matches the plan on every evening we checked.',
    ),
    point('Out of scope:', 'the cake recipe, which the kitchen owns.'),
  ),
  paragraph(strong('Done when:')),
  steps(
    ['Every evening ends within ten minutes of the plan.'],
    ['The schedule page shows each queue as it grows, not after.'],
    ['Each trial records its setup, its cubes and its verdict.'],
  ),
  table(TRIAL_HEADERS, trialRows(12, 1)),
  {
    type: 'panel',
    attrs: { panelType: 'info' },
    content: [paragraph('All trials used the same subjects.')],
  },
  {
    type: 'codeBlock',
    attrs: { language: 'yaml' },
    content: [
      text('chambers:\n  lifts: 3\n  door_width: wide\n  laser_speed: slow\n  cake: on_completion'),
    ],
  },
  {
    type: 'expand',
    attrs: { title: 'Stage times across all trials' },
    content: [table(STAGE_HEADERS, STAGES)],
  },
  {
    type: 'taskList',
    attrs: { localId: 'tasks' },
    content: [
      {
        type: 'taskItem',
        attrs: { localId: 'one', state: 'DONE' },
        content: [text('Add the third lift')],
      },
      {
        type: 'taskItem',
        attrs: { localId: 'two', state: 'TODO' },
        content: [text('Repeat the trials')],
      },
    ],
  },
);

const comment = (title: string, seed: number, rows: number): AdfNode =>
  doc(
    paragraph(strong(title)),
    paragraph(
      strong('How:'),
      ' each trial reset the chambers first and used the same group of subjects, alternating setups so the time of evening favours none of them.',
    ),
    table(TRIAL_HEADERS, trialRows(rows, seed)),
    paragraph(strong('What we saw:')),
    bullets(
      point('Wider doors helped least.', 'Subjects still waited for a lift.'),
      point('Extra lifts helped most.', 'The queue between chambers mostly went away.'),
      point('Slower lasers changed nothing,', 'as expected.'),
    ),
    table(STAGE_HEADERS, STAGES),
    paragraph(
      strong('Next:'),
      ' keep the extra lifts for another week of evenings, then compare the schedule page with this one.',
    ),
  );

export const LARGE_TICKET_COMMENTS = [
  { id: '11', author: 'doug', hours: 50, body: comment('First trials, two of each setup', 2, 14) },
  {
    id: '12',
    author: 'cave',
    hours: 30,
    body: comment('Second round, with the lift counts', 3, 18),
  },
  { id: '13', author: 'doug', hours: 14, body: comment('Third round, longer evenings', 4, 22) },
  { id: '14', author: 'cave', hours: 3, body: comment('Wrapping up the trials', 5, 16) },
] as const;
