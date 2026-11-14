import { range, wave } from '@visor/ui/Skeleton';
import type { LucideIcon } from 'lucide-react';
import type { CSSProperties, FC, ReactNode } from 'react';

const ICONS = 16;
const DOCK = 4;

type ShellProps = {
  /** The screen's width over its height. */
  shape: number;
  /** `empty` draws only the outline, for no device at all. */
  kind?: 'screen' | 'empty';
  status?: string;
  painted?: boolean;
  children: ReactNode;
};

/**
 * A phone at the size and place its screen takes in the panel, which every state draws in, so the
 * picture lands where its placeholder was.
 */
export const DeviceShell: FC<ShellProps> = ({
  shape,
  kind = 'screen',
  status,
  painted,
  children,
}) => (
  <div
    className="device-shell"
    data-kind={kind}
    data-status={status}
    data-painted={painted || undefined}
    style={{ '--screen-shape': shape } as CSSProperties}
  >
    {children}
  </div>
);

/**
 * A home screen's worth of bones while the screen loads: the island, a grid of app icons and the
 * dock, breathing in a wave from the top. `delay` waits a beat before showing them, as other
 * skeletons do, for a wait that's usually too quick to see.
 */
export const ScreenBones: FC<{ children?: ReactNode; delay?: boolean }> = ({ children, delay }) => (
  <div className="device-bones" data-skeleton={delay ? '' : undefined}>
    <span className="bone device-bone-island" aria-hidden="true" />
    <div className="device-bone-icons" aria-hidden="true">
      {range(ICONS).map((index) => (
        <span key={index} className="bone device-bone-icon" style={wave(Math.floor(index / 4))} />
      ))}
    </div>
    {children}
    <div className="device-bone-dock" aria-hidden="true">
      {range(DOCK).map((index) => (
        <span key={index} className="bone device-bone-icon" style={wave(5)} />
      ))}
    </div>
  </div>
);

type MessageProps = {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  /** Its button, like Boot or Try again. */
  action?: ReactNode;
  tone?: 'danger';
};

/** What the screen says in place of a picture: a line of status, why, and what to do about it. */
export const DeviceMessage: FC<MessageProps> = ({ icon: Icon, title, children, action, tone }) => (
  <div className="device-message" role={tone === 'danger' ? 'alert' : 'status'} data-tone={tone}>
    {Icon && <Icon size={24} aria-hidden="true" />}
    <p className="device-message-title">{title}</p>
    {children && <p className="device-message-detail">{children}</p>}
    {action}
  </div>
);
