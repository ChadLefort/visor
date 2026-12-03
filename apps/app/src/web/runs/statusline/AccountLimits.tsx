import {
  nearUsageLimit,
  usageAccountLabel,
  usageWindowKind,
} from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageErrorReason,
  ProviderUsageLimitKind,
  ProviderUsageShownAccount,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { bankedLabel, usageStaleLabel, windowLabel } from '@visor/shared/models/usage-labels';
import { Button } from '@visor/ui/controls/controls';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { CalendarDays, ChevronDown, Clock, Coins, Gauge } from 'lucide-react';
import type * as React from 'react';
import { Dialog, DialogTrigger, Heading, Meter, Popover } from 'react-aria-components';

import { useNow } from '~/web/shared/useNow';

import { formatPercent, limitReset } from './account-limit-format';
import { usageColor } from './color';
import { limitsLabel } from './format';
import '../assets/account-limits.css';

const WINDOW_ICONS = { clock: Clock, calendar: CalendarDays, credits: Coins, gauge: Gauge };

type UsageWindow = { label: string; kind: ProviderUsageLimitKind; windowMinutes?: number };

const windowIcon = (limit: UsageWindow) => {
  const Icon = WINDOW_ICONS[usageWindowKind(limit)];

  return <Icon size={14} aria-hidden="true" />;
};

const WindowName: React.FC<{ limit: UsageWindow }> = ({ limit }) => (
  <span className="limits-window-name">
    {windowIcon(limit)}
    <span>{windowLabel(limit.label)}</span>
  </span>
);

const UNAVAILABLE_REASONS: Record<
  NonNullable<ProviderUsageSnapshot['reason']>,
  (usage: ProviderUsageSnapshot) => string
> = {
  'provider-not-selected': () => 'No provider selected.',
  'unsupported-provider': () => 'Account limits are unavailable for this provider.',
  'adapter-not-configured': () => 'This build of Visor reads no account usage.',
  'account-not-configured': () => 'No account configured for this provider.',
  'no-limits-reported': () => 'No usage percentages reported.',
  closed: () => 'Usage reader restarting. Try again shortly.',
  'cli-outdated': ({ cliPath }) =>
    `The visor ${cliPath ? `at ${cliPath}` : 'that reads usage'} is older than this Visor. Rebuild it.`,
};

type LimitWindowProps = { limit: ProviderUsageShownAccount['limits'][number] };

const LimitWindow: React.FC<LimitWindowProps> = ({ limit }) => (
  <div className="limits-window">
    {limit.percentage === null ? (
      <div className="limits-window-unknown">
        <WindowName limit={limit} />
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
          <WindowName limit={limit} />
          <div className="limits-window-track">
            <span style={{ width: `${Math.min(100, limit.percentage)}%` }} />
          </div>
          <strong>{formatPercent(limit.percentage)}%</strong>
        </div>
      </Meter>
    )}
    <p className="limits-reset">{limitReset(limit)}</p>
    {limit.amountLabel && <p className="limits-amount">{limit.amountLabel}</p>}
  </div>
);

type ReadingsProps = { readings: NonNullable<ProviderUsageShownAccount['readings']> };

const Readings: React.FC<ReadingsProps> = ({ readings }) => (
  <dl className="limits-readings">
    {readings.map((reading) => (
      <div key={reading.label}>
        <dt>{reading.label}</dt>
        <dd>{reading.valueLabel}</dd>
      </div>
    ))}
  </dl>
);

const REASONS: Record<ProviderUsageErrorReason, string> = {
  network: 'the provider couldn’t be reached',
  timeout: 'the provider took too long to answer',
  'rate-limited': 'the provider is limiting reads for now',
  'provider-error': 'the provider answered with an error',
  'needs-cli': 'install or update the provider’s CLI to see it',
};

const staleText = (
  observedAt: string | null | undefined,
  now: number,
  reason?: ProviderUsageErrorReason,
) => `${usageStaleLabel(observedAt, now)}${reason ? `: ${REASONS[reason]}` : ''}.`;

type AccountLimitProps = { account: ProviderUsageShownAccount; globalStale: boolean; now: number };

const AccountLimit: React.FC<AccountLimitProps> = ({ account, globalStale, now }) => (
  <section className="limits-account" aria-label="Usage windows">
    {account.stale && !globalStale && (
      <p className="limits-stale">{staleText(account.observedAt, now, account.errorReason)}</p>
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

type UsageNoticesProps = { usage?: ProviderUsageSnapshot; stale?: boolean; now: number };

const UsageNotices: React.FC<UsageNoticesProps> = ({ usage, stale, now }) => (
  <>
    {!usage && <p className="limits-state">Account usage is unavailable.</p>}
    {usage?.state === 'unavailable' && (
      <p className="limits-state">
        {usage.reason
          ? UNAVAILABLE_REASONS[usage.reason](usage)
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
        {staleText(usage?.observedAt, now, usage?.account?.errorReason)}
      </p>
    )}
  </>
);

type AccountLimitsContentProps = { usage?: ProviderUsageSnapshot };

export const AccountLimitsContent: React.FC<AccountLimitsContentProps> = ({ usage }) => {
  const now = useNow(5000);
  const refreshing = usage?.state === 'loading';
  const stale = !refreshing && usage?.stale;

  const provider = usage?.providerId ? usageAccountLabel(usage.providerId) : 'Account limits';

  return (
    <>
      <Heading slot="title">
        {usage?.providerId && <ProviderIcon provider={usage.providerId} size={18} />}
        <span className="limits-provider">{provider}</span>
        {usage?.account?.accountName && (
          <span className="limits-account-name">{usage.account.accountName}</span>
        )}
      </Heading>
      <UsageNotices usage={usage} stale={stale} now={now} />

      {usage?.account && (
        <AccountLimit
          account={usage.account}
          globalStale={Boolean(stale) || refreshing}
          now={now}
        />
      )}
    </>
  );
};

type LimitsSummaryProps = { usage?: ProviderUsageSnapshot; peakIndex: number; stale?: boolean };

const LimitsSummary: React.FC<LimitsSummaryProps> = ({ usage, peakIndex, stale }) => {
  const meters = usage?.meters ?? [];

  if (!meters.length) {
    return (
      <>
        <span className="limits-summary" aria-hidden="true">
          {limitsLabel(usage)}
        </span>
        <span className="limits-summary-compact" aria-hidden="true">
          {usage?.state === 'loading' ? '…' : usage?.state === 'ready' ? 'Limits' : 'n/a'}
        </span>
      </>
    );
  }

  return (
    <span className="limits-meter-group" aria-hidden="true">
      {meters.map((limit, index) => (
        <span
          className="limits-meter-item"
          data-peak={index === peakIndex || undefined}
          data-session={usageWindowKind(limit) === 'clock' || undefined}
          style={{ color: stale ? 'var(--muted)' : usageColor(limit.percentage) }}
          key={`${limit.label}:${index}`}
        >
          {windowIcon(limit)}
          <span>{Math.round(limit.percentage)}%</span>
        </span>
      ))}
    </span>
  );
};

type AccountLimitsProps = AccountLimitsContentProps;

export const AccountLimits: React.FC<AccountLimitsProps> = ({ usage }) => {
  const account = usage?.account;
  const meters = usage?.meters ?? [];
  const primary = usage?.primary;
  const peak = primary?.percentage ?? null;

  const near = nearUsageLimit(peak);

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
        <Button className="runtime-control">
          <span className="sr-only">{`Provider account limits: ${summary}`}</span>
          {!meters.length && <CalendarDays size={15} />}
          <LimitsSummary usage={usage} peakIndex={peakIndex} stale={stale} />
          <ChevronDown size={14} />
        </Button>
        <Popover className="runtime-options limits-popover" placement="top end" offset={7}>
          <Dialog className="limits-dialog">
            <AccountLimitsContent usage={usage} />
          </Dialog>
        </Popover>
      </DialogTrigger>
    </div>
  );
};
