import './needs.css';

import { MousePointer2 } from 'lucide-react';
import { useRef } from 'react';

import { DotCanvas } from '../dither/DotCanvas';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Section } from '../section/Section';
import { needDots, ROW } from './need-dots';
import {
  ACT_LINE,
  NEEDS_LOOP,
  NEEDS_REST,
  needsRows,
  placeAt,
  pointerAt,
  SORT_AT,
  wipeAt,
} from './needs-timeline';

const ROW_HEIGHT = ROW * 3;

export const NeedsYou = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), NEEDS_LOOP, NEEDS_REST);
  const rows = needsRows(t);
  const pointer = pointerAt(t);
  const waiting = rows.filter((row) => !row.acted).length;

  const scene = needDots(
    rows.map(({ item }) => item),
    t,
  );

  return (
    <Section
      ref={ref}
      id="needs"
      name="needs you"
      words="everything that waits on you, from your agents, github and your servers, on top of a sidebar that changes with where you are: projects, pull requests, files."
    >
      <div className="panel">
        <div className="panel-head">
          <p className="part-ask">
            <TypedLine
              text={t < SORT_AT ? "Ordered by what can't wait" : ACT_LINE}
              elapsed={t < SORT_AT ? t : t - SORT_AT}
            />
          </p>
          <p className="needs-count">
            <span className="marker">{waiting}</span> left
          </p>
        </div>
        <DotCanvas className="need-dots" scene={scene}>
          <ul>
            {rows.map(({ item, acted }, index) => {
              const { shown, gone } = wipeAt(item, t);

              return (
                <li
                  key={item.title}
                  className={`need need-${item.kind}${acted ? ' need-acted' : ''}${index === pointer ? ' need-at' : ''}`}
                  style={{
                    transform: `translateY(${placeAt(item, t) * ROW_HEIGHT}px)`,
                    clipPath: `inset(0 ${(1 - shown) * 100}% 0 ${gone * 100}%)`,
                  }}
                >
                  <b>{item.title}</b>
                  <span className="need-meta">{item.meta}</span>
                  <span className="need-action">{acted ? item.done?.label : item.action}</span>
                </li>
              );
            })}
          </ul>
          <MousePointer2
            className={`needs-pointer${pointer === undefined ? '' : ' shown'}`}
            style={{ transform: `translateY(${(pointer ?? 6) * ROW_HEIGHT}px)` }}
            aria-hidden="true"
          />
        </DotCanvas>
      </div>
    </Section>
  );
};
