import { useSelector } from '@tanstack/react-form';
import { Segment } from '@visor/ui/controls/controls';
import { SelectField } from '@visor/ui/controls/SelectField';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';
import { Label, RadioGroup } from 'react-aria-components';

import {
  setHandsBackAfter,
  setStageKind,
  stageLabel,
  stagesBase,
  stagesOf,
} from './workflow-draft';
import type { StageDraft, WorkflowSlot } from './workflow-draft';
import { useFieldError } from './workflow-form';
import type { SetStages, WorkflowForm } from './workflow-form';

const KINDS = [
  { id: 'work', label: 'The work itself' },
  { id: 'split', label: 'Waits for Start' },
  { id: 'runs', label: 'Starts runs' },
] as const;

const NONE = ':none';

type KindFieldsProps = {
  form: WorkflowForm;
  setStages: SetStages;
  at: WorkflowSlot;
  index: number;
  disabled: boolean;
};

type HandsBackProps = KindFieldsProps & { stages: readonly StageDraft[]; stage: StageDraft };

const HandsBackAfter: FC<HandsBackProps> = (props) => {
  const { form, setStages, at, index, stages, stage, disabled } = props;
  const error = useFieldError(form, `${stagesBase(at)}[${index}].handsBackAfter`);

  const choices = [
    { id: NONE, name: 'The last stage it stands in for' },
    ...stages.filter((each) => !each.lane).map((each) => ({ id: each.id, name: stageLabel(each) })),
  ];

  return (
    <>
      <SelectField
        data-setting-id="stages.handsBackAfter"
        label="A run hands back after"
        items={choices}
        value={stage.handsBackAfter ?? NONE}
        onChange={(id) =>
          setStages(setHandsBackAfter(stages, stage.id, id === NONE ? undefined : id))
        }
        isDisabled={disabled}
        isInvalid={Boolean(error)}
      />
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </>
  );
};

export const StageKindFields: FC<KindFieldsProps> = (props) => {
  const { form, setStages, at, index, disabled } = props;
  const stages = useSelector(form.store, ({ values }) => stagesOf(values, at));
  const stage = stages[index];
  const error = useFieldError(form, `${stagesBase(at)}[${index}].kind`);

  if (!stage?.lane) return null;

  return (
    <div className="stage-form-kind" data-setting-id="stages.kind">
      <RadioGroup
        className="field"
        orientation="horizontal"
        value={stage.kind ?? 'work'}
        onChange={(kind) =>
          setStages(
            setStageKind(stages, stage.id, kind === 'split' || kind === 'runs' ? kind : undefined),
          )
        }
        isDisabled={disabled}
        isInvalid={Boolean(error)}
      >
        <Label>What this stage does</Label>
        <div className="segmented">
          {KINDS.map((kind) => (
            <Segment key={kind.id} value={kind.id}>
              {kind.label}
            </Segment>
          ))}
        </div>
      </RadioGroup>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {stage.kind === 'runs' && <HandsBackAfter {...props} stages={stages} stage={stage} />}
    </div>
  );
};
