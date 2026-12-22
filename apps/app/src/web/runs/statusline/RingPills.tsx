import { contextPercent } from '@visor/shared/chats/context-usage';
import type { AgentStatus } from '@visor/shared/chats/conversation';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';

import { AccountLimitsContent } from './AccountLimits';
import { contextColor, usageColor } from './color';
import { ContextBurdenList } from './ContextBurden';
import { ContextDetails } from './StatusDetails';

const RADIUS = 8;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const Ring = ({ percent, size = 18 }: { percent: number | null; size?: number }) => (
  <svg className="runtime-ring" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r={RADIUS} fill="none" strokeWidth="2.5" stroke="var(--border)" />
    {percent !== null && (
      <circle
        cx="10"
        cy="10"
        r={RADIUS}
        fill="none"
        strokeWidth="2.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeDasharray={`${(CIRCUMFERENCE * Math.min(percent, 100)) / 100} ${CIRCUMFERENCE}`}
        transform="rotate(-90 10 10)"
      />
    )}
  </svg>
);

type OpenState = { isOpen?: boolean; onOpenChange?: (open: boolean) => void };

type RingPillProps = OpenState & {
  className: string;
  label: string;
  title: string;
  percent: number | null;
  color: string;
  children: ReactNode;
};

const RingPill = ({
  className,
  label,
  title,
  percent,
  color,
  children,
  ...open
}: RingPillProps) => (
  <DialogTrigger {...open}>
    <Button className={`runtime-ring-pill ${className}`} aria-label={label} style={{ color }}>
      <Ring percent={percent} />
      <span className="runtime-ring-text" aria-hidden="true">
        {percent === null ? 'n/a' : `${Math.round(percent)}%`}
      </span>
    </Button>
    <ResponsivePopover
      title={title}
      className="runtime-options status-popover"
      placement="top start"
      dialogClassName="status-dialog"
    >
      <Suspense fallback={<p className="status-muted">Loading…</p>}>{children}</Suspense>
    </ResponsivePopover>
  </DialogTrigger>
);

type ContextRingProps = OpenState & { ticketKey: string; context: AgentStatus['context'] };

export const ContextRing = ({ ticketKey, context, ...open }: ContextRingProps) => {
  const percent = contextPercent(context);

  return (
    <RingPill
      className="runtime-context-ring"
      label={percent === null ? 'Context unknown, n/a' : `Context ${Math.round(percent)}% used`}
      title="Context"
      percent={percent}
      color={contextColor(percent)}
      {...open}
    >
      <ContextDetails context={context} />
      <ContextBurdenList ticketKey={ticketKey} />
    </RingPill>
  );
};

type UsageRingProps = { usage?: ProviderUsageSnapshot };

export const UsageRing = ({ usage }: UsageRingProps) => {
  const primary = usage?.primary;
  const percent = primary?.percentage ?? null;

  return (
    <RingPill
      className="runtime-usage-ring"
      label={
        primary
          ? `${windowLabel(primary.label)} usage ${Math.round(primary.percentage)}%`
          : 'Usage unavailable, n/a'
      }
      title="Account limits"
      percent={percent}
      color={usageColor(percent)}
    >
      <div className="limits-dialog">
        <AccountLimitsContent usage={usage} />
      </div>
    </RingPill>
  );
};
