import type { AgentStatus } from '@visor/shared/conversation';
import { ChevronDown, Coins, Gauge, Ruler } from 'lucide-react';
import { lazy, type ReactNode, Suspense } from 'react';
import { Button, Dialog, DialogTrigger, Meter, Popover } from 'react-aria-components';

import { contextColor, contextPercent } from './color';
import { contextText } from './format';
import { DetailRow } from './StatusDetailRow';

type StatusDetailsProps = {
  className: string;
  label: string;
  icon: ReactNode;
  text: string;
  color?: string;
  children: ReactNode;
  /** Opened from elsewhere too, like a slash command; left out, the button alone opens it. */
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export const StatusDetails = ({
  className,
  label,
  icon,
  text,
  color,
  children,
  isOpen,
  onOpenChange,
}: StatusDetailsProps) => (
  <div className={`runtime-segment runtime-select ${className}`} style={{ color }}>
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <Button className="runtime-control" aria-label={label}>
        {icon}
        <span className="runtime-details-text">{text}</span>
        <ChevronDown size={14} />
      </Button>
      <Popover className="runtime-options status-popover" placement="top start" offset={7}>
        <Dialog className="status-dialog" aria-label={label}>
          <Suspense fallback={<p className="status-muted">Loading…</p>}>{children}</Suspense>
        </Dialog>
      </Popover>
    </DialogTrigger>
  </div>
);

// The diff parser behind the branch's changes is large, so it loads when the popover opens.
export const BranchDetails = lazy(() =>
  import('./BranchDetails').then((module) => ({ default: module.BranchDetails })),
);

/** How full the context window is, in the status line's colors. */
export const ContextDetails = ({ context }: { context: AgentStatus['context'] }) => {
  const percent = contextPercent(context);
  const color = contextColor(percent);
  const window = context.window !== null && context.window > 0 ? context.window : undefined;

  return (
    <>
      <dl className="status-details">
        <DetailRow icon={Gauge} label="Context window" color={color}>
          {/* The same figure as the status line, which can pass 100% after a switch to a smaller window. */}
          <span style={{ color }}>
            {percent === null ? 'Unknown' : `${contextText(context)} used`}
          </span>
          {percent !== null && (
            <Meter
              className="limits-window-track status-meter"
              aria-label="Context window usage"
              value={Math.min(100, percent)}
              minValue={0}
              maxValue={100}
              valueLabel={contextText(context)}
              style={{ color }}
            >
              {({ percentage }) => <span style={{ width: `${percentage}%` }} />}
            </Meter>
          )}
        </DetailRow>
        <DetailRow icon={Coins} label={context.estimated ? 'Tokens, estimated' : 'Tokens'}>
          {context.tokens === null ? 'Unavailable' : context.tokens.toLocaleString()}
        </DetailRow>
        <DetailRow icon={Ruler} label="Window size">
          {window ? `${window.toLocaleString()} tokens` : 'Unavailable'}
        </DetailRow>
      </dl>
      {context.reason && <p className="status-muted">{context.reason}</p>}
    </>
  );
};
