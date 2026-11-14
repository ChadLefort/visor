import type { Meta, StoryObj } from '@storybook/react-vite';
import { LoaderCircle, Play } from 'lucide-react';

import { Button } from './controls';

const meta = {
  title: 'Controls/Button',
  component: Button,
  args: { className: 'button', children: 'Open project' },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  args: {
    className: 'button button-primary',
    children: (
      <>
        <Play size={16} />
        Start
      </>
    ),
  },
};

export const Secondary: Story = {};
export const Quiet: Story = { args: { className: 'button button-quiet', children: 'Cancel' } };
export const Danger: Story = { args: { className: 'button button-danger', children: 'Remove' } };
export const Disabled: Story = { args: { isDisabled: true } };

export const Pending: Story = {
  args: {
    className: 'button button-primary',
    isPending: true,
    children: (
      <>
        <LoaderCircle size={16} className="spin" aria-hidden="true" />
        Starting…
      </>
    ),
  },
};
