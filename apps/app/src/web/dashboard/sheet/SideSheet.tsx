import { useRouter } from '@tanstack/react-router';
import { Button, Modal, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { X } from 'lucide-react';
import { type CSSProperties, type FC, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { useSidebarWidth } from '@/web/preferences/sidebar-widths';

import { SidebarResize } from '../resize/SidebarResize';
import { swipeToClose } from './sheet-close';
import { openReporter, registerSheet, trackOpenSheet } from './sheet-registry';
import '../assets/mobile.css';

// The menu's three lines, which fold into an X as the navigation slides in and back as it leaves.
const MenuClose: FC = () => (
  <svg
    className="menu-close"
    viewBox="0 0 24 24"
    width={22}
    height={22}
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    aria-hidden="true"
  >
    <line x1="4" x2="20" y1="6" y2="6" />
    <line x1="4" x2="20" y1="12" y2="12" />
    <line x1="4" x2="20" y1="18" y2="18" />
  </svg>
);

// On a phone the heading is hidden, so its close button doesn't take focus; the dialog does. The
// navigation sliding in from the left goes without saying, so its title is only for screen readers.
type SideSheetHeadingProps = { title: string; focusClose: boolean; quiet: boolean };

const SideSheetHeading: FC<SideSheetHeadingProps> = ({ title, focusClose, quiet }) => (
  <header className="side-sheet-heading">
    <Heading slot="title" className={quiet ? 'sr-only' : undefined}>
      {title}
    </Heading>
    <TooltipTrigger>
      <Button
        className="side-sheet-close"
        slot="close"
        // Meant: on desktop the dialog's first focus goes to its close button.
        autoFocus={focusClose}
        aria-label={`Close ${title.toLowerCase()}`}
      >
        {quiet ? <MenuClose /> : <X size={22} />}
      </Button>
      <Tooltip>Close {title.toLowerCase()}</Tooltip>
    </TooltipTrigger>
  </header>
);

type SideSheetProps = {
  side: 'left' | 'right';
  title: string;
  icon: ReactNode;
  availableOnDesktop?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: (close: () => void) => ReactNode;
};

type SheetOpenOptions = Pick<SideSheetProps, 'side' | 'title' | 'isOpen' | 'onOpenChange'> & {
  isMobile: boolean;
};

// Sets the sheet's own state and tells a parent that controls it.
const openSetter =
  (setLocalOpen: (open: boolean) => void, report?: (open: boolean) => void) => (open: boolean) => {
    setLocalOpen(open);
    report?.(open);
  };

// Whether the sheet is open, and every way it closes: a swipe, navigating, or another sheet opening.
const useSheetOpen = ({ side, title, isOpen, onOpenChange, isMobile }: SheetOpenOptions) => {
  const router = useRouter();
  const [localOpen, setLocalOpen] = useState(false);
  // Where a swipe let go of it, so it slides on from there instead of from off screen.
  const [from, setFrom] = useState<number>();

  const report = openReporter(isOpen, onOpenChange);
  const setOpen = openSetter(setLocalOpen, report);

  // A swipe on the page opens it on phones.
  useEffect(() => {
    if (!isMobile) return;

    return registerSheet({
      side,
      title,
      open: (offset) => {
        setFrom(offset);
        openSetter(setLocalOpen, report)(true);
      },
    });
  }, [isMobile, side, title, report]);

  // Going anywhere, back and forward included, closes it, so it never sits over another page.
  // That counts steps that only change the search, like focus mode or the terminal going back.
  useEffect(
    () =>
      router.subscribe('onBeforeNavigate', ({ hrefChanged }) => {
        if (hrefChanged) openSetter(setLocalOpen, report)(false);
      }),
    [router, report],
  );

  // Known as open while it is, so navigating from a phone can close it first.
  const shown = isOpen ?? localOpen;

  useEffect(() => {
    if (!isMobile || !shown) return;

    return trackOpenSheet(() => openSetter(setLocalOpen, report)(false));
  }, [isMobile, shown, report]);

  // Kept across renders, since the dashboard re-renders it often and a drag must survive that.
  const swipeRef = useMemo(
    () => swipeToClose(side, () => openSetter(setLocalOpen, report)(false)),
    [side, report],
  );

  // A later opening by the parent, like a menu item or shortcut, slides in from off screen again.
  if (!shown && from !== undefined) setFrom(undefined);

  return { shown, from, setOpen, swipeRef, openFromTrigger: () => setFrom(undefined) };
};

type SheetTriggerProps = Pick<SideSheetProps, 'title' | 'icon'> & {
  /** While its sheet is open or sliding away, which may draw its own button in this one's place. */
  covered: boolean;
  onOpen: () => void;
};

// As long as a sheet takes to slide away; motion.css's --motion, and a little.
const LEAVE_MS = 200;

// Whether the sheet is open or still sliding away after it closed.
const useCovered = (shown: boolean) => {
  const [was, setWas] = useState(shown);
  const [leaving, setLeaving] = useState(false);

  if (was !== shown) {
    setWas(shown);
    setLeaving(!shown);
  }

  useEffect(() => {
    if (!leaving) return;

    const timer = setTimeout(() => setLeaving(false), LEAVE_MS);

    return () => clearTimeout(timer);
  }, [leaving]);

  return shown || leaving;
};

const SheetTrigger: FC<SheetTriggerProps> = ({ title, icon, covered, onOpen }) => (
  <TooltipTrigger>
    <Button
      className="mobile-sheet-trigger"
      data-sheet-trigger
      data-covered={covered || undefined}
      aria-label={`Open ${title.toLowerCase()}`}
      onPress={onOpen}
    >
      {icon}
    </Button>
    <Tooltip>Open {title.toLowerCase()}</Tooltip>
  </TooltipTrigger>
);

export const SideSheet: FC<SideSheetProps> = ({
  side,
  title,
  icon,
  availableOnDesktop = false,
  isOpen,
  onOpenChange,
  children,
}) => {
  const isMobile = useIsMobile();
  const sidebarSide = side === 'left' ? 'navigation' : 'details';
  const width = useSidebarWidth(sidebarSide);
  const sheet = useSheetOpen({ side, title, isOpen, onOpenChange, isMobile });
  const covered = useCovered(sheet.shown);

  if (!isMobile && !availableOnDesktop) return null;

  return (
    <>
      <SheetTrigger
        title={title}
        icon={icon}
        covered={covered}
        onOpen={() => {
          sheet.openFromTrigger();
          sheet.setOpen(true);
        }}
      />
      <ModalOverlay
        className={`side-sheet-overlay side-sheet-overlay-${side}`}
        isDismissable
        isOpen={sheet.shown}
        onOpenChange={sheet.setOpen}
      >
        <Modal
          ref={isMobile ? sheet.swipeRef : undefined}
          className={`side-sheet side-sheet-${side}`}
          style={
            {
              '--sheet-width': `${width}px`,
              '--sheet-from': sheet.from === undefined ? undefined : `${sheet.from}px`,
            } as CSSProperties
          }
          data-side-sheet
        >
          <Dialog className="side-sheet-dialog">
            {({ close }) => (
              <>
                <SideSheetHeading title={title} focusClose={!isMobile} quiet={side === 'left'} />
                <div className="side-sheet-body">{children(close)}</div>
                {!isMobile && <SidebarResize side={sidebarSide} />}
              </>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>
  );
};
