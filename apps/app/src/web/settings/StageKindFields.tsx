import { useSelector } from '@tanstack/react-form';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Radio,
  RadioGroup,
  Select,
  SelectValue,
  Text,
} from 'react-aria-components';

import { setHandsBackAfter, setStageKind } from './stage-edits';
import { STAGE_LABELS } from './stage-labels';
import { stageLabel } from './stage-tags';
import { type StageDraft, stagesBase, stagesOf, type WorkflowSlot } from './workflow-draft';
import { type SetStages, useFieldError, type WorkflowForm } from './workflow-form';

const KINDS = [
  { id: 'work', label: 'The work itself' },
  { id: 'split', label: 'Waits for Start' },
  { id: 'runs', label: 'Starts runs' },
] as const;

// No stage picked to hand back after: runs do the stages the split lane stands in for.
const NONE = ':none';

type KindFieldsProps = {
  form: WorkflowForm;
  setStages: SetStages;
  at: WorkflowSlot;
  index: number;
  disabled: boolean;
};

type HandsBackProps = KindFieldsProps & { stages: readonly StageDraft[]; stage: StageDraft };

// Where a run hands its branch back: after any stage outside the split lane, or by default after
// the last one the lane stands in for.
const HandsBackAfter: FC<HandsBackProps> = (props) => {
  const { form, setStages, at, index, stages, stage, disabled } = props;
  const error = useFieldError(form, `${stagesBase(at)}[${index}].handsBackAfter`);

  const choices = [
    { id: NONE, label: 'The last stage it stands in for' },
    ...stages
      .filter((each) => !each.lane)
      .map((each) => ({ id: each.id, label: stageLabel(each) })),
  ];

  return (
    <>
      <Select
        className="field"
        selectedKey={stage.handsBackAfter ?? NONE}
        onSelectionChange={(key) =>
          setStages(
            setHandsBackAfter(
              stages,
              stage.id,
              key === NONE || key === null ? undefined : String(key),
            ),
          )
        }
        isDisabled={disabled}
        isInvalid={Boolean(error)}
        data-setting-id="stages.handsBackAfter"
        data-setting-field
      >
        <Label>{STAGE_LABELS.handsBackAfter}</Label>
        <Button className="select-trigger">
          <SelectValue />
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
        <Popover className="popover">
          <ListBox items={choices}>
            {(choice) => <ListBoxItem id={choice.id}>{choice.label}</ListBoxItem>}
          </ListBox>
        </Popover>
        <Text slot="description">
          Each run does the stages from the fork to this one for its own part, then hands its branch
          back.
        </Text>
      </Select>
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </>
  );
};

/**
 * What a split lane stage does, and for the one that starts runs, where a run hands back. Only the
 * split lane's stages have these.
 */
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
        data-setting-field
      >
        <Label>{STAGE_LABELS.kind}</Label>
        <div className="segmented">
          {KINDS.map((kind) => (
            <Radio key={kind.id} className="segment" value={kind.id}>
              {kind.label}
            </Radio>
          ))}
        </div>
      </RadioGroup>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {stage.kind === 'runs' && <HandsBackAfter {...props} stages={stages} stage={stage} />}
    </div>
  );
};
