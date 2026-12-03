import type { Meta, StoryObj } from '@storybook/react-vite';
import { Label, Meter, ProgressBar } from 'react-aria-components';

const meterColor = (percent: number) => {
  if (percent >= 90) return 'var(--danger)';

  if (percent >= 75) return 'var(--warning)';

  return 'var(--accent)';
};

const MeterRow = ({ label, value, detail }: { label: string; value: number; detail: string }) => (
  <Meter
    value={value}
    minValue={0}
    maxValue={100}
    valueLabel={`${value}%, ${detail}`}
    style={{ display: 'grid', gap: 'var(--space-1)' }}
  >
    {({ percentage }) => (
      <>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 'var(--text-sm)',
          }}
        >
          <Label>{label}</Label>
          <span style={{ color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>
            {value}% ({detail})
          </span>
        </div>
        <div
          style={{
            height: 8,
            overflow: 'hidden',
            borderRadius: 'var(--radius-pill)',
            background: 'var(--panel-light)',
          }}
        >
          <div
            style={{
              width: `${percentage}%`,
              height: '100%',
              borderRadius: 'inherit',
              background: meterColor(percentage),
            }}
          />
        </div>
      </>
    )}
  </Meter>
);

const meta = {
  title: 'Content/Meter & ProgressBar',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const MeterLevels: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 'var(--space-4)', maxWidth: 360 }}>
      <MeterRow label="CPU" value={28} detail="2.2 of 8 cores" />
      <MeterRow label="Memory" value={78} detail="12.5 of 16 GB" />
      <MeterRow label="Disk" value={94} detail="470 of 500 GB" />
    </div>
  ),
};

export const DeterminateProgress: Story = {
  render: () => (
    <ProgressBar
      value={62}
      minValue={0}
      maxValue={100}
      valueLabel="62 of 100 MB"
      style={{ display: 'grid', gap: 'var(--space-2)', maxWidth: 360 }}
    >
      {({ percentage, valueText }) => (
        <>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 'var(--text-sm)',
            }}
          >
            <Label>Downloading language server</Label>
            <span style={{ color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>
              {valueText}
            </span>
          </div>
          <div
            style={{
              height: 6,
              overflow: 'hidden',
              borderRadius: 'var(--radius-pill)',
              background: 'var(--panel-light)',
            }}
          >
            <div
              style={{
                width: `${percentage ?? 0}%`,
                height: '100%',
                borderRadius: 'inherit',
                background: 'var(--accent)',
              }}
            />
          </div>
        </>
      )}
    </ProgressBar>
  ),
};

export const IndeterminateProgress: Story = {
  render: () => (
    <ProgressBar isIndeterminate style={{ display: 'grid', gap: 'var(--space-2)', maxWidth: 360 }}>
      <Label style={{ fontSize: 'var(--text-sm)' }}>Indexing workspace files</Label>
      <div
        style={{
          height: 6,
          overflow: 'hidden',
          borderRadius: 'var(--radius-pill)',
          background: 'var(--panel-light)',
        }}
      >
        <div
          style={{
            width: '40%',
            height: '100%',
            borderRadius: 'inherit',
            background: 'var(--accent)',
          }}
        />
      </div>
    </ProgressBar>
  ),
};
