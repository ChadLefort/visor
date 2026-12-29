import { readingText } from '@visor/frame-shared/devices/format';
import { sparkPaths, thresholdGradient } from '@visor/frame-shared/devices/graph';
import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import { sensorVariant } from '@visor/frame-shared/layout/cards';
import type { CardSize } from '@visor/frame-shared/layout/cards';
import type { FrameEntity } from '@visor/frame-shared/wire/frame';
import { useId } from 'react';

import type { View } from '../active/view';
import { useFrame } from '../data/store';
import { stateText } from '../home/entity';
import { sensorLook } from '../home/sensor';
import { sensorThresholds } from '../home/sensor-graph';
import { CardHead } from '../home/SmallCards';
import { CardIcon } from '../ui/OwnerIcon';
import { GradientDefs } from './GradientDefs';

const round = (value: number) => Math.round(value * 10) / 10;

// Where the header's text ends, in px from the card's left: padding, icon box and gap, then the
// longest line at about 0.55 of its font a character.
const textEnd = (lines: { text: string; font: number }[]) =>
  18 + 48 + 12 + Math.max(...lines.map(({ text, font }) => text.length * 0.55 * font)) + 12;

const SensorGraph = ({
  graph,
  end,
  unit,
}: {
  graph: NonNullable<ReturnType<typeof sparkPaths>>;
  end: number;
  unit: string | undefined;
}) => {
  const gradId = useId();
  const thresholds = sensorThresholds(unit);

  const gradient = thresholds
    ? thresholdGradient(
        thresholds,
        (value) =>
          graph.bottom -
          ((value - graph.low) / (graph.high - graph.low || 1)) * (graph.bottom - graph.top),
      )
    : undefined;

  const paint = gradient ? `url(#${gradId})` : undefined;

  return (
    <div
      className="sensor-graph"
      style={{ left: `max(38%, calc(${Math.ceil(end)}px * var(--scale)))` }}
    >
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        {gradient && <GradientDefs id={gradId} gradient={gradient} />}
        <path className="sensor-area" d={graph.area} style={paint ? { fill: paint } : undefined} />
        <path
          className="sensor-line"
          d={graph.line}
          style={paint ? { stroke: paint } : undefined}
        />
      </svg>
    </div>
  );
};

export const SensorCard = ({
  entity,
  icon: owner,
  size,
  tab,
  onView,
}: {
  entity: FrameEntity;
  icon?: FrameIconName;
  size: CardSize;
  tab: string;
  onView: (view: View) => void;
}) => {
  const history = useFrame('history')?.[entity.id];
  const unit = entity.unit ?? history?.unit;
  const { icon, tone } = sensorLook(unit);
  const numeric = Number.isFinite(Number(entity.state));
  const value = numeric ? readingText(entity.state, unit) : stateText(entity);

  const graph =
    numeric && sensorVariant(size) === 'graph' && history ? sparkPaths(history.points) : undefined;

  const mark = unit?.startsWith('°') ? '°' : (unit ?? '');

  const range =
    graph && size.h >= 3
      ? `${round(graph.low)}${mark} to ${round(graph.high)}${mark} today`
      : undefined;

  const end = textEnd([
    { text: entity.name, font: 18 },
    { text: value, font: 15 },
    ...(range ? [{ text: range, font: 13 }] : []),
  ]);

  return (
    <section
      className={`tile small-card sensor-card ${tone}${graph ? ' has-graph' : ''}`}
      aria-label={entity.name}
    >
      <CardHead
        glyph={
          <span className="tile-icon is-tinted">
            <CardIcon owner={owner} name={icon} />
          </span>
        }
        name={entity.name}
        status={value}
        onDetail={() => onView({ tab, detail: { kind: 'sensor', id: entity.id } })}
      />
      {range && <span className="sensor-range">{range}</span>}
      {graph && <SensorGraph graph={graph} end={end} unit={unit} />}
    </section>
  );
};
