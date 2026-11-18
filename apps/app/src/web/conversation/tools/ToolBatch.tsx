import type { TicketStage } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { growIn, reflow, shrinkClosed } from '@visor/ui/disclosure-motion';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';

import {
  batchKinds,
  batchSummary,
  TOOL_BATCH,
  type ToolCall,
  workingSummary,
} from './tool-batches';
import { ToolCallRow, ToolKindIcon } from './ToolActivity';

// While folded, the calls before these are marked earlier, which activity.css hides unless open.
const LATEST_SHOWN = 4;

type ToolBatchProps = {
  calls: ToolCall[];
  working: boolean;
  stoppedOnFailure: boolean;
  /** The ticket's stages, which name the stage a stage tool's call is about. */
  stages?: readonly TicketStage[];
};

/**
 * One unbroken run of tool calls, as a line that opens into its calls. It opens and closes with
 * the work until the owner chooses: pressing it, or opening a call inside, is theirs to undo.
 */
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
            const list = batch?.querySelector<HTMLElement>(':scope > .tool-batch-calls');

            if (expanded && list) shrinkClosed(list, () => setChoice(false));
            else
              growIn(
                () => batch?.querySelector(':scope > .tool-batch-calls') ?? null,
                () => setChoice(true),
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
