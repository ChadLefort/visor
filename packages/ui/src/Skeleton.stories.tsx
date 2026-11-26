import type { Meta, StoryObj } from '@storybook/react-vite';

import { Bone, Lines, skeleton, wave } from './Skeleton';

const meta = {
  title: 'Content/Skeleton',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Bones: Story = {
  render: () => (
    <div
      {...skeleton('Loading project details')}
      className="card story-card"
      style={{ display: 'grid', gap: 'var(--space-4)', maxWidth: 360 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', ...wave(0) }}>
        <Bone width={36} height={36} className="bone-round" />
        <div style={{ display: 'grid', gap: 'var(--space-1)', flex: 1 }}>
          <Bone width="65%" />
          <Bone width="40%" className="bone-text-sm" />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-2)', ...wave(1) }}>
        <Bone width={20} height={20} className="bone-icon" />
        <Bone width={96} height={20} className="bone-box" />
      </div>
      <div style={wave(2)}>
        <Bone height={40} className="bone-field" />
      </div>
    </div>
  ),
};

export const TextLines: Story = {
  render: () => (
    <div
      {...skeleton('Loading summary')}
      style={{ display: 'grid', gap: 'var(--space-2)', maxWidth: 420 }}
    >
      <Lines count={4} />
    </div>
  ),
};
