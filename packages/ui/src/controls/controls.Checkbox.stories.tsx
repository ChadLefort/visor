import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check, Minus } from 'lucide-react';
import {
  CheckboxButton,
  CheckboxField,
  CheckboxGroup,
  FieldError,
  Label,
} from 'react-aria-components';

import { Checkbox } from './Checkbox';

import './assets/checkbox.css';

const meta = {
  title: 'Controls/Checkbox',
  component: CheckboxField,
  render: (args) => (
    <CheckboxField {...args}>
      <CheckboxButton className="checkbox">
        {({ isIndeterminate }) => (
          <>
            <span className="checkbox-indicator" aria-hidden="true">
              {isIndeterminate ? <Minus size={14} /> : <Check size={14} />}
            </span>
            I have saved my changes
          </>
        )}
      </CheckboxButton>
    </CheckboxField>
  ),
} satisfies Meta<typeof CheckboxField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unchecked: Story = {};
export const Checked: Story = { args: { defaultSelected: true } };
export const Indeterminate: Story = { args: { isIndeterminate: true } };

export const Invalid: Story = {
  render: () => (
    <div className="field">
      <Checkbox isInvalid>I have saved my changes</Checkbox>
      <span className="field-error">Confirm before continuing.</span>
    </div>
  ),
};

export const Disabled: Story = { args: { isDisabled: true } };

export const Group: Story = {
  render: () => (
    <CheckboxGroup className="field" defaultValue={['lint', 'tests']}>
      <Label>Checks to run before publish</Label>
      {[
        ['typecheck', 'Typecheck'],
        ['lint', 'Lint and formatting'],
        ['tests', 'Affected tests'],
      ].map(([value, label]) => (
        <Checkbox key={value} value={value}>
          {label}
        </Checkbox>
      ))}
      <FieldError />
    </CheckboxGroup>
  ),
};
