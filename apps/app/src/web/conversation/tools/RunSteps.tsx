import { batchState, RUN_STEPS, workingSummary } from '@visor/shared/transcript/tool-batches';
import type { RunItem } from '@visor/shared/transcript/tool-batches';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { ChevronRight, ListTree } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { TOOL_BATCH } from './tool-batch-attribute';

type RunStepsProps = { run: RunItem; running: boolean; streaming: boolean; children: ReactNode };

export const RunSteps: FC<RunStepsProps> = ({ run, running, streaming, children }) => {
  const [open, setOpen] = useState(false);
  const { working } = batchState(run.calls, { last: !run.ended, running, streaming });

  return (
    <div>
      <div className="tool-batch" {...{ [TOOL_BATCH]: '' }}>
        <Button
          className="tool-batch-toggle"
          aria-expanded={open}
          onPress={() => setOpen((shown) => !shown)}
        >
          <span className="tool-batch-kinds">
            {working ? <LoadingRing size={14} /> : <ListTree size={14} aria-hidden="true" />}
          </span>
          <span className="tool-batch-summary">
            {working ? workingSummary(run.calls) : RUN_STEPS}
          </span>
          <ChevronRight className="activity-chevron" size={14} aria-hidden="true" />
        </Button>
      </div>
      {open && children}
    </div>
  );
};
