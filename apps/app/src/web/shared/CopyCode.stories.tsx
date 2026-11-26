import type { Meta, StoryObj } from '@storybook/react-vite';

import { CopyCode } from './CopyCode';

const meta = {
  title: 'Controls/CopyCode',
  component: CopyCode,
} satisfies Meta<typeof CopyCode>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ShortCommand: Story = {
  args: {
    label: 'Pairing command',
    code: 'visor pair https://atlas.local --token=8f2a9c',
    description: 'Run this on the remote machine to connect it to this dashboard.',
  },
};

export const RecoveryCode: Story = {
  args: {
    label: 'Recovery code',
    code: 'VSR-9K4M-2X8P-7Q3N-5H6L-4W2D-8B9C-1F5J',
    description: 'Shown once. Store it in your password manager before leaving this screen.',
  },
};
