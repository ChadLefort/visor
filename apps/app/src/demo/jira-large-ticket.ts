import type { AdfNode } from '~/server/jira/adf';

// A ticket shaped like a long performance investigation: tables wider than the page, long comments
// and most of the nodes Jira's editor makes. The bench scrolls it (`scroll jira ticket`).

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

const bullets = (...items: (string | AdfNode)[][]): AdfNode => ({
  type: 'bulletList',
  content: items.map((parts) => ({ type: 'listItem', content: [paragraph(...parts)] })),
});

const steps = (...items: (string | AdfNode)[][]): AdfNode => ({
  type: 'orderedList',
  attrs: { order: 1 },
  content: items.map((parts) => ({ type: 'listItem', content: [paragraph(...parts)] })),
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

const RUN_HEADERS = [
  'Run',
  'Setting',
  'Turrets (minute 10 → peak)',
  'Peak waiting',
  'Waiting-subject delay p95',
  'Chamber p95 max',
  'Cold starts',
  'Outcome',
];

const SETTINGS = ['baseline (0.6 / 0.7 / 4s)', 'A: spin-up 0.5', 'B: power 0.5', 'C: wait 1s'];

// The same rows from the same seed every time, so runs of the bench compare like with like.
const runRows = (count: number, seed: number) =>
  Array.from({ length: count }, (_, index) => {
    const n = (index + 1) * 7919 + seed * 104_729;
    const from = 4 + (n % 6);

    return [
      `r${(n % 46_656).toString(36).padStart(3, '0')}`,
      SETTINGS[n % SETTINGS.length] ?? '',
      `${from} → ${from + (n % 7)}`,
      `${((n % 517) / 10).toFixed(1)}%`,
      n % 5 ? `${(n % 4300) + 60} ms` : '–',
      `${(n % 2900) + 900} ms`,
      String(n % 9),
      n % 3 ? 'pass' : `chamber-other p95 ${((n % 40) / 10 + 1).toFixed(2)}s`,
    ];
  });

const PHASE_HEADERS = ['Phase', 'p50', 'p90'];

const PHASES = [
  ['ready (total)', '11.0 s', '16.0 s'],
  ['module loading', '5.5 s', '9.0 s'],
  ['reading settings', '2.5 s', '3.5 s'],
  ['logger start', '1.0 s', '2.0 s'],
  ['database connect / app create', '0.7 / 0.4 s', '1.0 / 0.6 s'],
];

const panel = (panelType: string, ...content: AdfNode[]): AdfNode => ({
  type: 'panel',
  attrs: { panelType },
  content,
});

const status = (value: string, color: string): AdfNode => ({
  type: 'status',
  attrs: { text: value, color, localId: `status-${value.toLowerCase()}` },
});

const doc = (...content: AdfNode[]): AdfNode & { version: number } => ({
  type: 'doc',
  version: 1,
  content,
});

const finding = (title: string, body: string): (string | AdfNode)[] => [strong(title), ` ${body}`];

export const LARGE_TICKET_DESCRIPTION = doc(
  paragraph(strong('Context:')),
  paragraph(
    'The nightly chamber run (weekdays 21:00) failed 3 of the last 8 nightly runs. Every failure crosses the same thresholds: ',
    code('chamber-other p95 > 2s'),
    ', ',
    code('/status p95 > 500 ms'),
    ' and ',
    code('dropped_subjects > 100'),
    '.',
  ),
  paragraph('Status: ', status('IN PROGRESS', 'blue'), ' Owner: ', {
    type: 'mention',
    attrs: { id: 'demo-cave', text: '@Cave Lindqvist' },
  }),
  bullets(
    finding('The load is identical every night,', 'and the runner is healthy: its CPU stays under a third.'),
    finding('The replayed traffic has a 5x step', 'at minute 11; other flows go from ~20 to 90 a second.'),
    finding('Pass or fail depends on spin-up timing.', 'Passing runs had turrets started before the step.'),
    finding('Ruled out:', 'storage (low CPU, same on pass and fail nights), deploys, other traffic.'),
  ),
  paragraph(strong('Acceptance criteria:')),
  steps(
    [code('dropped_subjects'), ' stops double-counting delay; raise the threshold so a short stall does not exhaust the pool.'],
    ['Each run records why it passed or failed: per-minute turret count, cold starts and waiting subjects.'],
    ['Cut cold-start time, and record before/after warmup delay from the request logs.'],
  ),
  table(RUN_HEADERS, runRows(12, 1)),
  panel('info', paragraph('Every run used the same seed, so the rows compare like with like.')),
  {
    type: 'codeBlock',
    attrs: { language: 'yaml' },
    content: [
      text(
        'automatic_scaling:\n  target_spin_up_utilization: 0.5\n  target_power_utilization: 0.65\n  max_pending_wait: 5s\n  min_turrets: 2',
      ),
    ],
  },
  {
    type: 'expand',
    attrs: { title: 'Phase timings from 102 cold boots' },
    content: [table(PHASE_HEADERS, PHASES)],
  },
  {
    type: 'taskList',
    attrs: { localId: 'tasks' },
    content: [
      { type: 'taskItem', attrs: { localId: 'one', state: 'DONE' }, content: [text('Turn on boot timing logs')] },
      { type: 'taskItem', attrs: { localId: 'two', state: 'TODO' }, content: [text('Rerun the paired protocol')] },
    ],
  },
);

const comment = (title: string, seed: number, rows: number): AdfNode =>
  doc(
    paragraph(strong(title)),
    paragraph(
      strong('Method:'),
      ' every run got a fresh redeploy just before it, so each started from a cold version at minute 10. All runs used the same build, interleaved so time of day favours no setting.',
    ),
    table(RUN_HEADERS, runRows(rows, seed)),
    paragraph(strong('Reading:')),
    bullets(
      finding('The starting turret count dominates.', 'Midday traffic keeps 6–9 turrets warm, and those runs barely wait.'),
      finding('B is the only variant', 'that scaled during the step from a low start; the others waited.'),
      finding('C is inconclusive,', 'because both runs started warm.'),
    ),
    table(PHASE_HEADERS, PHASES),
    paragraph(
      strong('Next:'),
      ' rerun baseline, B and C from a deliberately cold start, redeploying before every run so each one starts on a fresh version, with the boot timings captured. Then recommend settings.',
    ),
  );

export const LARGE_TICKET_COMMENTS = [
  { id: '11', author: 'doug', hours: 50, body: comment('Progress update: first pass, two runs per setting', 2, 14) },
  { id: '12', author: 'cave', hours: 30, body: comment('Cold-start results, and a recommendation', 3, 18) },
  { id: '13', author: 'doug', hours: 14, body: comment('Paired protocol: baseline against power 0.5', 4, 22) },
  { id: '14', author: 'cave', hours: 3, body: comment('Conclusion: power 0.5 is a mitigation, not a fix', 5, 16) },
] as const;
