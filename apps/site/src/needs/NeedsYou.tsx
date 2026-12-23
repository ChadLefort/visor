import '../wallpaper/wallpaper.css';
import './needs.css';

import { cssVars } from '@visor/shared/appearance/css-vars';
import {
  CircleX,
  GitMerge,
  GitPullRequest,
  GitPullRequestArrow,
  HardDrive,
  MessageCircleQuestionMark,
  MousePointer2,
  TriangleAlert,
} from 'lucide-react';
import { useRef } from 'react';
import type { ReactNode } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Section } from '../section/Section';
import {
  ACT_LINE,
  NEEDS_ITEMS,
  NEEDS_LOOP,
  NEEDS_REST,
  needsRows,
  pointerAt,
  SORT_AT,
} from './needs-timeline';
import type { NeedKind } from './needs-timeline';

const ROW_HEIGHT = 62;

const ICONS: Record<NeedKind, ReactNode> = {
  question: <MessageCircleQuestionMark />,
  publish: <GitPullRequestArrow />,
  failing: <CircleX />,
  conflicts: <TriangleAlert />,
  review: <GitPullRequest />,
  merge: <GitMerge />,
  disk: <HardDrive />,
};

export const NeedsYou = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), NEEDS_LOOP, NEEDS_REST);
  const rows = needsRows(t);
  const pointer = pointerAt(t);

  return (
    <Section
      ref={ref}
      id="needs"
      name="needs you"
      words="one list of everything that waits on you, from your agents, github and your servers. what can't wait comes first."
    >
      <p className="part-hint">
        <TypedLine
          text={t < SORT_AT ? "Ordered by what can't wait" : ACT_LINE}
          elapsed={t < SORT_AT ? t : t - SORT_AT}
        />
      </p>
      <div className="wallpaper needs-stage">
        <div className="glass needs-panel">
          <p className="needs-head">
            Needs you <span>{rows.filter((row) => !row.acted).length}</span>
          </p>
          <ul style={{ height: ROW_HEIGHT * NEEDS_ITEMS.length }}>
            {rows.map(({ item, acted }, index) => (
              <li
                key={item.title}
                className={`need need-${item.kind}${acted ? ' need-acted' : ''}${index === pointer ? ' need-at' : ''}`}
                style={{ transform: `translateY(${index * ROW_HEIGHT}px)` }}
              >
                <span className="need-icon" aria-hidden="true">
                  {ICONS[item.kind]}
                </span>
                <span className="need-text">
                  <b>{item.title}</b>
                  <span>{item.meta}</span>
                </span>
                <span className="need-action">{acted ? item.done?.label : item.action}</span>
              </li>
            ))}
          </ul>
          <MousePointer2
            className={`needs-pointer${pointer === undefined ? '' : ' shown'}`}
            style={cssVars({ '--row': `${(pointer ?? 6) * ROW_HEIGHT}px` })}
            aria-hidden="true"
          />
        </div>
      </div>
    </Section>
  );
};
