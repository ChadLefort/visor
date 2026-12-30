import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Plus } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { stageFork, stageSteps } from './stage-lanes';
import { stageLabel, stageTags } from './workflow-draft';
import type { StageDraft } from './workflow-draft';

type StageListProps = {
  stages: readonly StageDraft[];
  picked: string | undefined;
  onPick: (id: string) => void;
  onAdd: () => void;
  disabled: boolean;
  error?: string;
};

const goesBackTo = (stages: readonly StageDraft[], stage: StageDraft) =>
  stage.returnsTo
    .map((id) => stages.find((other) => other.id === id))
    .filter((other) => other !== undefined)
    .map(stageLabel)
    .join(', ');

type ItemsProps = Omit<StageListProps, 'onAdd' | 'error'> & {
  indexes: readonly number[];
  label?: string;
  labelledBy?: string;
};

const StageItems: FC<ItemsProps> = ({ stages, indexes, picked, onPick, disabled, ...name }) => {
  const steps = stageSteps(stages);

  return (
    <ol
      className="stage-list-items"
      aria-label={name.label}
      aria-labelledby={name.labelledBy}
      data-vim-list="controls"
    >
      {indexes.map((index) => {
        const stage = stages[index];

        if (!stage) return null;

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
                {steps[index]}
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
  );
};

type LaneProps = Omit<ItemsProps, 'label' | 'labelledBy'> & { label: string };

const StageLane: FC<LaneProps> = ({ label, ...items }) => {
  const labelId = useId();

  return (
    <div className="stage-list-lane">
      <span className="stage-list-lane-label" id={labelId}>
        {label}
      </span>
      <StageItems {...items} labelledBy={labelId} />
    </div>
  );
};

const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from) }, (_, index) => from + index);

const StageRail: FC<Omit<StageListProps, 'onAdd' | 'error'>> = (props) => {
  const { stages } = props;
  const fork = stageFork(stages);

  if (!fork) return <StageItems {...props} indexes={range(0, stages.length)} label="Stages" />;

  const end = (fork.split.at(-1) ?? fork.first) + 1;

  return (
    <>
      <StageItems {...props} indexes={range(0, fork.first + 1)} label="Stages" />
      <div className="stage-list-fork">
        {fork.here.length > 0 && <StageLane {...props} indexes={fork.here} label="Do it here" />}
        <StageLane {...props} indexes={fork.split} label="Split it" />
      </div>
      {end < stages.length && (
        <StageItems {...props} indexes={range(end, stages.length)} label="Then" />
      )}
    </>
  );
};

export const StageList: FC<StageListProps> = ({ onAdd, error, ...props }) => (
  <div className="stage-list-editor" data-setting-id="stages.list" data-vim-pane>
    <div className="stage-list-rail">
      <StageRail {...props} />
      <Button className="stage-list-add" isDisabled={props.disabled} onPress={onAdd}>
        <span className="stage-list-number" aria-hidden="true">
          <Plus size={20} />
        </span>
        <span className="stage-list-name">Add stage</span>
      </Button>
    </div>
    {error && <ErrorNotice>{error}</ErrorNotice>}
  </div>
);
