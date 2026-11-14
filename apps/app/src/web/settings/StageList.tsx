import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Plus } from 'lucide-react';
import type { FC } from 'react';

import { type StageDraft, stageLabel, stageTags } from './workflow-draft';

type StageListProps = {
  stages: readonly StageDraft[];
  /** The stage the form below shows. */
  picked: string | undefined;
  onPick: (id: string) => void;
  onAdd: () => void;
  disabled: boolean;
  /** Why the stages as a whole can't save, like none of them running. */
  error?: string;
};

// The ids of the earlier stages a stage can go back to, as names, for the line under it.
const goesBackTo = (stages: readonly StageDraft[], stage: StageDraft) =>
  stage.returnsTo
    .map((id) => stages.find((other) => other.id === id))
    .filter((other) => other !== undefined)
    .map(stageLabel)
    .join(', ');

/**
 * The workflow's stages in the order they run, as a rail of numbered circles, each with tags for
 * its rules and where it can go back to. Picking one opens it in the stage form; Add stage puts a
 * new one at the end.
 */
export const StageList: FC<StageListProps> = ({
  stages,
  picked,
  onPick,
  onAdd,
  disabled,
  error,
}) => (
  <div className="stage-list-editor" data-setting-id="stages.list">
    <div className="stage-list-rail">
      <ol className="stage-list-items" aria-label="Stages" data-vim-list="controls">
        {stages.map((stage, index) => {
          const back = goesBackTo(stages, stage);

          return (
            <li key={stage.id}>
              <Button
                className="stage-list-item"
                aria-current={stage.id === picked ? 'true' : undefined}
                data-off={stage.enabled ? undefined : ''}
                isDisabled={disabled}
                onPress={() => onPick(stage.id)}
              >
                <span className="stage-list-number" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="stage-list-body">
                  <span className="stage-list-name">{stageLabel(stage)}</span>
                  <span className="stage-list-tags">
                    {stageTags(stages, index).map((tag) => (
                      <span key={tag.label} className="stage-list-tag" data-kind={tag.kind}>
                        {tag.label}
                      </span>
                    ))}
                  </span>
                  {back && <span className="stage-list-back">Can go back to {back}</span>}
                </span>
              </Button>
            </li>
          );
        })}
      </ol>
      <Button className="stage-list-add" isDisabled={disabled} onPress={onAdd}>
        <span className="stage-list-number" aria-hidden="true">
          <Plus size={20} />
        </span>
        <span className="stage-list-name">Add stage</span>
      </Button>
    </div>
    {error && <ErrorNotice>{error}</ErrorNotice>}
  </div>
);
