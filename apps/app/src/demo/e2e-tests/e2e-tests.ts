import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { MAC_MINI } from '../linked';
import { GPT_SOL } from '../models';
import { reply } from '../replies/replies';
import type { Story } from '../stories/story';

const ASKED = /run my e2e tests/i;

export const E2E_STORY = {
  machines: [MAC_MINI],
  models: [GPT_SOL],
  reports: [
    {
      asked: ASKED,
      report: [
        '**All 640 e2e tests pass.**',
        '',
        'Three browsers and two phones, 38 minutes. Your Mac stayed free.',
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
