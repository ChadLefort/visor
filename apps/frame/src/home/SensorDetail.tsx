import type { FrameEntity } from '@visor/shared/frame';
import { readingText } from '@visor/shared/frame-format';
import { useState } from 'react';

import type { DetailKind } from '../active/view';
import type { GraphDomain, Point } from '../cards/graph';
import { sparkPaths } from '../cards/graph';
import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { degrees } from '../today/weather';
import { Icon, type IconName } from '../ui/Icon';
import { DetailHeader } from './DetailHeader';
import { stateText } from './entity';
import {
  plotAt,
  SENSOR_RANGES,
  sensorDomain,
  sensorLook,
  sensorMarks,
  type SensorRange,
  sensorScale,
  sensorStats,
} from './sensor';
import { useAreaName } from './useAreaName';
import { type RangeRead, useSensorRange } from './useSensorRange';

import './sensor-speaker.css';

// The graph's drawing box; the page stretches it to the panel.
const WIDTH = 1000;
const HEIGHT = 300;

const Dot = ({ point, domain, kind }: { point: Point; domain: GraphDomain; kind: string }) => {
  const { x, y } = plotAt(point, domain);

  return (
    <span className={`sensor-dot ${kind}`} style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
  );
};

/** The readings over the range on a grid of round values, the low and high marked, and now. */
const Chart = ({
  points,
  range,
  unit,
  now,
}: {
  points: readonly Point[];
  range: SensorRange;
  unit: string | undefined;
  now: number;
}) => {
  const domain = sensorDomain(points, range, now);
  const paths = sparkPaths(points, WIDTH, HEIGHT, domain);
  const { ticks } = sensorScale(points);
  const low = points.reduce((best, point) => (point[1] < best[1] ? point : best));
  const high = points.reduce((best, point) => (point[1] > best[1] ? point : best));
  const last = points.at(-1);

  return (
    <>
      <div className="sensor-plot">
        {ticks.map((tick) => (
          <span
            key={tick}
            className="sensor-tick"
            style={{ top: `${plotAt([0, tick], domain).y * 100}%` }}
          >
            <span className="mono lock-note">{readingText(String(tick), unit)}</span>
          </span>
        ))}
        {paths && (
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
            <path className="sensor-area" d={paths.area} />
            <path className="sensor-line" d={paths.line} />
          </svg>
        )}
        <Dot point={low} domain={domain} kind="is-extreme" />
        <Dot point={high} domain={domain} kind="is-extreme" />
        {last && <Dot point={last} domain={domain} kind="is-now" />}
      </div>
      <div className="sensor-marks mono lock-note" aria-hidden="true">
        {sensorMarks(domain, range).map(({ x, text }) => (
          // Now ends at the graph's right edge; the rest centre on their times.
          <span
            key={`${x}`}
            className="sensor-mark"
            style={{ left: `${x * 100}%`, transform: `translateX(${x === 1 ? -100 : -50}%)` }}
          >
            {text}
          </span>
        ))}
      </div>
    </>
  );
};

/** The chart, or what stands in for it while 7 or 30 days load, fail or have nothing yet. */
const ChartPanel = ({
  read,
  range,
  unit,
  now,
  onRetry,
}: {
  read: RangeRead;
  range: SensorRange;
  unit: string | undefined;
  now: number;
  onRetry: () => void;
}) => {
  const points = read.status === 'ready' ? (read.series?.points ?? []) : [];
  const label = SENSOR_RANGES.find(({ id }) => id === range)?.label ?? '';

  return (
    <section
      className="card sensor-chart"
      aria-label={`Last ${label}`}
      aria-busy={read.status === 'loading'}
    >
      {points.length >= 2 ? (
        <Chart points={points} range={range} unit={unit} now={now} />
      ) : (
        <div className="empty detail-section sensor-chart-note">
          {read.status === 'loading' && `Loading ${label}`}
          {read.status === 'failed' && (
            <>
              <span>{`Couldn't load ${label}.`}</span>
              <button type="button" className="card-action" onClick={onRetry}>
                Try again
              </button>
            </>
          )}
          {read.status === 'ready' && 'No readings yet'}
        </div>
      )}
    </section>
  );
};

/** The room's other readings and the weather outside, each opening its own screen. */
const Related = ({
  entity,
  onOpen,
}: {
  entity: FrameEntity;
  onOpen: (detail: { kind: DetailKind; id: string }) => void;
}) => {
  const home = useFrame('home');
  const outside = useFrame('today')?.weather;

  const others = (home?.entities ?? []).filter(
    (other) =>
      other.id !== entity.id &&
      entity.area !== undefined &&
      other.area === entity.area &&
      (other.kind === 'climate' ||
        (other.kind === 'sensor' && Number.isFinite(Number(other.state)))),
  );

  if (!others.length && !outside) return null;

  const glyph = (other: FrameEntity): IconName =>
    other.kind === 'climate' ? 'thermometer' : sensorLook(other.unit).icon;

  return (
    <div className="sensor-related device-chips">
      {others.map((other) => (
        <button
          key={other.id}
          type="button"
          className={`card-action has-icon device-chip ${sensorLook(other.kind === 'climate' ? '°' : other.unit).tone}`}
          onClick={() =>
            onOpen({ kind: other.kind === 'climate' ? 'climate' : 'sensor', id: other.id })
          }
        >
          <Icon name={glyph(other)} size={20} />
          {`${other.shortName ?? other.name} ${
            other.kind === 'climate'
              ? other.current === undefined
                ? ''
                : degrees(other.current)
              : readingText(other.state, other.unit)
          }`.trim()}
        </button>
      ))}
      {outside && (
        <span className="card-action has-icon device-chip">
          <Icon name="thermometer" size={20} />
          {`Outside ${degrees(outside.temperature)}`}
        </span>
      )}
    </div>
  );
};

/** A sensor: the big reading with today's low, high and average, and its graph over a range. */
export const SensorDetail = ({
  entity,
  onBack,
  onOpen,
}: {
  entity: FrameEntity;
  onBack: () => void;
  onOpen: (detail: { kind: DetailKind; id: string }) => void;
}) => {
  const [range, setRange] = useState<SensorRange>('24h');
  const { read, retry } = useSensorRange(entity.id, range);
  const area = useAreaName(entity.area);
  const unit = entity.unit ?? (read.status === 'ready' ? read.series?.unit : undefined);
  const numeric = Number.isFinite(Number(entity.state));
  // The graph's Now and the stats' today move on once a minute.
  const now = useMinute();
  const points = read.status === 'ready' ? (read.series?.points ?? []) : [];
  const stats = sensorStats(points, range, new Date(now));

  return (
    <div className={`detail sensor-detail ${sensorLook(unit).tone}`}>
      <DetailHeader title={entity.shortName ?? entity.name} subtitle={area} onBack={onBack} />
      <div className="sensor-summary">
        <div className="sensor-now" aria-live="polite">
          {numeric ? readingText(entity.state, unit) : stateText(entity)}
        </div>
        {stats?.map(({ label, value, note }) => (
          <div key={label} className="sensor-stat">
            <span className="sensor-stat-label lock-note">{label}</span>
            <span className="sensor-stat-value stat-value">{readingText(String(value), unit)}</span>
            <span className="sensor-stat-note mono lock-note">{note}</span>
          </div>
        ))}
        <div className="segments sensor-ranges" role="group" aria-label="Range">
          {SENSOR_RANGES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={id === range ? 'segment is-on' : 'segment'}
              aria-pressed={id === range}
              onClick={() => setRange(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ChartPanel read={read} range={range} unit={unit} now={now} onRetry={retry} />
      <Related entity={entity} onOpen={onOpen} />
    </div>
  );
};
