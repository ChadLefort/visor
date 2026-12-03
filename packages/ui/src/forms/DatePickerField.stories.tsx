import { parseDate } from '@internationalized/date';
import type { DateValue } from '@internationalized/date';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { DatePickerField } from './DatePickerField';
import { MonthCalendar } from './MonthCalendar';

type DemoProps = {
  label: string;
  initialValue?: DateValue | null;
  granularity?: 'day' | 'minute';
  isDisabled?: boolean;
  error?: string;
};

const ControlledDatePicker = ({
  label,
  initialValue = null,
  granularity,
  isDisabled,
  error,
}: DemoProps) => {
  const [value, setValue] = useState<DateValue | null>(initialValue);

  return (
    <DatePickerField
      label={label}
      value={value}
      onChange={setValue}
      granularity={granularity}
      isDisabled={isDisabled}
      error={error}
    />
  );
};

const meta = {
  title: 'Controls/DatePickerField',
  component: ControlledDatePicker,
  args: { label: 'Due date' },
} satisfies Meta<typeof ControlledDatePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Selected: Story = {
  args: { initialValue: parseDate('2026-11-18') },
};

export const Disabled: Story = {
  args: { initialValue: parseDate('2026-11-18'), isDisabled: true },
};

export const OpenCalendar: Story = {
  args: { initialValue: parseDate('2026-11-18') },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: /Choose a date/ }));
    await expect(
      await within(document.body).findByRole('dialog', { name: 'Choose a date' }),
    ).toBeVisible();
    await expect(await within(document.body).findByRole('grid')).toBeVisible();
  },
};

export const StandaloneCalendar: Story = {
  render: () => {
    const [date, setDate] = useState<DateValue>(parseDate('2026-11-18'));

    return (
      <div className="card" style={{ display: 'inline-block' }}>
        <MonthCalendar value={date} onChange={setDate} />
      </div>
    );
  },
};
