import {
  defaultStopsAfter,
  opensPullRequest,
  type SplitLine,
  stopStages,
} from '@visor/shared/orchestration';
import { Flag, GitPullRequest } from 'lucide-react';
import type { FC } from 'react';

import { ChoiceChip } from './LineChoices';
import { useRunWorkflows } from './run-workflows';

type StopsAfterChoiceProps = {
  line: SplitLine;
  /** The chat's own project, which a line without one works in. */
  home?: string;
  onChange: (change: Pick<SplitLine, 'stopsAfter'>) => void;
};

/**
 * The stage of its workflow a chat's run hands back after, its workflow's default unless the line
 * says, and whether it gets as far as opening a pull request. A plain chat and a run on another
 * instance have none, and one with no project does only its first stage.
 */
export const StopsAfterChoice: FC<StopsAfterChoiceProps> = ({ line, home, onChange }) => {
  const workflows = useRunWorkflows();
  const project = line.project ?? home;

  if (!workflows || !project || line.chat || line.instance) return null;

  const workflow = workflows.of(line.workflow ?? workflows.projectWorkflow(project));

  const stop = line.stopsAfter ?? defaultStopsAfter(workflow) ?? '';

  return (
    <>
      <ChoiceChip
        label={`Stops after, for ${line.title}`}
        icon={<Flag size={14} aria-hidden="true" />}
        choices={stopStages(workflow).map((stage) => ({
          id: stage.id,
          name: `Stops after ${stage.name}`,
        }))}
        value={stop}
        onChange={(stopsAfter) => onChange({ stopsAfter })}
      />
      {opensPullRequest(workflow, stop) && (
        <span className="split-line-publishes">
          <GitPullRequest size={14} aria-hidden="true" />
          Opens a pull request
        </span>
      )}
    </>
  );
};
