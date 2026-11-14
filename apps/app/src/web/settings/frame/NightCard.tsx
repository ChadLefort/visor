import { parseTime, Time } from '@internationalized/date';
import type { FrameNight, FrameSettingsView } from '@visor/shared/frame';
import { Moon } from 'lucide-react';
import { type FC, useId, useRef, useState } from 'react';
import { mergeProps, useFocusRing, useSlider, useSliderThumb, VisuallyHidden } from 'react-aria';
import { DateInput, DateSegment, TimeField } from 'react-aria-components';
import { useSliderState } from 'react-stately';

import { useNow } from '@/web/shared/useNow';

import type { useFrameChange } from './frame-save';
import { clockLabel } from './layout-editor';

const DAY = 24 * 60;
const STEP = 15;

const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return hours * 60 + minutes;
};

const timeOf = (minutes: number) => {
  const wrapped = ((minutes % DAY) + DAY) % DAY;

  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
};

const share = (minutes: number) => `${(minutes / DAY) * 100}%`;

type Edge = 'start' | 'end';

type TimeProps = {
  label: string;
  value: string;
  onCommit: (value: string) => void;
};

// A time that saves once it's whole and the owner leaves the field, never half-typed.
const TimeBox: FC<TimeProps> = ({ label, value, onCommit }) => {
  const [draft, setDraft] = useState<Time | null>();

  return (
    <TimeField
      className="sp-time"
      aria-label={label}
      value={draft === undefined ? parseTime(value) : draft}
      onChange={setDraft}
      onBlur={() => {
        if (draft) {
          const next = draft.toString().slice(0, 5);

          if (next !== value) onCommit(next);
        }

        setDraft(undefined);
      }}
      granularity="minute"
    >
      <DateInput className="sp-field date-input">
        {(segment) => <DateSegment className="date-segment" segment={segment} />}
      </DateInput>
    </TimeField>
  );
};

// The dark part of the day, which wraps past midnight when night starts late.
const Dark: FC<{ night: FrameNight }> = ({ night }) => {
  const start = minutesOf(night.start);
  const end = minutesOf(night.end);

  if (start === end) return null;

  const parts =
    start < end
      ? [[start, end]]
      : [
          [start, DAY],
          [0, end],
        ];

  return parts.map(([from = 0, to = 0]) => (
    <span key={from} className="sp-dark" style={{ left: share(from), width: share(to - from) }}>
      {to - from >= 180 && (
        <>
          <Moon size={16} aria-hidden="true" />
          Dim clock
        </>
      )}
    </span>
  ));
};

// The handles read out a clock time, like "10:15 PM", rather than a count of minutes.
class ClockFormat extends Intl.NumberFormat {
  override format(minutes: number | bigint | string) {
    return clockLabel(timeOf(Number(minutes)));
  }
}

const CLOCK = new ClockFormat();

type HandleProps = {
  edge: Edge;
  value: number;
  onMove: (minutes: number) => void;
  onCommit: (minutes: number) => void;
};

/**
 * One end of the night: dragged along the band, or moved 15 minutes with the arrow keys. Each end
 * is its own slider over the whole band, since night wraps past midnight and the ends may cross.
 */
const Handle: FC<HandleProps> = ({ edge, value, onMove, onCommit }) => {
  const label = edge === 'start' ? 'Night starts' : 'Night ends';
  const track = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const state = useSliderState({
    value: [value],
    minValue: 0,
    maxValue: DAY - STEP,
    step: STEP,
    numberFormatter: CLOCK,
    onChange: ([minutes = value]) => onMove(minutes),
    onChangeEnd: ([minutes = value]) => onCommit(minutes),
  });

  const { groupProps } = useSlider({ 'aria-label': label }, state, track);

  const { thumbProps, inputProps } = useSliderThumb(
    { index: 0, trackRef: track, inputRef: input },
    state,
  );

  const { focusProps, isFocusVisible } = useFocusRing();

  return (
    <div {...groupProps} className="sp-edge">
      <div ref={track} className="sp-edge-track">
        <div
          {...thumbProps}
          className="sp-handle"
          style={{ left: share(value) }}
          data-focus-visible={isFocusVisible ? '' : undefined}
        >
          <VisuallyHidden>
            <input ref={input} {...mergeProps(inputProps, focusProps)} />
          </VisuallyHidden>
        </div>
      </div>
    </div>
  );
};

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24].map((hour) => ({
  hour,
  label: hour % 12 ? String(hour % 12) : hour === 12 ? '12 PM' : '12 AM',
}));

const NowMark: FC = () => {
  const now = new Date(useNow());
  const minutes = now.getHours() * 60 + now.getMinutes();

  return (
    <>
      <span className="sp-now" style={{ left: share(minutes) }} aria-hidden="true" />
      {/* Past the middle of the day the label reads to the left of the line, so it stays in the card. */}
      <span
        className="sp-now-label"
        data-flip={minutes > DAY / 2 ? '' : undefined}
        style={{ left: share(minutes) }}
      >
        Now, {clockLabel(timeOf(minutes))}
      </span>
    </>
  );
};

type CardProps = {
  view: FrameSettingsView;
  change: ReturnType<typeof useFrameChange>;
};

/** Night: a band of the day with its dark part, ends to drag, the time now, and the two times. */
export const NightCard: FC<CardProps> = ({ view, change }) => {
  const title = useId();
  const [moving, setMoving] = useState<FrameNight>();
  const night = moving ?? view.night;

  const save = (next: FrameNight) => {
    if (next.start === view.night.start && next.end === view.night.end) return;

    change(
      { night: next },
      next.start === view.night.start
        ? `Night now ends at ${clockLabel(next.end)}.`
        : `Night now starts at ${clockLabel(next.start)}.`,
    );
  };

  const commit = (edge: Edge) => (minutes: number) => {
    save({ ...night, [edge]: timeOf(minutes) });
    setMoving(undefined);
  };

  const move = (edge: Edge) => (minutes: number) =>
    setMoving({ ...night, [edge]: timeOf(minutes) });

  return (
    <section className="sp-card sp-night" aria-labelledby={title} data-setting-id="frame.night">
      <h2 id={title} className="sp-h2">
        <Moon size={20} aria-hidden="true" />
        Night
        <span className="sp-aside sp-times">
          <span className="sp-time-pick">
            From
            <TimeBox
              label="Night starts"
              value={view.night.start}
              onCommit={(start) => save({ ...view.night, start })}
            />
          </span>
          <span className="sp-time-pick">
            until
            <TimeBox
              label="Night ends"
              value={view.night.end}
              onCommit={(end) => save({ ...view.night, end })}
            />
          </span>
        </span>
      </h2>
      <div className="sp-band-box">
        <div className="sp-band">
          <span className="sp-day" style={{ left: share(minutesOf(night.end)) }}>
            Photos and the dashboard
          </span>
          <Dark night={night} />
        </div>
        <Handle
          edge="start"
          value={minutesOf(night.start)}
          onMove={move('start')}
          onCommit={commit('start')}
        />
        <Handle
          edge="end"
          value={minutesOf(night.end)}
          onMove={move('end')}
          onCommit={commit('end')}
        />
        <NowMark />
        <div className="sp-hours" aria-hidden="true">
          {HOURS.map(({ hour, label }) => (
            <span key={hour}>{label}</span>
          ))}
        </div>
      </div>
      <p className="sp-text">
        {night.start === night.end
          ? 'The same time twice means no night.'
          : `From ${clockLabel(night.start)} until ${clockLabel(night.end)} the frame shows only a dim clock. Drag an end of the band or type the times.`}
      </p>
    </section>
  );
};
