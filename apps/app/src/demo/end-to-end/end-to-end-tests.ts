import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { MAC_MINI } from '../linked';
import { GPT_SOL } from '../models';
import { reply } from '../replies/replies';
import type { Story } from '../stories/story';

const ASKED = /run my end-to-end tests/i;

export const END_TO_END_STORY = {
  machines: [MAC_MINI],
  models: [GPT_SOL],
  reports: [
    {
      asked: ASKED,
      report: [
        '**All 64 end-to-end tests pass.**',
        '',
        'The slowest is the chamber board on a phone, at 9 seconds.',
      ].join('\n'),
    },
  ],
  reply: ({ owner }) => {
    if (!ASKED.test(owner[0] ?? '')) return undefined;

    if (owner.length === 1) return reply('mac-mini is running them.');

    return owner.at(-1)?.includes(TOOL_NAMES.nothing_to_add)
      ? fauxAssistantMessage(fauxToolCall(TOOL_NAMES.nothing_to_add, {}), { stopReason: 'toolUse' })
      : undefined;
  },
} satisfies Story;
