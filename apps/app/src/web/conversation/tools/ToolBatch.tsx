import type { TicketStage } from '@visor/shared/chats/ticket';
import { batchKinds, batchSummary, workingSummary } from '@visor/shared/transcript/tool-batches';
import type { ToolCall } from '@visor/shared/transcript/tool-batches';
import { reflow, toggleSection } from '@visor/ui/controls/disclosure-motion';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Button } from 'react-aria-components';

import { TOOL_BATCH } from './tool-batch-attribute';
import { ToolCallRow, ToolKindIcon } from './ToolActivity';

// While folded, the calls before these are marked earlier, which activity.css hides unless open.
const LATEST_SHOWN = 4;

type ToolBatchProps = {
  calls: ToolCall[];
  working: boolean;
  stoppedOnFailure: boolean;
  stages?: readonly TicketStage[];
};

export const ToolBatch = ({ calls, working, stoppedOnFailure, stages }: ToolBatchProps) => {
  const [choice, setChoice] = useState<boolean>();
  const [readingCall, setReadingCall] = useState(false);
  const expanded = choice ?? (readingCall || working || stoppedOnFailure);
  const single = calls.length === 1;
  const folded = choice === undefined && calls.length > LATEST_SHOWN;
  const failed = calls.filter(({ message, liveTool }) => message.error && !liveTool).length;

  return (
    <div className="tool-batch" {...{ [TOOL_BATCH]: '' }}>
      {!single && (
        <Button
          className="tool-batch-toggle"
          aria-expanded={expanded}
          onPress={(event) => {
            const batch = event.target.closest('.tool-batch');

            toggleSection(
              () => batch?.querySelector(':scope > .tool-batch-calls') ?? null,
              expanded,
              setChoice,
            );
          }}
        >
          <span className="tool-batch-kinds">
            {batchKinds(calls).map((kind) => (
              <ToolKindIcon key={kind} kind={kind} />
            ))}
          </span>
          <span className="tool-batch-summary">
            {working ? workingSummary(calls) : batchSummary(calls)}
          </span>
          {failed > 0 && <span className="tool-batch-failed">{failed} failed</span>}
          <ChevronRight className="activity-chevron" size={14} aria-hidden="true" />
        </Button>
      )}
      {!single && expanded && folded && (
        <Button
          className="tool-batch-earlier"
          onPress={(event) => reflow(event.target.closest('.tool-batch'), () => setChoice(true))}
        >
          Show {calls.length - LATEST_SHOWN} earlier
        </Button>
      )}
      {(single || expanded) && (
        <div className="tool-batch-calls" data-grouped={single ? undefined : ''}>
          {calls.map(({ message, liveTool }, index) => (
            <ToolCallRow
              key={message.toolCallId ?? message.id}
              message={message}
              liveTool={liveTool}
              onOpen={() => setReadingCall(true)}
              earlier={folded && index < calls.length - LATEST_SHOWN}
              stages={stages}
            />
          ))}
        </div>
      )}
    </div>
  );
};
