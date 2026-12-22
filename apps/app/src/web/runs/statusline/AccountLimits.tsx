import {
  narrowMeter,
  usageAccountLabel,
  usageWindowKind,
} from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageErrorReason,
  ProviderUsageLimitKind,
  ProviderUsageShownAccount,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import {
  bankedLabel,
  limitsLabel,
  unavailableText,
  USAGE_WORDS,
  usageStaleLabel,
  windowLabel,
} from '@visor/shared/models/usage-labels';
import { SegmentedMeter } from '@visor/ui/feedback/SegmentedBar';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { CalendarDays, ChevronDown, Clock, Coins, Gauge } from 'lucide-react';
import type * as React from 'react';
import { Button, Dialog, DialogTrigger, Heading, Popover } from 'react-aria-components';

import { useNow } from '~/web/shared/useNow';

import { formatPercent, limitReset } from './account-limit-format';
import { usageColor } from './color';
import '../assets/account-limits.css';

const WINDOW_ICONS = { clock: Clock, calendar: CalendarDays, credits: Coins, gauge: Gauge };

type UsageWindow = { label: string; kind: ProviderUsageLimitKind; windowMinutes?: number };

const windowIcon = (limit: UsageWindow) => {
  const Icon = WINDOW_ICONS[usageWindowKind(limit)];

  return <Icon size={14} aria-hidden="true" />;
};

type WindowNameProps = { limit: UsageWindow; 'aria-hidden'?: boolean };

const WindowName: React.FC<WindowNameProps> = ({ limit, ...hidden }) => (
  <span className="limits-window-name" {...hidden}>
    {windowIcon(limit)}
    <span>{windowLabel(limit.label)}</span>
  </span>
);

type LimitWindowProps = { limit: ProviderUsageShownAccount['limits'][number] };

const LimitWindow: React.FC<LimitWindowProps> = ({ limit }) => (
  <div className="limits-window">
    {limit.percentage === null ? (
      <div className="limits-window-unknown">
        <WindowName limit={limit} />
        <span className="limits-meta">Not reported</span>
      </div>
    ) : (
      <div className="limits-window-row" style={{ color: usageColor(limit.percentage) }}>
        <WindowName limit={limit} aria-hidden />
        <SegmentedMeter
          className="limits-window-track"
          value={limit.percentage}
          maxValue={Math.max(100, limit.percentage)}
          aria-label={`${limit.label} usage`}
          valueLabel={`${formatPercent(limit.percentage)}% used`}
        />
        <strong aria-hidden="true">{formatPercent(limit.percentage)}%</strong>
      </div>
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

const staleText = (
  observedAt: string | null | undefined,
  now: number,
  reason?: ProviderUsageErrorReason,
) => `${usageStaleLabel(observedAt, now)}${reason ? `: ${USAGE_WORDS.reasons[reason]}` : ''}.`;

type AccountLimitProps = { account: ProviderUsageShownAccount; globalStale: boolean; now: number };

export const AccountLimit: React.FC<AccountLimitProps> = ({ account, globalStale, now }) => (
  <section className="limits-account" aria-label="Usage windows">
    {account.stale && !globalStale && (
      <p className="limits-stale">{staleText(account.observedAt, now, account.errorReason)}</p>
    )}
    {account.errorCode === 'SIGN_IN_REQUIRED' && (
      <p className="runtime-feedback-error">{USAGE_WORDS.signIn}</p>
    )}
    {account.status === 'error' && account.errorCode !== 'SIGN_IN_REQUIRED' && (
      <p className="runtime-feedback-error">
        {account.errorReason
          ? USAGE_WORDS.failedFor.replace('{reason}', USAGE_WORDS.reasons[account.errorReason])
          : USAGE_WORDS.failed}
      </p>
    )}
    {account.status === 'not-configured' && (
      <p className="limits-state">{USAGE_WORDS.notConfigured}</p>
    )}
    <div className="limits-windows">
      {account.limits.map((limit, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Limit windows keep their order; the labels can repeat.
        <LimitWindow key={`${limit.label}:${index}`} limit={limit} />
      ))}
    </div>
    {account.readings?.length ? <Readings readings={account.readings} /> : null}
    {account.banked && <p className="limits-banked">{bankedLabel(account.banked)}</p>}
    {account.limits.length === 0 && !account.readings?.length && account.status === 'success' && (
      <p className="limits-state">{USAGE_WORDS.noLimits}</p>
    )}
  </section>
);

type UsageNoticesProps = { usage?: ProviderUsageSnapshot; stale?: boolean; now: number };

export const UsageNotices: React.FC<UsageNoticesProps> = ({ usage, stale, now }) => (
  <>
    {!usage && <p className="limits-state">{USAGE_WORDS.unread}</p>}
    {usage?.state === 'unavailable' && <p className="limits-state">{unavailableText(usage)}</p>}
    {usage?.state === 'loading' && !usage.account && (
      <p className="limits-state" role="status">
        {USAGE_WORDS.loading}
      </p>
    )}
    {usage?.state === 'error' && !usage.account && (
      <p className="runtime-feedback-error">{USAGE_WORDS.refreshFailed}</p>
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

type LimitsSummaryProps = { usage?: ProviderUsageSnapshot; stale?: boolean };

const LimitsSummary: React.FC<LimitsSummaryProps> = ({ usage, stale }) => {
  const meters = usage?.meters ?? [];

  if (!usage || !meters.length) {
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

  const kept = narrowMeter(usage);

  return (
    <span className="limits-meter-group" aria-hidden="true">
      {meters.map((limit, index) => (
        <span
          className="limits-meter-item"
          data-kept={limit === kept || undefined}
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

  const stale = usage?.state !== 'loading' && (usage?.stale || account?.stale);

  const summary = meters.length
    ? `${meters.map((limit) => `${limit.label}: ${formatPercent(limit.percentage)}% used`).join(', ')}${stale ? ' · stale' : ''}`
    : limitsLabel(usage);

  return (
    <div
      className="runtime-segment runtime-select runtime-quota"
      style={{ color: stale ? 'var(--muted)' : usageColor(peak) }}
    >
      <DialogTrigger>
        <Button className="runtime-control">
          <span className="sr-only">{`Provider account limits: ${summary}`}</span>
          {!meters.length && <CalendarDays size={15} />}
          <LimitsSummary usage={usage} stale={stale} />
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
