import { skeleton, TextBone } from '@visor/ui/feedback/Skeleton';
import type { FC, ReactNode } from 'react';

export type Total = {
  label: string;
  value: string;
  words?: boolean;
  detail?: ReactNode;
  tone?: 'up' | 'good';
};

export const UsageTotals: FC<{ totals: readonly Total[] }> = ({ totals }) => (
  <dl className="usage-totals" aria-label="Totals">
    {totals.map(({ label, value, words, detail, tone }) => (
      <div key={label} className="usage-total">
        <dt>{label}</dt>
        <dd className="usage-total-value" data-words={words || undefined}>
          {value}
        </dd>
        {detail && (
          <dd className="usage-total-detail" data-tone={tone}>
            {detail}
          </dd>
        )}
      </div>
    ))}
  </dl>
);

export const TotalsSkeleton: FC<{ labels: readonly string[] }> = ({ labels }) => (
  <dl className="usage-totals" {...skeleton('Reading usage')}>
    {labels.map((label) => (
      <div key={label} className="usage-total">
        <dt>{label}</dt>
        <dd className="usage-total-value">
          <TextBone text="$000.00" />
        </dd>
        <dd className="usage-total-detail">
          <TextBone text="+00% on the 30 days before" />
        </dd>
      </div>
    ))}
  </dl>
);
