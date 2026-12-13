import type { Meta, StoryObj } from '@storybook/react-vite';

import { LoadingRing } from './LoadingRing';

const meta = {
  title: 'Content/LoadingRing',
  component: LoadingRing,
  args: { label: 'Loading' },
} satisfies Meta<typeof LoadingRing>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sizes: Story = {
  render: (args) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-5)' }}>
      {[12, 16, 24, 40].map((size) => (
        <div key={size} style={{ display: 'grid', justifyItems: 'center', gap: 'var(--space-2)' }}>
          <LoadingRing {...args} size={size} />
          <span style={{ color: 'var(--muted)', fontSize: 'var(--text-xs)' }}>{size}px</span>
        </div>
      ))}
    </div>
  ),
};

export const PullProgress: Story = {
  render: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-5)' }}>
      {[0.3, 0.7, 1].map((progress) => (
        <LoadingRing key={progress} size={28} progress={progress} />
      ))}
    </div>
  ),
};

export const BesideText: Story = {
  render: () => (
    <span
      role="status"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}
    >
      <LoadingRing />
      Checking tools
    </span>
  ),
};
