import { STARTUP_MARK_SIZE } from '@visor/brand/sentinel';
import type { TicketStatus } from '@visor/shared/types';
import { Radio } from 'lucide-react';
import type { ReactNode } from 'react';

import { useWorkingPet } from './pets/useWorkingPet';
import { WorkingPet } from './pets/WorkingPet';
import { SentinelMark } from './SentinelMark';
import { Bone, lineWidth, range, skeleton, wave } from './Skeleton';
import { TICKET_STATUS } from './status-presentation';

export const Status = ({ status, label }: { status: TicketStatus; label?: string }) => (
  <span className={`status status-${status}`}>
    <span className="status-dot" />
    {label ?? TICKET_STATUS[status].label}
  </span>
);

type StatusIconProps = {
  status: TicketStatus;
  label?: string;
  /** A running conversation's key and provider, which swap the spinner for its pet. */
  pet?: { key: string; provider?: string };
};

export const StatusIcon = ({ status, label, pet }: StatusIconProps) => {
  const found = useWorkingPet(status, pet?.provider, pet?.key ?? '');

  if (found) return <WorkingPet pet={found} label={label ?? TICKET_STATUS.running.label} />;

  const Icon = TICKET_STATUS[status].icon;

  return (
    <span className={`ticket-status-icon status-${status}`}>
      <Icon
        size={15}
        className={status === 'running' ? 'spin' : undefined}
        role="img"
        aria-label={label ?? TICKET_STATUS[status].label}
      />
    </span>
  );
};

/**
 * The generic placeholder, for small spots like a list in a dialog. Pages draw their own skeleton
 * from their real layout instead.
 */
export const Loading = ({ label, rows = 4 }: { label: string; rows?: number }) => (
  <div className="loading" {...skeleton(label)}>
    {range(rows).map((index) => (
      <div className="skeleton-row" key={index} style={wave(index)}>
        <Bone width={20} height={20} className="bone-round" />
        <div className="skeleton-stack">
          <Bone width={lineWidth(index)} />
          <Bone width={lineWidth(index + 4)} className="bone-text-sm" />
        </div>
      </div>
    ))}
  </div>
);

// Every startup screen keeps time with the first one, so when one replaces another, like the route's
// pending screen handing over to the session check, the scan carries on instead of starting over. The
// first starts at its first frame, the launch image's centred eye.
let startedAt: CSSNumberish | null | undefined;

const keepTime = (screen: HTMLDivElement | null) => {
  if (!screen) return;

  startedAt ??= document.timeline.currentTime;

  for (const animation of screen.getAnimations({ subtree: true })) animation.startTime = startedAt;
};

/**
 * The first load, before there's a workspace to shape anything after. Sentinel sits where the
 * iPhone's launch image leaves it, at the same size, then its eye scans left and right. A `quiet`
 * one, for a switch to another instance, leaves Sentinel out.
 */
export const StartupLoading = ({ label, quiet }: { label: string; quiet?: boolean }) => (
  <div ref={keepTime} className="full-loading" role="status" aria-label={label}>
    {!quiet && <SentinelMark className="startup-mark scanning" size={STARTUP_MARK_SIZE} />}
  </div>
);

export const Empty = ({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) => (
  <div className="empty-state">
    <div className="empty-glyph">
      <Radio size={28} />
    </div>
    <h2>{title}</h2>
    {children && <p>{children}</p>}
    {action}
  </div>
);
