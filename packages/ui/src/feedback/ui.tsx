import type { TicketStatus } from '@visor/shared/chats/ticket';
import { Radio } from 'lucide-react';
import { lazy, Suspense } from 'react';
import type { ReactNode } from 'react';

import { SCAN_CSS } from '../marks/mascot-life';
import { SplashEye } from '../marks/SplashEye';
import { useWorkingPet } from '../pets/useWorkingPet';
import { LoadingRing } from './LoadingRing';
import { Bone, lineWidth, range, skeleton, wave } from './Skeleton';
import { TICKET_STATUS } from './status-presentation';

// A pet's frames come with its module, so they load once a pet first shows, not with the first page.
const WorkingPet = lazy(() =>
  import('../pets/WorkingPet').then((module) => ({ default: module.WorkingPet })),
);

type StatusIconProps = {
  status: TicketStatus;
  label?: string;
  pet?: { key: string; provider?: string };
};

export const StatusGlyph = ({ status, label }: Omit<StatusIconProps, 'pet'>) => {
  const name = label ?? TICKET_STATUS[status].label;

  if (status === 'running') {
    return (
      <span className="ticket-status-icon status-running">
        <LoadingRing label={name} />
      </span>
    );
  }

  const Icon = TICKET_STATUS[status].icon;

  return (
    <span className={`ticket-status-icon status-${status}`}>
      <Icon size={15} role="img" aria-label={name} />
    </span>
  );
};

export const StatusIcon = ({ status, label, pet }: StatusIconProps) => {
  const found = useWorkingPet(status, pet?.provider, pet?.key ?? '');
  const glyph = <StatusGlyph status={status} {...(label ? { label } : {})} />;

  if (!found) return glyph;

  return (
    <Suspense fallback={glyph}>
      <WorkingPet pet={found} label={label ?? TICKET_STATUS.running.label} />
    </Suspense>
  );
};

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

export const StartupLoading = ({ label, quiet }: { label: string; quiet?: boolean }) => (
  <div ref={keepTime} className="full-loading" role="status" aria-label={label}>
    {!quiet && (
      <>
        <style>{SCAN_CSS}</style>
        <SplashEye className="startup-mark mascot-scanning" />
      </>
    )}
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
