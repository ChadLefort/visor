import { Button } from '@visor/ui/controls';
import { Bone, Lines, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronLeft } from 'lucide-react';
import type { FC } from 'react';

import { useRememberedHeights } from '@/web/shared/remembered-heights';

import { useRememberedCount } from '../remembered-counts';
import {
  MEMORY_ABOUT,
  MEMORY_GROUPS,
  MEMORY_INTRO,
  REVIEW_ABOUT,
  REVIEW_TITLE,
  shapeOf,
} from './memory-parts';

type Heights = readonly number[] | undefined;

/**
 * A part as tall as it was. Heights are kept to the hundredth and Chrome lays a length out on a
 * 64th of a pixel, rounding down, so a kept height a hair short would land a 64th shy; half a
 * hundredth more lands it exactly where it was.
 */
const heightOf = (heights: Heights, index: number) => {
  const height = heights?.[index];

  return height ? { blockSize: height + 0.005 } : undefined;
};

const SwitchBone: FC = () => <Bone width={36} height={20} />;

const FieldBone: FC<{ label: string }> = ({ label }) => (
  <div className="field">
    <span className="field-label">{label}</span>
    <Bone height="var(--control-height)" className="bone-field" />
  </div>
);

// The review's fixed words for real, with bones for its saved time, days, model and last run.
const ReviewBones: FC<{ heights: Heights }> = ({ heights }) => (
  <div className="settings-section memory-card" style={{ ...heightOf(heights, 2), ...wave(3) }}>
    <div className="memory-review-form">
      <span className="switch">
        <span className="settings-switch-label memory-card-title">
          <strong>{REVIEW_TITLE}</strong>
          <span>{REVIEW_ABOUT}</span>
        </span>
        <SwitchBone />
      </span>
      <FieldBone label="Time" />
      <div className="field">
        <span className="field-label">Days</span>
        <div className="day-picker">
          {range(7).map((day) => (
            <Bone key={day} height={34} className="bone-box" />
          ))}
        </div>
      </div>
      <FieldBone label="Model" />
      <div className="settings-actions memory-review-actions">
        <Button className="button button-quiet" isDisabled>
          Discard
        </Button>
        <Button className="button button-primary" isDisabled>
          Save
        </Button>
      </div>
    </div>
    <div className="memory-review-footer">
      <p className="settings-section-description">
        <Bone width="60%" />
      </p>
      <Button className="button" isDisabled>
        Review now
      </Button>
    </div>
  </div>
);

const RowBones: FC<{ group: string; index: number }> = ({ group, index }) => {
  const count = useRememberedCount(`memory:${group}`, 2);

  return (
    <ul>
      {range(count).map((row) => (
        <li key={row} className="memory-row">
          <span className="memory-row-link">
            <span className="memory-row-name">
              <Bone width={`${10 + ((row + index) % 3) * 3}ch`} />
              <Bone width={`${24 + ((row + index) % 4) * 4}ch`} />
            </span>
            <span className="memory-row-facts">
              <Bone width="9ch" />
            </span>
          </span>
          <SwitchBone />
        </li>
      ))}
    </ul>
  );
};

const ListBones: FC<{ heights: Heights }> = ({ heights }) => (
  <div
    className="settings-section memory-card memory-groups"
    style={{ ...heightOf(heights, 3), ...wave(6) }}
  >
    {MEMORY_GROUPS.map((group, index) => (
      <div key={group.id} className="memory-group">
        <h2>{group.title}</h2>
        <RowBones group={group.id} index={index} />
      </div>
    ))}
  </div>
);

// One memory, deep linked: the way back for real, and its card as tall as it was.
const OpenBones: FC = () => {
  const heights = useRememberedHeights(shapeOf(true));

  return (
    <div className="memory-settings" {...skeleton('Loading the memory')}>
      <span className="button button-quiet memory-back" style={heightOf(heights, 0)}>
        <ChevronLeft size={18} aria-hidden="true" />
        Memory
      </span>
      <div className="card memory-card memory-page" style={heightOf(heights, 1)}>
        <Bone width="14ch" />
        <Lines count={4} />
      </div>
    </div>
  );
};

/**
 * Settings, Memory as it loads, each part as tall as it was last time here: the intro and the
 * switch's words for real, then the review and the list as bones.
 */
export const MemorySkeleton: FC<{ open: boolean }> = ({ open }) => {
  const heights = useRememberedHeights(shapeOf(false));

  if (open) return <OpenBones />;

  return (
    <div className="memory-settings" {...skeleton('Loading memory')}>
      <p className="settings-section-description" style={heightOf(heights, 0)}>
        {MEMORY_INTRO}
      </p>
      <div className="settings-section memory-card" style={heightOf(heights, 1)}>
        <span className="switch">
          <span className="settings-switch-label memory-card-title">
            <strong>Memory</strong>
            <span>{MEMORY_ABOUT}</span>
          </span>
          <SwitchBone />
        </span>
      </div>
      <ReviewBones heights={heights} />
      <ListBones heights={heights} />
    </div>
  );
};
