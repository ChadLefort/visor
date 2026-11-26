import type { Meta, StoryObj } from '@storybook/react-vite';

import { InstanceBadge } from './InstanceBadge';
import { InstanceMark, InstanceName } from './InstanceMark';
import { SentinelMark } from './SentinelMark';

const meta = {
  title: 'Content/BrandMarks',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const SentinelSizes: Story = {
  render: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-5)' }}>
      {[16, 32, 64, 96].map((size) => (
        <div key={size} style={{ display: 'grid', justifyItems: 'center', gap: 'var(--space-2)' }}>
          <SentinelMark size={size} label={`Visor mark ${size}px`} />
          <span style={{ color: 'var(--muted)', fontSize: 'var(--text-xs)' }}>{size}px</span>
        </div>
      ))}
      <div style={{ display: 'grid', justifyItems: 'center', gap: 'var(--space-2)' }}>
        <SentinelMark size={64} look={{ x: 2, y: -1 }} label="Visor mark looking right" />
        <span style={{ color: 'var(--muted)', fontSize: 'var(--text-xs)' }}>Looking</span>
      </div>
    </div>
  ),
};

export const InstanceMarks: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
        <InstanceMark name="MacBook Pro" color="#3b82f6" icon="apple" />
        <InstanceMark name="Atlas" color="#10b981" icon="server" />
        <InstanceMark name="Workstation" color="#f59e0b" icon="arch" />
        <InstanceMark name="Sandbox" color="#8b5cf6" />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <InstanceName name="MacBook Pro" color="#3b82f6" icon="apple" />
        <InstanceName name="Atlas" color="#10b981" icon="server" />
        <InstanceName name="Sandbox" color="#8b5cf6" />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <InstanceBadge name="Cloud Runner" color="#06b6d4" icon="cloud" />
        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--muted)' }}>
          Decorative badge beside its label
        </span>
      </div>
    </div>
  ),
};
