import type { Meta, StoryObj } from '@storybook/react-vite';
import { Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { IconButton, ToggleIconButton } from './controls';

const ToggleDemo = ({ initial = false }: { initial?: boolean }) => {
  const [selected, setSelected] = useState(initial);

  return (
    <ToggleIconButton
      label={selected ? 'Hide preview' : 'Show preview'}
      isSelected={selected}
      onChange={setSelected}
    >
      {selected ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
    </ToggleIconButton>
  );
};

const meta = {
  title: 'Controls/IconButton',
  component: IconButton,
  args: { label: 'Refresh projects', children: <RefreshCw size={16} aria-hidden="true" /> },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { isDisabled: true } };

export const ToggleOff: Story = {
  render: () => <ToggleDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: 'Show preview' });

    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    await expect(canvas.getByRole('button', { name: 'Hide preview' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};

export const ToggleOn: Story = {
  render: () => <ToggleDemo initial />,
};
