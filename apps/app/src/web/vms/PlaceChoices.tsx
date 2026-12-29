import { placeNote } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import type { FC } from 'react';
import { Label, RadioButton, RadioField, RadioGroup } from 'react-aria-components';

import './assets/project-files.css';

const HOST = 'host';

type PlaceChoicesProps = {
  choices: readonly { vm: string | null; label: string; description?: string }[];
  vm: string | null;
  onChange: (vm: string | null) => void;
  isDisabled?: boolean;
};

export const PlaceChoices: FC<PlaceChoicesProps> = ({ choices, vm, onChange, isDisabled }) => (
  <RadioGroup
    className="field"
    value={vm ?? HOST}
    onChange={(value) => onChange(value === HOST ? null : value)}
    isDisabled={isDisabled}
  >
    <Label>{VM_WORDS.runsIn}</Label>
    {choices.map((choice) => (
      <RadioField key={choice.vm ?? HOST} value={choice.vm ?? HOST}>
        <RadioButton className="radio-row">
          <span className="radio-indicator" aria-hidden="true" />
          <span className="vm-choice">
            {choice.label}
            <small>{placeNote(choice)}</small>
          </span>
        </RadioButton>
      </RadioField>
    ))}
  </RadioGroup>
);
