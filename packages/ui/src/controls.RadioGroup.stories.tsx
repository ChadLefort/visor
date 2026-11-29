import type { Meta, StoryObj } from '@storybook/react-vite';
import { FieldError, Label, RadioButton, RadioField, RadioGroup } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

const CHOICES = [
  { value: 'plan', label: 'Ask before running commands' },
  { value: 'workspace', label: 'Run inside the workspace sandbox' },
  { value: 'manual', label: 'Stop before every write' },
] as const;

const meta = {
  title: 'Controls/RadioGroup',
  component: RadioGroup,
  args: { className: 'field', defaultValue: 'workspace' },
  render: (args) => (
    <RadioGroup {...args}>
      <Label>Execution policy</Label>
      {CHOICES.map((choice) => (
        <RadioField key={choice.value} value={choice.value}>
          <RadioButton className="radio-row">
            <span className="radio-indicator" aria-hidden="true" />
            <span>{choice.label}</span>
          </RadioButton>
        </RadioField>
      ))}
      <FieldError>Choose an execution policy.</FieldError>
    </RadioGroup>
  ),
} satisfies Meta<typeof RadioGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = {
  args: { isDisabled: true },
};

export const Invalid: Story = {
  args: { defaultValue: undefined, isInvalid: true },
};

export const Selection: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const option = canvas.getByRole('radio', { name: 'Ask before running commands' });

    await userEvent.click(option);
    await expect(option).toBeChecked();
  },
};
