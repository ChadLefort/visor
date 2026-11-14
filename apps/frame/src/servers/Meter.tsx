import { formatPercent, meterTone } from '@visor/shared/integrations/beszel-format';

// The bar's fill: the first series' blue, yellow from 80% and red from 90%.
const FILLS = {
  normal: 'var(--series-first)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
} as const;

/** A reading out of 100 in words and as a bar, yellow from 80% and red from 90%, with what it counts beneath. */
export const Meter = ({
  label,
  short = label,
  percent,
  detail,
  look,
}: {
  label: string;
  /** The server card's spacing and type, when it's on one; its own screen keeps the defaults. */
  look?: { columns?: string; columnGap?: string; value?: string } | undefined;
  /** What it says where there's little room, like Mem. */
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
