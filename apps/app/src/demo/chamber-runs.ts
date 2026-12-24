import { setTimeout as sleep } from 'node:timers/promises';

import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

type Call = { say: string; name: string; args: Parameters<typeof fauxToolCall>[1] };

type Part = {
  title: string;
  brief: string;
  reports: Record<string, string>;
  holds: { stage: string; steps: Call[] };
};

const HOLD_MS = 20 * 60_000;

const checklist = (
  say: string,
  items: [string, 'pending' | 'in_progress' | 'completed'][],
): Call => ({
  say,
  name: 'checklist',
  args: { items: items.map(([subject, status], index) => ({ id: `${index}`, subject, status })) },
});

const PARTS: Part[] = [
  {
    title: 'Stack the chamber cards on phones',
    brief:
      'Make the chamber cards stack in one column below 720px, with chambers in test first. The status filter and the tests are separate parts.',
    reports: {
      research: 'The grid is a fixed-width flex row in `styles/site.css`. CSS grid fixes it.',
      branch: 'On `chamber-cards-on-phones`.',
    },
    holds: {
      stage: 'implement',
      steps: [
        {
          say: 'Creating the worktree.',
          name: 'prepare_workspace',
          args: { branch: 'chamber-cards-on-phones', services: [] },
        },
        { say: 'Reading the site styles.', name: 'read', args: { path: 'styles/site.css' } },
        checklist('Switching the grid first.', [
          ['Switch the chamber grid to CSS grid', 'in_progress'],
          ['Put chambers in test first on phones', 'pending'],
          ['Check 320px and 768px', 'pending'],
        ]),
      ],
    },
  },
  {
    title: 'Add a status filter to the chamber board',
    brief:
      'Add a filter above the chamber cards for Ready, In test and Being cleaned. The phone layout and the tests are separate parts.',
    reports: { branch: 'On `chamber-status-filter`.' },
    holds: {
      stage: 'research',
      steps: [
        { say: 'Reading the chamber board.', name: 'read', args: { path: 'chambers.html' } },
        { say: 'Reading the states it shows.', name: 'read', args: { path: 'src/chambers.ts' } },
        checklist('Three states need a button each.', [
          ['Read the chamber board', 'completed'],
          ['List the states it shows', 'completed'],
          ['Plan the filter', 'in_progress'],
        ]),
      ],
    },
  },
  {
    title: 'Cover the chamber states with tests',
    brief:
      'Write tests for every chamber state in src/chambers.ts, chamber 09 included. The phone layout and the filter are separate parts.',
    reports: {
      research: 'Only In test is covered. Ready, Being cleaned and chamber 09 are not.',
      branch: 'On `chamber-state-tests`.',
      reproduce: 'Three states have no test.',
      implement: 'Added a test for each state in `src/chambers.test.ts`.',
    },
    holds: {
      stage: 'validate',
      steps: [
        {
          say: 'Running the tests.',
          name: 'bash',
          args: { command: 'bun test src/chambers.test.ts' },
        },
      ],
    },
  },
];

export const CHAMBER_SPLIT: { first: RegExp; calls: Call[]; answer: string; followUp: string } = {
  first: /^Get the chamber board ready for the release/i,
  calls: [
    { say: 'Looking at the board first.', name: 'read', args: { path: 'chambers.html' } },
    { say: 'And at what it shows.', name: 'read', args: { path: 'src/chambers.ts' } },
    {
      say: 'This splits well, so I am lining up runs.',
      name: 'tool_search',
      args: { query: 'runs' },
    },
    {
      say: [
        'Three parts can go at the same time, since they touch different files:',
        '',
        '1. **Phone layout**: `styles/site.css` only.',
        '2. **Status filter**: `chambers.html` and a small script.',
        '3. **Tests**: `src/chambers.test.ts`, chamber 09 included.',
        '',
        'Each gets its own worktree and branch, so nobody waits.',
      ].join('\n'),
      name: 'run',
      args: {
        action: 'start',
        parts: PARTS.map(({ title, brief }) => ({ title, brief, stopsAfter: 'review' })),
      },
    },
  ],
  answer: 'All three are ready to start.',
  followUp:
    'All three are working, each in its own worktree. I read each one as it hands back, then line their pull requests up in the order they should merge.',
};

export const chamberRunReply = async (
  first: string,
  stage: string,
  results: number,
  signal?: AbortSignal,
) => {
  const part = PARTS.find(({ brief }) => first.includes(brief));

  if (!part) return undefined;

  if (stage !== part.holds.stage) {
    return fauxAssistantMessage(
      [
        fauxToolCall('stage', {
          action: 'finish',
          stage,
          outcome: 'completed',
          summary: part.reports[stage] ?? 'Done.',
        }),
      ],
      { stopReason: 'toolUse' },
    );
  }

  const next = part.holds.steps[results];

  if (next) {
    return fauxAssistantMessage([fauxText(next.say), fauxToolCall(next.name, next.args)], {
      stopReason: 'toolUse',
    });
  }

  await sleep(HOLD_MS, undefined, { signal }).catch(() => {});

  return fauxAssistantMessage('Still on it.');
};
