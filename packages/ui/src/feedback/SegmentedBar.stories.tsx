import type { Meta, StoryObj } from '@storybook/react-vite';

import { SegmentedMeter, SegmentedProgress, SegmentedTrack } from './SegmentedBar';

const meta = {
  title: 'Content/SegmentedBar',
  component: SegmentedMeter,
  args: { 'aria-label': 'Weekly limit usage', value: 38, valueLabel: '38% used' },
} satisfies Meta<typeof SegmentedMeter>;

export default meta;
type Story = StoryObj<typeof meta>;

const column = { display: 'grid', gap: 'var(--space-4)', maxWidth: 360 } as const;

const row = {
  display: 'grid',
  gridTemplateColumns: '6rem minmax(0, 1fr) 3rem',
  alignItems: 'center',
  gap: 'var(--space-3)',
  fontVariantNumeric: 'tabular-nums',
} as const;

const READINGS = [
  { label: '5-hour', value: 38, color: 'var(--teal)' },
  { label: 'Weekly', value: 87, color: 'var(--yellow)' },
  { label: 'Monthly', value: 96, color: 'var(--red)' },
];

export const Readings: Story = {
  render: () => (
    <div style={column}>
      {READINGS.map(({ label, value, color }) => (
        <div key={label} style={{ ...row, color }}>
          <span aria-hidden="true">{label}</span>
          <SegmentedMeter
            aria-label={`${label} usage`}
            value={value}
            valueLabel={`${value}% used`}
          />
          <strong aria-hidden="true">{value}%</strong>
        </div>
      ))}
    </div>
  ),
};

export const Large: Story = {
  args: { size: 'large', value: 62, valueLabel: '62% used', color: 'var(--teal)' },
  render: (args) => (
    <div style={{ maxWidth: 520 }}>
      <SegmentedMeter {...args} />
    </div>
  ),
};

export const Progress: Story = {
  render: () => (
    <div style={column}>
      <SegmentedProgress
        aria-label="Downloading language server"
        value={62}
        valueLabel="62 of 100 MB"
        color="var(--accent)"
      />
      <SegmentedProgress
        aria-label="Indexing workspace files"
        isIndeterminate
        color="var(--accent)"
      />
    </div>
  ),
};

export const Skeleton: Story = {
  render: () => (
    <div style={column}>
      <SegmentedTrack />
      <SegmentedTrack size="large" />
    </div>
  ),
};
