import { ToggleIconButton } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, type ReactNode, useRef } from 'react';

import { desktopBrowserView } from '@/web/browser/views';
import { useDividerDrag, useDividerKeys } from '@/web/dashboard/resize/divider';

import { type PaneSpace, useSidePaneLayout } from './layout';
import {
  setSidePaneWidth,
  SIDE_PANE_MIN,
  type SidePaneKind,
  type SidePaneVisibility,
} from './state';
import '../assets/side-pane.css';

type PaneResizeProps = {
  kind: SidePaneKind;
  ticketKey: string;
  label: string;
  space: PaneSpace;
};

/** The divider along a side pane's start edge: drag it, or step it with the resize keys. */
const PaneResize: FC<PaneResizeProps> = ({ kind, ticketKey, label, space }) => {
  const handle = useRef<HTMLDivElement>(null);
  const { width, max } = space;

  const current = () =>
    width ?? Math.round(handle.current?.parentElement?.getBoundingClientRect().width ?? 0);

  const resize = (next: number) =>
    setSidePaneWidth(kind, Math.round(Math.min(Math.max(next, SIDE_PANE_MIN), max)));

  const { dragging, events } = useDividerDrag({
    direction: -1,
    width: current,
    resize,
    // The browser's page under the pointer, this pane's or the one beside it, would take the drag.
    passThrough: (on) => desktopBrowserView(ticketKey)?.togglePassthrough(on),
  });

  const keys = useDividerKeys({ direction: -1, width: current, min: SIDE_PANE_MIN, max, resize });

  return (
    <div
      ref={handle}
      className="pane-resize"
      data-dragging={dragging || undefined}
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={SIDE_PANE_MIN}
      aria-valuemax={max}
      tabIndex={0}
      {...events}
      {...keys}
    />
  );
};

// A row layout, like focus mode's, sizes the pane by its flex basis rather than the grid's column.
const flexBasis = ({ width, expanded }: PaneSpace) => {
  if (expanded) return '1 1 0';

  return `0 0 ${width === undefined ? '50%' : `${width}px`}`;
};

type SidePaneProps = {
  kind: SidePaneKind;
  ticketKey: string;
  className: string;
  /** The pane's name, like "Browser", unless `labelledBy` names it. */
  label?: string;
  labelledBy?: string;
  /** What its divider resizes, like "Resize browser". */
  resizeLabel: string;
  children: ReactNode;
};

/**
 * A pane beside the conversation, at the width the owner dragged it to, in the column the
 * conversation's workspace keeps for it.
 */
export const SidePane: FC<SidePaneProps> = ({
  kind,
  ticketKey,
  className,
  label,
  labelledBy,
  resizeLabel,
  children,
}) => {
  const space = useSidePaneLayout().panes[kind] ?? { max: SIDE_PANE_MIN };

  return (
    <section
      className={`side-pane ${className}`}
      aria-label={label}
      aria-labelledby={labelledBy}
      style={{ flex: flexBasis(space) }}
      // A Vim pane that owns its insides, like a toolbar of controls over the page or screen.
      {...{ [VIM.pane]: true }}
    >
      {!space.expanded && (
        <PaneResize kind={kind} ticketKey={ticketKey} label={resizeLabel} space={space} />
      )}
      {children}
    </section>
  );
};

export const SidePaneToggle: FC<{ visibility: SidePaneVisibility; icon: ReactNode }> = ({
  visibility,
  icon,
}) => (
  <ToggleIconButton
    label={visibility.label}
    isSelected={visibility.shown}
    isDisabled={visibility.pending}
    onChange={visibility.toggle}
  >
    {icon}
  </ToggleIconButton>
);
