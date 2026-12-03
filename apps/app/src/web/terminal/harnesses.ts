import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { TerminalHarnessEventSchema } from '@visor/shared/terminal/terminal-harness';
import type { TerminalHarnessEvent } from '@visor/shared/terminal/terminal-harness';

import type { StreamEntries } from '~/web/data/event-stream';

/** Each shell's harness, which the app's `/api/events` stream keeps for every open shell. */
export const TERMINAL_HARNESSES: StreamEntries<TerminalHarnessEvent> = {
  event: SSE_EVENTS.terminalHarness,
  schema: TerminalHarnessEventSchema,
  family: ['terminal-chat', 'harness'],
  key: ({ terminalId }) => terminalId,
};

export const terminalHarnessKey = (terminalId: string) => [
  ...TERMINAL_HARNESSES.family,
  terminalId,
];
