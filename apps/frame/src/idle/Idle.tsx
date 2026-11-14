import { type CSSProperties, type PointerEvent, useRef } from 'react';

import { useLayout } from '../data/layout';
import { useFrame } from '../data/store';
import { loadActive } from '../lazy';
import { useMinute } from '../time/clock';
import { clockText, timeText, weekdayText } from '../time/format';
import { nightOffset } from '../time/schedule';
import { conditionLabel, degrees } from '../today/weather';
import { Sentinel } from '../ui/Sentinel';
import { Stale } from '../ui/Stale';
import { swipeDirection } from '../ui/swipe';
import { useModule } from '../useModule';
import { Photos } from './Photos';
import type { Slideshow } from './slideshow';
import { useNightClock } from './useNightClock';

import './idle.css';

const NightClock = ({ minute }: { minute: number }) => {
  const today = useFrame('today');
  const now = new Date(minute);
  const offset = nightOffset(now);
  const weather = today?.weather;
  const next = today?.tomorrow;

  return (
    <div
      className="night"
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` } satisfies CSSProperties}
    >
      <Sentinel size={128} className="night-mark" />
      <div className="night-time">{clockText(now)}</div>
      <div className="night-line">
        {weather
          ? `${weekdayText(now)}, ${degrees(weather.temperature)} and ${conditionLabel(weather).toLowerCase()}`
          : weekdayText(now)}
      </div>
      {next && (
        <div className="night-next">
          <span>Tomorrow</span>
          <span className="night-next-time">{timeText(new Date(next.start), now)}</span>
          <span>{next.title}</span>
        </div>
      )}
      <Stale />
    </div>
  );
};

/**
 * A tap wakes the frame; a sideways swipe changes photo instead. A second finger ends the gesture,
 * since two fingers held still are the kiosk's own.
 */
const useSwipe = (slideshow: { current: Slideshow | undefined }, onWake: () => void) => {
  const start = useRef<{ id: number; x: number; y: number }>(undefined);
  const swiped = useRef(false);

  return {
    onPointerDown: (event: PointerEvent) => {
      // A moved touch sends no click, so a swipe's mark ends with the next touch.
      if (event.isPrimary) swiped.current = false;

      start.current = event.isPrimary
        ? { id: event.pointerId, x: event.clientX, y: event.clientY }
        : undefined;
    },
    onPointerUp: (event: PointerEvent) => {
      const from = start.current;

      start.current = undefined;

      if (!from || from.id !== event.pointerId) return;

      const direction = swipeDirection(event.clientX - from.x, event.clientY - from.y);

      if (!direction) return;

      swiped.current = true;

      if (direction > 0) slideshow.current?.next();
      else slideshow.current?.previous();
    },
    onPointerCancel: () => {
      start.current = undefined;
    },
    onClick: () => {
      if (swiped.current) swiped.current = false;
      else onWake();
    },
  };
};

/**
 * The frame at rest: the album with the widgets over it, or between the night hours a dim clock on
 * black. A tap anywhere wakes it; a sideways swipe over the photos changes photo.
 */
export const Idle = ({ onWake }: { onWake: () => void }) => {
  const { photoFit } = useLayout();
  const minute = useMinute();
  const dark = useNightClock();
  const slideshow = useRef<Slideshow>(undefined);
  const swipe = useSwipe(slideshow, onWake);
  // The cards over the photos come with the dashboard's code, loaded at once; the photos show first.
  const widgets = useModule(loadActive, true);

  return (
    <main className={dark ? 'idle is-night' : 'idle'}>
      {dark ? (
        <NightClock minute={minute} />
      ) : (
        <>
          <Photos
            fit={photoFit}
            onSlideshow={(current) => {
              slideshow.current = current;
            }}
          />
          {widgets && <widgets.Widgets />}
        </>
      )}
      <button type="button" className="wake" aria-label="Show today" {...swipe} />
    </main>
  );
};
