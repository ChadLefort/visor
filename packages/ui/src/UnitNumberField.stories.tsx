import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { UnitNumberField } from './UnitNumberField';

const meta = {
  title: 'Controls/UnitNumberField',
  component: UnitNumberField,
  args: {
    label: 'Script time limit',
    unit: { one: 'minute', other: 'minutes' },
    defaultValue: 5,
    minValue: 1,
    maxValue: 60,
    step: 1,
  },
} satisfies Meta<typeof UnitNumberField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Plain: Story = {};
export const Steppers: Story = { args: { steppers: true } };

export const Described: Story = {
  args: {
    label: 'Keep bot chats',
    unit: 'days',
    defaultValue: 30,
    minValue: 0,
    maxValue: 3650,
    description: 'Crons, Discord and voice. 0 keeps them.',
    steppers: true,
  },
};

export const Currency: Story = {
  args: {
    label: 'Daily spend cap',
    unit: undefined,
    defaultValue: undefined,
    minValue: 0.01,
    maxValue: 10_000,
    step: 0.01,
    formatOptions: { style: 'currency', currency: 'USD' },
    placeholder: 'No cap',
  },
};

export const Invalid: Story = { args: { isInvalid: true, defaultValue: 90 } };
export const Disabled: Story = { args: { isDisabled: true, steppers: true } };

export const Stepping: Story = {
  args: { steppers: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: /Increase/ }));
    await expect(canvas.getByRole('textbox')).toHaveValue('6');
  },
};
