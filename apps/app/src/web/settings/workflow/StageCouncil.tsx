import { useSelector } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import type { CouncilDefinition } from '@visor/shared/agents/council';
import { SelectMenu } from '@visor/ui/controls/SelectMenu';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';
import { Label, ListBoxItem, Select, Text } from 'react-aria-components';

import { allCouncilsOptions } from '~/web/council/council-api';

import { setStageCouncil, stagesBase, stagesOf } from './workflow-draft';
import type { WorkflowSlot } from './workflow-draft';
import { useFieldError } from './workflow-form';
import type { SetStages, WorkflowForm } from './workflow-form';

const NONE = ':none';

const MODES = { review: 'reviews', changes: 'makes changes' } as const;

const councilLabel = ({ name, lineup }: Pick<CouncilDefinition, 'name' | 'lineup'>) =>
  `${name} (${lineup ? MODES[lineup.mode] : 'can’t run'})`;

const councilChoices = (
  councils: readonly CouncilDefinition[] | undefined,
  named: string | undefined,
) => [
  { id: NONE, label: 'None' },
  ...(councils ?? []).map((council) => ({ id: council.name, label: councilLabel(council) })),
  ...(named && !councils?.some((council) => council.name === named)
    ? [{ id: named, label: councils ? `${named} (missing)` : named }]
    : []),
];

type StageCouncilProps = {
  form: WorkflowForm;
  setStages: SetStages;
  at: WorkflowSlot;
  index: number;
  disabled: boolean;
};

export const StageCouncil: FC<StageCouncilProps> = ({ form, setStages, at, index, disabled }) => {
  const stages = useSelector(form.store, ({ values }) => stagesOf(values, at));
  const stage = stages[index];
  const error = useFieldError(form, `${stagesBase(at)}[${index}].council`);
  const councils = useQuery(allCouncilsOptions()).data;

  if (!stage || stage.kind) return null;

  return (
    <div className="stage-form-council">
      <Select
        className="field"
        value={stage.council ?? NONE}
        onChange={(key) =>
          setStages(
            setStageCouncil(
              stages,
              stage.id,
              key === NONE || key === null ? undefined : String(key),
            ),
          )
        }
        isDisabled={disabled}
        isInvalid={Boolean(error)}
        data-setting-id="stages.council"
      >
        <Label>Council</Label>
        <SelectMenu items={councilChoices(councils, stage.council)}>
          {(choice) => <ListBoxItem id={choice.id}>{choice.label}</ListBoxItem>}
        </SelectMenu>
        <Text slot="description">In Auto it starts by itself.</Text>
      </Select>
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </div>
  );
};
