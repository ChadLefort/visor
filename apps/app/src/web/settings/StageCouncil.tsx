import { useSelector } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import type { CouncilDefinition } from '@visor/shared/agents/council';
import { Button } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Text,
} from 'react-aria-components';

import { allCouncilsOptions } from '~/web/council/council-api';

import { setStageCouncil, stagesBase, stagesOf } from './workflow-draft';
import type { WorkflowSlot } from './workflow-draft';
import { useFieldError } from './workflow-form';
import type { SetStages, WorkflowForm } from './workflow-form';

const NONE = ':none';

const MODES = { review: 'reviews', changes: 'makes changes' } as const;

const councilLabel = ({ name, lineup }: Pick<CouncilDefinition, 'name' | 'lineup'>) =>
  `${name} (${lineup ? MODES[lineup.mode] : 'can’t run'})`;

// None, every project's councils, and the stage's own when it isn't among them: missing once the
// list has loaded, and by its name alone until then.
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

/** The council Visor proposes when work reaches the stage. The split lane's own stages have none. */
export const StageCouncil: FC<StageCouncilProps> = ({ form, setStages, at, index, disabled }) => {
  const stages = useSelector(form.store, ({ values }) => stagesOf(values, at));
  const stage = stages[index];
  const error = useFieldError(form, `${stagesBase(at)}[${index}].council`);
  // Unset until the list loads, so a council isn't called missing before it could be found.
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
        data-setting-field
      >
        <Label>Council</Label>
        <Button className="select-trigger">
          <SelectValue />
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
        <Popover className="popover">
          <ListBox items={councilChoices(councils, stage.council)}>
            {(choice) => <ListBoxItem id={choice.id}>{choice.label}</ListBoxItem>}
          </ListBox>
        </Popover>
        <Text slot="description">
          Visor proposes this council when work reaches the stage. In Auto it starts by itself.
        </Text>
      </Select>
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </div>
  );
};
