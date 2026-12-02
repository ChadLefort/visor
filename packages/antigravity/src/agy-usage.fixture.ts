// oxlint-disable-next-line visor/comments
// What agy 1.5.22's `agy usage --json` printed, trimmed of its long descriptions.
export const AGY_USAGE = {
  conversation_id: '',
  status: 'SUCCESS',
  response: 'Gemini Models\tWeekly Limit Remaining\t99%\t2026-12-08T17:45:14Z\n',
  duration_seconds: 0,
  num_turns: 0,
  command: {
    name: 'usage',
    data: {
      description: 'Within each group, models share a weekly limit and a 5-hour limit.',
      groups: [
        {
          name: 'Gemini Models',
          description: 'Models within this group: Gemini 4 Neon, Gemini 4 Carbon',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 0.9903762936592102,
              reset_time: '2026-12-08T17:45:14Z',
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 1,
            },
          ],
        },
        {
          name: 'Claude and GPT models',
          description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5',
          buckets: [
            {
              id: '3p-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 0,
              reset_time: '2026-12-03T05:46:19Z',
            },
            {
              id: '3p-5h',
              name: 'Five Hour Limit Remaining',
              description:
                'You have hit your weekly limit, the 5-hour limit does not currently apply.',
              window: '5h',
              disabled: true,
              remaining_fraction: 1,
            },
          ],
        },
      ],
    },
  },
};
