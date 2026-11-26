import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { DayPicker } from './DayPicker';

type DemoProps = {
  initial?: number[];
  isDisabled?: boolean;
  isRequired?: boolean;
};

const ControlledDayPicker = ({ initial = [1, 2, 3, 4, 5], isDisabled, isRequired }: DemoProps) => {
  const [days, setDays] = useState(initial);

  return (
    <DayPicker days={days} onChange={setDays} isDisabled={isDisabled} isRequired={isRequired} />
  );
};

const meta = {
  title: 'Controls/DayPicker',
  component: ControlledDayPicker,
  args: { initial: [1, 2, 3, 4, 5] },
} satisfies Meta<typeof ControlledDayPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Weekdays: Story = {};

export const Disabled: Story = {
  args: { isDisabled: true },
};

export const ToggleDay: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const saturday = canvas.getByRole('checkbox', { name: 'Saturday' });
    const monday = canvas.getByRole('checkbox', { name: 'Monday' });

    await expect(saturday).not.toBeChecked();
    await userEvent.click(saturday);
    await expect(saturday).toBeChecked();

    await expect(monday).toBeChecked();
    await userEvent.click(monday);
    await expect(monday).not.toBeChecked();
  },
};
