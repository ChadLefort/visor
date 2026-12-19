import { skeleton, TextBone, wave } from '@visor/ui/feedback/Skeleton';
import type { FC, ReactNode } from 'react';

export type Total = {
  label: string;
  value: string;
  words?: boolean;
  detail?: ReactNode;
  tone?: 'up' | 'good';
};

export type TotalBone = {
  label: string;
  value: string;
  detail: string;
  words?: boolean;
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

export const TotalsSkeleton: FC<{ totals: readonly TotalBone[] }> = ({ totals }) => (
  <dl className="usage-totals" {...skeleton('Reading usage')}>
    {totals.map(({ label, value, detail, words }, index) => (
      <div key={label} className="usage-total" style={wave(index)}>
        <dt>{label}</dt>
        <dd className="usage-total-value" data-words={words || undefined}>
          <TextBone text={value} />
        </dd>
        <dd className="usage-total-detail">
          <TextBone text={detail} />
        </dd>
      </div>
    ))}
  </dl>
);
