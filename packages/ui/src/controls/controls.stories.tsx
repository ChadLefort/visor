import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowUpRight, Check, LoaderCircle, Play } from 'lucide-react';
import { Button } from 'react-aria-components';

import { CopyButton, RefreshButton } from './controls';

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

export const Approve: Story = {
  args: {
    className: 'button button-approve',
    children: (
      <>
        <Check size={16} aria-hidden="true" />
        Approve
      </>
    ),
  },
};

export const TextButton: Story = {
  args: {
    className: 'text-button',
    children: (
      <>
        Try again
        <ArrowUpRight size={14} aria-hidden="true" />
      </>
    ),
  },
};

export const Copy: Story = {
  render: () => <CopyButton label="Copy branch name" value="proj-1042-fix-focus" />,
};

export const RefreshIdle: Story = {
  render: () => <RefreshButton label="Refresh runs" fetching={false} onRefresh={() => {}} />,
};

export const RefreshFetching: Story = {
  render: () => <RefreshButton label="Refresh runs" fetching onRefresh={() => {}} />,
};
