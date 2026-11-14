import type { Meta, StoryObj } from '@storybook/react-vite';

import { VimMode } from './VimMode';

const meta = {
  title: 'Content/VimModeBadge',
  component: VimMode,
  args: { mode: 'normal' },
} satisfies Meta<typeof VimMode>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
export const Insert: Story = { args: { mode: 'insert' } };
export const Visual: Story = { args: { mode: 'visual' } };
export const VisualLine: Story = { args: { mode: 'visual-line' } };
export const Search: Story = { args: { mode: 'search' } };
export const Command: Story = { args: { mode: 'command' } };
