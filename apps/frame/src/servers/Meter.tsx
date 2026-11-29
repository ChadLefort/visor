import { formatPercent, meterTone } from '@visor/shared/integrations/beszel-format';

const FILLS = {
  normal: 'var(--series-first)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
} as const;

export const Meter = ({
  label,
  short = label,
  percent,
  detail,
  look,
}: {
  label: string;
  look?: { columns?: string; columnGap?: string; value?: string } | undefined;
  short?: string;
  percent: number;
  detail?: string | undefined;
}) => {
  const value = Math.min(100, Math.max(0, percent));

  return (
    <span
      className="sv-meter"
      style={{ gridTemplateColumns: look?.columns, columnGap: look?.columnGap }}
    >
      <span className="sv-meter-label">{short}</span>
      <span className="sv-track" aria-hidden="true">
        <span style={{ width: `${value}%`, background: FILLS[meterTone(percent)] }} />
      </span>
      <span className="sv-meter-value" style={{ fontSize: look?.value }}>
        {formatPercent(percent)}
      </span>
      {detail && <span className="sv-meter-detail">{detail}</span>}
    </span>
  );
};
