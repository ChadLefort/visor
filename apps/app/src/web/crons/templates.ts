import type { CronTemplate } from './CronEditor';

/** Starting points for a first cron; each opens the editor filled in. */
export const CRON_TEMPLATES: CronTemplate[] = [
  {
    name: 'Morning briefing',
    prompt:
      "Give me a short morning briefing: what's on my calendar today, what's waiting on me, and anything I asked you to keep an eye on. Keep it scannable.",
    schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], times: ['07:00'] },
  },
  {
    name: 'Weekly wrap-up',
    prompt:
      'Summarize what I worked on this week from our chats, and list anything still open for next week.',
    schedule: { kind: 'weekly', days: [5], times: ['16:00'] },
  },
  {
    name: 'Dependency review',
    prompt:
      'Review open dependency update pull requests and tell me which look safe to merge and which need a closer look.',
    schedule: { kind: 'weekly', days: [6], times: ['09:00'] },
  },
];
