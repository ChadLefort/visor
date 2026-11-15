import { GithubIcon, JiraIcon } from '@visor/ui/BrandIcons';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { Calendar } from 'lucide-react';
import { type ReactNode, useRef } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import {
  ACT_LINE,
  NEEDS_ITEMS,
  NEEDS_LOOP,
  NEEDS_REST,
  needsRows,
  SORT_AT,
} from './needs-timeline';

const ROW_HEIGHT = 64;
const SOURCES = ['Calendar', 'GitHub', 'Jira', 'Agent'] as const;

const SOURCE_ICON: Record<(typeof SOURCES)[number], ReactNode> = {
  Calendar: <Calendar size={16} aria-hidden="true" />,
  GitHub: <GithubIcon size={16} />,
  Jira: <JiraIcon size={16} />,
  Agent: <SentinelMark size={16} />,
};

/** Which sources have sent something by second `t`, so their chips light as items arrive. */
const sentBy = (t: number) => new Set(needsRows(t).map(({ item }) => item.source));

/** Needs you, split: the sources on one side feed the panel on the other, which sorts and clears. */
export const NeedsYou = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), NEEDS_LOOP, NEEDS_REST);
  const rows = needsRows(t);
  const lit = sentBy(t);
  const line = t < SORT_AT ? "Ordered by what can't wait" : ACT_LINE;

  return (
    <section ref={ref} id="needs" className="band band-sidebar needs" aria-labelledby="needs-title">
      <div className="needs-copy">
        <h2 id="needs-title" className="display">
          What needs you, first
        </h2>
        <p className="factory-caption">
          <TypedLine text={line} elapsed={t < SORT_AT ? t : t - SORT_AT} />
        </p>
        <ul className="sources" aria-label="Where it comes from">
          {SOURCES.map((source) => (
            <li
              key={source}
              className={`source need-${source.toLowerCase()}${lit.has(source) ? ' source-lit' : ''}`}
            >
              {SOURCE_ICON[source]}
              {source}
              <span>{NEEDS_ITEMS.filter((item) => item.source === source).length}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="needs-panel" style={{ height: ROW_HEIGHT * NEEDS_ITEMS.length + 56 }}>
        <p className="needs-head">
          Needs you <span className="count">{rows.filter((row) => !row.acted).length}</span>
        </p>
        <ul>
          {rows.map(({ item, acted }, index) => (
            <li
              key={item.title}
              className={`need need-${item.source.toLowerCase()}${acted ? ' need-acted' : ''}`}
              style={{ transform: `translateY(${index * ROW_HEIGHT}px)` }}
            >
              <span className="need-text">
                <b>{item.title}</b>
                <span>{item.meta}</span>
              </span>
              <span className="need-action">{acted ? item.done?.label : item.action}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};
