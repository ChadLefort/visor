import { providerLabel } from '@visor/shared/models/model-availability';
import type {
  ProviderUsageAccount,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { CalendarDays, ChevronDown, Clock, Coins, Gauge } from 'lucide-react';
import type * as React from 'react';
import { Dialog, DialogTrigger, Heading, Meter, Popover } from 'react-aria-components';

import { useNow } from '@/web/shared/useNow';

import {
  bankedLabel,
  formatPercent,
  limitReset,
  usageUpdatedLabel,
  windowLabel,
} from './account-limit-format';
import { nearLimit, usageColor } from './color';
import { limitsLabel } from './format';
import '../assets/account-limits.css';

// An icon for each kind of window: hours, days and weeks, or paid credits.
const windowIcon = (label: string) => {
  if (/hour|minute/i.test(label)) return <Clock size={14} aria-hidden="true" />;

  if (/week|day|month/i.test(label)) return <CalendarDays size={14} aria-hidden="true" />;

  return /extra|credit|usage/i.test(label) ? (
    <Coins size={14} aria-hidden="true" />
  ) : (
    <Gauge size={14} aria-hidden="true" />
  );
};

const WindowName: React.FC<{ label: string }> = ({ label }) => (
  <span className="limits-window-name">
    {windowIcon(label)}
    <span>{windowLabel(label)}</span>
  </span>
);

const UNAVAILABLE_REASONS: Record<NonNullable<ProviderUsageSnapshot['reason']>, string> = {
  'provider-not-selected': 'No provider selected.',
  'unsupported-provider': 'Account limits are unavailable for this provider.',
  'adapter-not-configured': 'Configure the usage adapter in Settings.',
  'account-not-configured': 'No account configured for this provider.',
  'no-limits-reported': 'No usage percentages reported.',
  closed: 'Usage reader restarting. Try again shortly.',
};

type LimitWindowProps = { limit: ProviderUsageAccount['limits'][number] };

const LimitWindow: React.FC<LimitWindowProps> = ({ limit }) => (
  <div className="limits-window">
    {limit.percentage === null ? (
      <div className="limits-window-unknown">
        <WindowName label={limit.label} />
        <span className="limits-meta">Not reported</span>
      </div>
    ) : (
      <Meter
        className="limits-window-meter"
        style={{ color: usageColor(limit.percentage) }}
        value={limit.percentage}
        maxValue={Math.max(100, limit.percentage)}
        aria-label={`${limit.label} usage`}
        valueLabel={`${formatPercent(limit.percentage)}% used`}
      >
        <div className="limits-window-row" aria-hidden="true">
          <WindowName label={limit.label} />
          <div className="limits-window-track">
            <span style={{ width: `${Math.min(100, limit.percentage)}%` }} />
          </div>
          <strong>{formatPercent(limit.percentage)}%</strong>
        </div>
      </Meter>
    )}
    <p className="limits-reset">{limitReset(limit)}</p>
  </div>
);

type AccountLimitProps = { account: ProviderUsageAccount; globalStale: boolean };

const AccountLimit: React.FC<AccountLimitProps> = ({ account, globalStale }) => (
  <section className="limits-account" aria-label="Usage windows">
    {account.stale && !globalStale && <p className="limits-stale">Usage may be out of date.</p>}
    {account.errorCode === 'SIGN_IN_REQUIRED' && (
      <p className="runtime-feedback-error">Sign in again to read this account’s usage.</p>
    )}
    {account.status === 'error' && account.errorCode !== 'SIGN_IN_REQUIRED' && (
      <p className="runtime-feedback-error">Usage unavailable for this account.</p>
    )}
    {account.status === 'not-configured' && <p className="limits-state">No account configured.</p>}
    <div className="limits-windows">
      {account.limits.map((limit, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Limit windows keep their order; the labels can repeat.
        <LimitWindow key={`${limit.label}:${index}`} limit={limit} />
      ))}
    </div>
    {account.banked && <p className="limits-banked">{bankedLabel(account.banked)}</p>}
    {account.limits.length === 0 && account.status === 'success' && (
      <p className="limits-state">No limits reported.</p>
    )}
  </section>
);

type UsageNoticesProps = { usage?: ProviderUsageSnapshot; stale?: boolean };

const UsageNotices: React.FC<UsageNoticesProps> = ({ usage, stale }) => (
  <>
    {!usage && <p className="limits-state">Account usage is unavailable.</p>}
    {usage?.state === 'unavailable' && (
      <p className="limits-state">
        {usage.reason
          ? UNAVAILABLE_REASONS[usage.reason]
          : 'Account usage is unavailable for this provider.'}
      </p>
    )}
    {usage?.state === 'loading' && !usage.account && (
      <p className="limits-state" role="status">
        Loading usage…
      </p>
    )}
    {usage?.state === 'error' && (
      <p className="runtime-feedback-error">
        Couldn’t refresh usage. Check the adapter in Settings.
      </p>
    )}
    {stale && (
      <p className="limits-stale" role="status">
        Usage may be out of date.
      </p>
    )}
  </>
);

type AccountLimitsContentProps = { usage?: ProviderUsageSnapshot; unavailableReason: string };

export const AccountLimitsContent: React.FC<AccountLimitsContentProps> = ({ usage }) => {
  const now = useNow(5000);
  // A refresh marks every account stale until it lands; the last result stays as it was.
  const refreshing = usage?.state === 'loading';
  const stale = !refreshing && usage?.stale;

  const provider = usage?.providerId ? providerLabel(usage.providerId) : 'Account limits';

  return (
    <>
      <Heading slot="title">
        {usage?.providerId && <ProviderIcon provider={usage.providerId} size={18} />}
        {provider}
      </Heading>
      <UsageNotices usage={usage} stale={stale} />

      {usage?.account && (
        <AccountLimit account={usage.account} globalStale={Boolean(stale) || refreshing} />
      )}
      {usage?.observedAt && (
        <p className="limits-updated">{usageUpdatedLabel(usage.observedAt, now)}</p>
      )}
    </>
  );
};

type LimitMeter = { label: string; percentage: number };

type LimitsSummaryProps = {
  usage?: ProviderUsageSnapshot;
  meters: LimitMeter[];
  peakIndex: number;
  stale?: boolean;
};

const LimitsSummary: React.FC<LimitsSummaryProps> = ({ usage, meters, peakIndex, stale }) => {
  if (!meters.length)
    return (
      <>
        <span className="limits-summary">{limitsLabel(usage)}</span>
        <span className="limits-summary-compact" aria-hidden="true">
          {usage?.state === 'loading' ? '…' : usage?.state === 'ready' ? 'Limits' : 'n/a'}
        </span>
      </>
    );

  return (
    <span className="limits-meter-group" aria-hidden="true">
      {meters.map((limit, index) => (
        <span
          className="limits-meter-item"
          data-stale={stale || undefined}
          data-peak={index === peakIndex || undefined}
          style={{ color: usageColor(limit.percentage) }}
          key={`${limit.label}:${index}`}
        >
          <span>{Math.round(limit.percentage)}%</span>
        </span>
      ))}
    </span>
  );
};

type AccountLimitsProps = AccountLimitsContentProps;

export const AccountLimits: React.FC<AccountLimitsProps> = ({ usage, unavailableReason }) => {
  const account = usage?.account;

  const windows =
    account?.status === 'success'
      ? account.limits.flatMap((limit) =>
          limit.percentage === null ? [] : [{ label: limit.label, percentage: limit.percentage }],
        )
      : [];

  // The time windows, such as 5-hour and weekly, and paid extra usage when the account has it.
  const meters = windows.slice(0, 3);
  const peak = meters.length ? Math.max(...meters.map((limit) => limit.percentage)) : null;
  const peakIndex = meters.findIndex((limit) => limit.percentage === peak);
  const stale = usage?.state !== 'loading' && (usage?.stale || account?.stale);

  const summary = meters.length
    ? `${meters.map((limit) => `${limit.label}: ${formatPercent(limit.percentage)}% used`).join(', ')}${stale ? ' · stale' : ''}`
    : limitsLabel(usage);

  return (
    <div
      className="runtime-segment runtime-select runtime-quota"
      data-warning={nearLimit(peak) || undefined}
      style={{ color: usageColor(peak) }}
    >
      <DialogTrigger>
        <Button className="runtime-control" aria-label={`Provider account limits: ${summary}`}>
          <CalendarDays size={15} />
          <LimitsSummary usage={usage} meters={meters} peakIndex={peakIndex} stale={stale} />
          <ChevronDown size={14} />
        </Button>
        <Popover className="runtime-options limits-popover" placement="top end" offset={7}>
          <Dialog className="limits-dialog">
            <AccountLimitsContent usage={usage} unavailableReason={unavailableReason} />
          </Dialog>
        </Popover>
      </DialogTrigger>
    </div>
  );
};
