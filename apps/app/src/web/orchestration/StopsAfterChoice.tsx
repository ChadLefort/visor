import { defaultStopsAfter, opensPullRequest } from '@visor/shared/workflow/orchestration';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import { enabledStages } from '@visor/shared/workflow/workflow-config';
import { Flag, GitPullRequest } from 'lucide-react';
import type { FC } from 'react';

import { ChoiceChip } from './LineChoices';
import { useRunWorkflows } from './run-workflows';

type StopsAfterChoiceProps = {
  line: SplitLine;
  home?: string;
  onChange: (change: Pick<SplitLine, 'stopsAfter'>) => void;
};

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
        choices={enabledStages(workflow).map((stage) => ({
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
