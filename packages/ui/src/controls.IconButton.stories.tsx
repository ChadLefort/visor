import type { Meta, StoryObj } from '@storybook/react-vite';
import { RefreshCw } from 'lucide-react';

import { IconButton } from './controls';

const meta = {
  title: 'Controls/IconButton',
  component: IconButton,
  args: { label: 'Refresh projects', children: <RefreshCw size={16} aria-hidden="true" /> },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { isDisabled: true } };
