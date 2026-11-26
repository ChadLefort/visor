import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check, Minus } from 'lucide-react';
import { Checkbox, CheckboxGroup, FieldError, Label } from 'react-aria-components';

const meta = {
  title: 'Controls/Checkbox',
  component: Checkbox,
  args: { className: 'settings-checkbox' },
  render: (args) => (
    <Checkbox {...args}>
      {({ isIndeterminate }) => (
        <>
          <span className="settings-check-indicator" aria-hidden="true">
            {isIndeterminate ? <Minus size={14} /> : <Check size={14} />}
          </span>
          I have saved my changes
        </>
      )}
    </Checkbox>
  ),
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unchecked: Story = {};
export const Checked: Story = { args: { defaultSelected: true } };
export const Indeterminate: Story = { args: { isIndeterminate: true } };

export const Invalid: Story = {
  render: () => (
    <div className="field">
      <Checkbox className="settings-checkbox" isInvalid>
        <span className="settings-check-indicator" aria-hidden="true">
          <Check size={14} />
        </span>
        I have saved my changes
      </Checkbox>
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
        <Checkbox key={value} value={value} className="settings-checkbox">
          <span className="settings-check-indicator" aria-hidden="true">
            <Check size={14} />
          </span>
          {label}
        </Checkbox>
      ))}
      <FieldError />
    </CheckboxGroup>
  ),
};
