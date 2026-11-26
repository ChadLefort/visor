import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { TimeZoneField } from './TimeZoneField';

type DemoProps = {
  initial?: string;
  isDisabled?: boolean;
};

const ControlledTimeZone = ({ initial = 'America/Chicago', isDisabled }: DemoProps) => {
  const [zone, setZone] = useState(initial);

  return <TimeZoneField value={zone} onChange={setZone} isDisabled={isDisabled} />;
};

const meta = {
  title: 'Controls/TimeZoneField',
  component: ControlledTimeZone,
  args: { initial: 'America/Chicago' },
} satisfies Meta<typeof ControlledTimeZone>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selected: Story = {};

export const Disabled: Story = {
  args: { isDisabled: true },
};

export const Filtering: Story = {
  args: { initial: 'UTC' },
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole('combobox', { name: 'Time zone' });

    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, 'Chicago');

    const listbox = await within(document.body).findByRole('listbox');
    const chicago = within(listbox).getByRole('option', { name: 'America/Chicago' });

    await expect(chicago).toBeVisible();
    await userEvent.click(chicago);
    await expect(input).toHaveValue('America/Chicago');
  },
};
