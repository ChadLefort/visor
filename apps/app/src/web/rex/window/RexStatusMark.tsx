import type { TicketStatus } from '@visor/shared/chats/ticket';
import type { RexStatus } from '@visor/shared/rex/rex';
import { REX_STATUS_LABELS } from '@visor/shared/rex/rex-layout';
import { StatusGlyph } from '@visor/ui/feedback/ui';

const GLYPHS: Record<Exclude<RexStatus, 'idle'>, TicketStatus> = {
  working: 'running',
  blocked: 'waiting',
  error: 'blocked',
  done: 'completed',
};

export const RexStatusMark = ({ status }: { status: RexStatus }) =>
  status === 'idle' ? null : (
    <StatusGlyph status={GLYPHS[status]} label={REX_STATUS_LABELS[status]} />
  );
