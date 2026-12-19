import type { MemoryOverview, MemorySummary } from '@visor/shared/agents/memory';

const DIRECTORY = '/home/chell/.config/visor/memory';

// In UTC, the zone the browser tests read in.
const at = (now: Date, days: number, hours: number) => {
  const time = new Date(now);

  time.setUTCDate(time.getUTCDate() + days);
  time.setUTCHours(hours, 0, 0, 0);

  return time.toISOString();
};

export const BOT_NOTES: MemorySummary = {
  id: 'memory',
  kind: 'bot',
  name: 'Bot notes',
  file: `${DIRECTORY}/MEMORY.md`,
  limit: 2200,
  enabled: true,
  entries: [
    {
      text: 'The staging deploy runs at **noon**.',
      verdict: 'outdated',
      reason: 'The deploy cron runs at <b>09:00</b> now.',
      flagged: true,
    },
    { text: 'Atlas hosts the media stack.', verdict: 'current', flagged: false },
    { text: 'Cake orders go through the front desk.', verdict: 'unknown', flagged: false },
    {
      text: 'The turret choir rehearses on Fridays.',
      verdict: 'outdated',
      kept: true,
      flagged: false,
    },
    { text: 'Prefers the companion cube in grey.', flagged: false },
  ],
};

const memories = (now: Date): MemorySummary[] => [
  {
    id: 'user',
    kind: 'bot',
    name: 'About you',
    file: `${DIRECTORY}/USER.md`,
    limit: 1375,
    enabled: true,
    entries: [
      {
        text: 'Works out of the Enrichment Center.',
        verdict: 'current',
        checkedAt: now.toISOString(),
        flagged: false,
      },
    ],
  },
  BOT_NOTES,
  {
    id: 'projects',
    kind: 'projects',
    name: 'All projects',
    file: `${DIRECTORY}/projects.md`,
    limit: 2200,
    enabled: true,
    entries: [
      {
        text: 'Use Bun for scripts.',
        verdict: 'repeated',
        reason: 'Same as "Use Bun, not npm."',
        flagged: true,
      },
      { text: 'Use Bun, not npm.', verdict: 'current', flagged: false },
    ],
  },
  {
    id: '/work/test-chamber',
    kind: 'project',
    name: 'test-chamber',
    file: '/work/test-chamber/.visor/MEMORY.md',
    limit: 2200,
    enabled: true,
    entries: [{ text: 'Chamber tests run with `bun run test:chamber`.', flagged: false }],
  },
  {
    id: '/work/turret-redemption',
    kind: 'project',
    name: 'turret-redemption',
    file: '/work/turret-redemption/.visor/MEMORY.md',
    limit: 2200,
    enabled: false,
    entries: [],
  },
];

export const memoryOverview = (now = new Date()): MemoryOverview => ({
  enabled: true,
  folder: DIRECTORY,
  entryLimit: 1000,
  memories: memories(now),
  review: {
    settings: { enabled: true, time: '03:00', timeZone: 'America/Chicago' },
    nextAt: at(now, 1, 3),
    running: false,
    runs: [
      {
        at: at(now, 0, 3),
        outcome: 'reviewed',
        checked: 9,
        flagged: 2,
        chats: [
          { memory: 'memory', chat: 'memory-review-bot' },
          { memory: 'projects', chat: 'memory-review-projects' },
        ],
      },
    ],
    status: [
      'Last review today at 03:00. 9 entries checked, 2 flagged.',
      'Next review tomorrow at 03:00.',
    ],
  },
});
