import type { Meta, StoryObj } from '@storybook/react-vite';
import { Calendar } from 'lucide-react';
import { Label, TextField } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Input } from './controls';
import { PropertyChip } from './PropertyChip';

const meta = {
  title: 'Controls/PropertyChip',
  component: PropertyChip,
  args: {
    label: 'Due date',
    icon: <Calendar size={14} aria-hidden="true" />,
    children: (
      <TextField className="field">
        <Label>Due date</Label>
        <Input type="date" />
      </TextField>
    ),
  },
} satisfies Meta<typeof PropertyChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const Set: Story = { args: { value: 'Nov 7, 1:00 PM' } };
export const Overdue: Story = { args: { value: 'Yesterday', tone: 'warning' } };
export const Disabled: Story = { args: { isDisabled: true } };

export const Editor: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'));
    await expect(within(document.body).getByRole('dialog')).toBeVisible();
  },
};
