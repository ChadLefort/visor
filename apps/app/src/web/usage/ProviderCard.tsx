import { Link } from '@tanstack/react-router';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { usageAccountLabel } from '@visor/shared/models/provider-usage';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { costLabel } from '@visor/shared/models/session-usage';
import { DEFAULT_USAGE_RANGE } from '@visor/shared/models/usage-history';
import type { UsageHistory, UsageRange } from '@visor/shared/models/usage-history';
import { formatTokens } from '@visor/shared/models/usage-labels';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { ChevronRight } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';

import { formatPercent } from '~/web/runs/statusline/account-limit-format';
import { AccountLimit, UsageNotices } from '~/web/runs/statusline/AccountLimits';
import { usageColor } from '~/web/runs/statusline/color';
import { Sparkline } from '~/web/shared/charts/Sparkline';
import { useNow } from '~/web/shared/useNow';

import { totalTokens } from './format';

const RING_RADIUS = 9;

const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const UsageRing: FC<{ percent: number }> = ({ percent }) => (
  <span className="usage-ring" style={{ color: usageColor(percent) }} aria-hidden="true">
    <svg viewBox="0 0 24 24" width="24" height="24">
      <circle cx="12" cy="12" r={RING_RADIUS} className="usage-ring-track" />
      <circle
        cx="12"
        cy="12"
        r={RING_RADIUS}
        className="usage-ring-fill"
        strokeDasharray={`${(Math.min(100, percent) / 100) * RING_LENGTH} ${RING_LENGTH}`}
      />
    </svg>
    {formatPercent(percent)}%
  </span>
);

type ProviderSpend = UsageHistory['providers'][number];

type SpendStripProps = { spend: ProviderSpend; tone: string; days: number };

const SpendStrip: FC<SpendStripProps> = ({ spend, tone, days }) => (
  <footer className="usage-card-spend">
    <p>
      <strong>{costLabel(spend.spend.cost)}</strong>
      <span>
        {formatTokens(totalTokens(spend.spend))} tokens · {days} days
      </span>
    </p>
    <Sparkline
      values={spend.dailyCost}
      max={Math.max(0, ...spend.dailyCost)}
      height={40}
      className="usage-spark"
      style={cssVars({ '--ts-chart-1': tone })}
      label={`${spend.label} spend by day`}
    />
  </footer>
);

export type ProviderCardProps = {
  provider: string;
  usage?: ProviderUsageSnapshot;
  spend?: ProviderSpend;
  tone: string;
  range: UsageRange;
  days: number;
};

export const ProviderCard: FC<ProviderCardProps> = ({
  provider,
  usage,
  spend,
  tone,
  range,
  days,
}) => {
  const heading = useId();
  const now = useNow(5000);
  const label = usageAccountLabel(provider);
  const peak = usage?.primary?.percentage;
  const refreshing = usage?.state === 'loading';
  const stale = !refreshing && Boolean(usage?.stale);

  return (
    <li className="usage-card" aria-labelledby={heading}>
      <header className="usage-card-head">
        <ProviderIcon provider={provider} size={20} />
        <div className="usage-card-title">
          <h3 id={heading}>{label}</h3>
          {usage?.account?.accountName && <span>{usage.account.accountName}</span>}
        </div>
        {peak !== undefined && <UsageRing percent={peak} />}
        <Link
          to="/usage/$provider"
          params={{ provider }}
          search={range === DEFAULT_USAGE_RANGE ? {} : { span: range }}
          className="usage-card-link"
          aria-label={`${label} details`}
        >
          Details <ChevronRight size={14} aria-hidden="true" />
        </Link>
      </header>
      {usage && (
        <div className="usage-card-limits limits-dialog">
          <UsageNotices usage={usage} stale={stale} now={now} />
          {usage.account && (
            <AccountLimit account={usage.account} globalStale={stale || refreshing} now={now} />
          )}
        </div>
      )}
      {spend && <SpendStrip spend={spend} tone={tone} days={days} />}
    </li>
  );
};
