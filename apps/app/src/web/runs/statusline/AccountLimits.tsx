import {
  formatLimitAmount,
  formatUsageAmount,
  type ProviderUsageAccount,
  type ProviderUsageErrorReason,
  type ProviderUsageSnapshot,
  usageAccountLabel,
  usageWindowKind,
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
import { usageColor } from './color';
import { limitsLabel } from './format';
import { usageMeters } from './usage-warning';
import '../assets/account-limits.css';

const WINDOW_ICONS = { clock: Clock, calendar: CalendarDays, credits: Coins, gauge: Gauge };

const windowIcon = (label: string) => {
  const Icon = WINDOW_ICONS[usageWindowKind(label)];

  return <Icon size={14} aria-hidden="true" />;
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
  'cli-outdated': 'The visor that reads usage is older than this Visor. Rebuild it.',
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
    {formatLimitAmount(limit.amount) && (
      <p className="limits-amount">{formatLimitAmount(limit.amount)}</p>
    )}
  </div>
);

type ReadingsProps = { readings: NonNullable<ProviderUsageAccount['readings']> };

// Balances, spend and the like, each in its own unit, apart from the limits.
const Readings: React.FC<ReadingsProps> = ({ readings }) => (
  <dl className="limits-readings">
    {readings.map((reading) => (
      <div key={reading.label}>
        <dt>{reading.label}</dt>
        <dd>{formatUsageAmount(reading.value, reading.unit, reading.currency)}</dd>
      </div>
    ))}
  </dl>
);

const REASONS: Record<ProviderUsageErrorReason, string> = {
  network: 'the provider couldn’t be reached',
  timeout: 'the provider took too long to answer',
  'rate-limited': 'the provider is limiting reads for now',
  'provider-error': 'the provider answered with an error',
};

// Why the reading shown is old, when the last read said.
const staleText = (reason?: ProviderUsageErrorReason) =>
  reason ? `Usage may be out of date: ${REASONS[reason]}.` : 'Usage may be out of date.';

type AccountLimitProps = { account: ProviderUsageAccount; globalStale: boolean };

const AccountLimit: React.FC<AccountLimitProps> = ({ account, globalStale }) => (
  <section className="limits-account" aria-label="Usage windows">
    {account.stale && !globalStale && (
      <p className="limits-stale">{staleText(account.errorReason)}</p>
    )}
    {account.errorCode === 'SIGN_IN_REQUIRED' && (
      <p className="runtime-feedback-error">Sign in again to read this account’s usage.</p>
    )}
    {account.status === 'error' && account.errorCode !== 'SIGN_IN_REQUIRED' && (
      <p className="runtime-feedback-error">
        {account.errorReason
          ? `Usage unavailable for now: ${REASONS[account.errorReason]}.`
          : 'Usage unavailable for this account.'}
      </p>
    )}
    {account.status === 'not-configured' && <p className="limits-state">No account configured.</p>}
    <div className="limits-windows">
      {account.limits.map((limit, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Limit windows keep their order; the labels can repeat.
        <LimitWindow key={`${limit.label}:${index}`} limit={limit} />
      ))}
    </div>
    {account.readings?.length ? <Readings readings={account.readings} /> : null}
    {account.banked && <p className="limits-banked">{bankedLabel(account.banked)}</p>}
    {account.limits.length === 0 && !account.readings?.length && account.status === 'success' && (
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
        {usage.reason === 'cli-outdated' && usage.cliPath
          ? `The visor at ${usage.cliPath} is older than this Visor. Rebuild it.`
          : usage.reason
            ? UNAVAILABLE_REASONS[usage.reason]
            : 'Account usage is unavailable for this provider.'}
      </p>
    )}
    {usage?.state === 'loading' && !usage.account && (
      <p className="limits-state" role="status">
        Loading usage…
      </p>
    )}
    {usage?.state === 'error' && !usage.account && (
      <p className="runtime-feedback-error">
        Couldn’t refresh usage. Visor tries again in a few minutes.
      </p>
    )}
    {stale && (
      <p className="limits-stale" role="status">
        {staleText(usage?.account?.errorReason)}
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

  const provider = usage?.providerId ? usageAccountLabel(usage.providerId) : 'Account limits';

  return (
    <>
      <Heading slot="title">
        {usage?.providerId && <ProviderIcon provider={usage.providerId} size={18} />}
        {provider}
        {usage?.account?.accountName && (
          <span className="limits-account-name">{usage.account.accountName}</span>
        )}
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

type LimitsSummaryProps = {
  usage?: ProviderUsageSnapshot;
  meters: ReturnType<typeof usageMeters>['meters'];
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
          data-peak={index === peakIndex || undefined}
          data-session={/hour|minute|session/i.test(limit.label) || undefined}
          style={{ color: stale ? 'var(--muted)' : usageColor(limit.percentage) }}
          key={`${limit.label}:${index}`}
        >
          {windowIcon(limit.label)}
          <span>{Math.round(limit.percentage)}%</span>
        </span>
      ))}
    </span>
  );
};

type AccountLimitsProps = AccountLimitsContentProps;

export const AccountLimits: React.FC<AccountLimitsProps> = ({ usage, unavailableReason }) => {
  const account = usage?.account;
  const { meters, primary, near } = usageMeters(usage);
  const peak = primary?.percentage ?? null;
  const peakIndex = meters.findIndex((limit) => limit.label === primary?.label);
  const stale = usage?.state !== 'loading' && (usage?.stale || account?.stale);

  const summary = meters.length
    ? `${meters.map((limit) => `${limit.label}: ${formatPercent(limit.percentage)}% used`).join(', ')}${stale ? ' · stale' : ''}`
    : limitsLabel(usage);

  return (
    <div
      className="runtime-segment runtime-select runtime-quota"
      data-warning={near || undefined}
      style={{ color: stale ? 'var(--muted)' : usageColor(peak) }}
    >
      <DialogTrigger>
        <Button className="runtime-control" aria-label={`Provider account limits: ${summary}`}>
          {!meters.length && <CalendarDays size={15} />}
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
