import { X } from 'lucide-react';
import { type FC, useContext, useEffect, useRef, useState } from 'react';
import { type DialogProps, Heading, MenuContext } from 'react-aria-components';
import { Sheet, SheetBackdrop, SheetContent, SheetOverlay } from 'react-aria-components/Sheet';

import { Button } from '../controls';
import { BottomSheetReadyContext } from './bottom-sheet-state';
import './assets/bottom-sheet.css';

const focusSheetContent = (content: HTMLDivElement | null) => {
  const input = content?.querySelector<HTMLElement>(
    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([data-sheet-autofocus="false"]), textarea:not([disabled]):not([data-sheet-autofocus="false"])',
  );

  const menu = content?.querySelector<HTMLElement>('[role="menu"]');

  const item = menu?.querySelector<HTMLElement>(
    '[aria-checked="true"]:not([aria-disabled="true"]), [data-selected]:not([aria-disabled="true"])',
  );

  const first = menu?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])');

  const target =
    input ?? item ?? menu?.querySelector<HTMLElement>('[tabindex="0"]') ?? first ?? menu;

  target?.focus({ preventScroll: true });
};

type BottomSheetContentProps = {
  title: string;
  /** Ids of what describes the sheet, like a warning at its top. */
  describedBy?: string;
  children: DialogProps['children'];
  contentClassName?: string;
  ready: boolean;
};

const BottomSheetContent: FC<BottomSheetContentProps> = ({
  title,
  describedBy,
  children,
  contentClassName,
  ready,
}) => {
  const content = useRef<HTMLDivElement>(null);
  const menuContext = useContext(MenuContext);
  const [entered, setEntered] = useState(false);

  if (ready && !entered) setEntered(true);

  useEffect(() => {
    if (entered) focusSheetContent(content.current);
  }, [entered]);

  return (
    <SheetContent
      ref={content}
      aria-describedby={describedBy}
      className={
        contentClassName ? `bottom-sheet-content ${contentClassName}` : 'bottom-sheet-content'
      }
    >
      {(dialog) => (
        <>
          <header className="bottom-sheet-heading">
            <Heading slot="title">{title}</Heading>
            <Button
              className="icon-button"
              slot="close"
              aria-label={`Close ${title.toLowerCase()}`}
            >
              <X size={20} aria-hidden="true" />
            </Button>
          </header>
          {/* Autofocus can interrupt the sheet's native entrance scroll. */}
          <MenuContext.Provider value={{ ...menuContext, autoFocus: false }}>
            <BottomSheetReadyContext value={entered}>
              <div inert={!entered} style={{ display: 'contents' }}>
                {typeof children === 'function' ? children(dialog) : children}
              </div>
            </BottomSheetReadyContext>
          </MenuContext.Provider>
        </>
      )}
    </SheetContent>
  );
};

/**
 * Keeps an open sheet fully on screen when the screen or the sheet changes size, as when the
 * keyboard goes away while it slides in or its content arrives after it opens. React Aria aims the
 * slide at the screen's height when it starts and never aims again, which stopped a sheet part way
 * off the bottom of an iPhone. A finger on the sheet wins: nothing moves it while it's held or flung.
 */
const keepAtRest = (overlay: HTMLDivElement | null) => {
  const scroller = overlay?.querySelector<HTMLElement>('[data-sheet-scroll]');
  const sheet = overlay?.querySelector<HTMLElement>('.bottom-sheet');
  // The screen-tall box the sheet sits at the bottom of, which rests in view at this scroll.
  const stage = sheet?.parentElement;

  if (!scroller || !sheet || !stage) return;

  // Nothing moves until the sheet starts to slide in, which can wait for the keyboard.
  let sliding = false;
  let touching = false;
  let wheeled = -Infinity;
  // Moved by a finger or a wheel, until that scroll ends.
  let flung = false;

  const settle = () => {
    if (!sliding || touching || flung || Math.abs(scroller.scrollTop - stage.offsetTop) <= 1) {
      return;
    }

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

    scroller.scrollTo({ top: stage.offsetTop, behavior: still ? 'instant' : 'smooth' });
  };

  const onScroll = () => {
    if (scroller.scrollTop > 0) sliding = true;

    if (touching || performance.now() - wheeled < 100) flung = true;
  };

  const onScrollEnd = () => {
    if (flung && !touching) flung = false;
    else settle();
  };

  const onTouchStart = () => {
    touching = true;
  };

  const onTouchEnd = () => {
    touching = false;
  };

  const onWheel = () => {
    wheeled = performance.now();
  };

  const resized = new ResizeObserver(settle);

  // The scroller is two screens tall, so it resizes with the screen.
  resized.observe(scroller);
  resized.observe(sheet);
  scroller.addEventListener('scroll', onScroll, { passive: true });
  scroller.addEventListener('scrollend', onScrollEnd);
  scroller.addEventListener('touchstart', onTouchStart, { passive: true });
  scroller.addEventListener('touchend', onTouchEnd);
  scroller.addEventListener('touchcancel', onTouchEnd);
  scroller.addEventListener('wheel', onWheel, { passive: true });

  return () => {
    resized.disconnect();
    scroller.removeEventListener('scroll', onScroll);
    scroller.removeEventListener('scrollend', onScrollEnd);
    scroller.removeEventListener('touchstart', onTouchStart);
    scroller.removeEventListener('touchend', onTouchEnd);
    scroller.removeEventListener('touchcancel', onTouchEnd);
    scroller.removeEventListener('wheel', onWheel);
  };
};

type BottomSheetProps = Omit<BottomSheetContentProps, 'ready'> & {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
};

export const BottomSheet: FC<BottomSheetProps> = ({ isOpen, onOpenChange, ...content }) => {
  // A following dialog can interrupt native exit scrolling and strand the closing sheet.
  if (!isOpen) return null;

  return (
    <SheetOverlay
      ref={keepAtRest}
      className="bottom-sheet-overlay"
      position="bottom"
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    >
      {({ isEntering }) => (
        <>
          <SheetBackdrop className="bottom-sheet-backdrop" />
          <Sheet className="bottom-sheet" data-popup>
            <BottomSheetContent {...content} ready={!isEntering} />
          </Sheet>
        </>
      )}
    </SheetOverlay>
  );
};
