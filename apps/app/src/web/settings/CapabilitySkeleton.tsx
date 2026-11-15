import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { ChevronDown, ChevronRight, ListFilter, Search } from 'lucide-react';
import type { FC } from 'react';

import { heightOf, useRememberedHeights } from '@/web/shared/remembered-heights';

import { useRememberedCount } from './remembered-counts';
import { InlineBone } from './SettingsBones';

// How many each list usually has: Visor's own tools, a few skills and no MCP servers.
const USUAL = { tools: 63, skills: 13, mcpServers: 0 };

// How many of them fall in the first group: the tools loaded on demand, which come second, and the
// skills Visor carries, which come first. MCP servers aren't grouped.
const SPLIT = {
  tools: { key: 'tools:onDemand', usual: 39, first: false },
  skills: { key: 'skills:bundled', usual: 6, first: true },
} as const;

type List = keyof typeof USUAL;

// The size of each group the list shows, leaving out empty ones, or none for a list without groups.
const useGroupSizes = (list: List, count: number) => {
  const split = list === 'mcpServers' ? undefined : SPLIT[list];
  const part = useRememberedCount(split?.key ?? list, split?.usual ?? 0);

  if (!split) return undefined;

  const sizes = split.first ? [part, count - part] : [count - part, part];

  return sizes.filter((size) => size > 0);
};

// A row's name and description, as long as names and descriptions run.
const nameChars = (index: number) => 9 + ((index * 7) % 13);
const detailChars = (index: number) => 18 + ((index * 11) % 26);

type BoneProps = { index: number; heights: readonly number[] | undefined };

const GroupBone: FC<BoneProps> = ({ index, heights }) => (
  <div
    className="capability-group"
    data-expanded
    style={{ ...wave(index % 12), ...heightOf(heights, index) }}
  >
    <div className="capability-group-line">
      <span className="capability-group-chevron">
        <ChevronDown size={16} aria-hidden="true" />
      </span>
      <span className="capability-group-name">
        <span className="capability-group-title">
          <InlineBone chars={18} />
        </span>
        <span className="capability-group-count">
          <InlineBone chars={14} />
        </span>
      </span>
      <span className="capability-group-tokens">
        <InlineBone chars={4} /> tokens
      </span>
    </div>
  </div>
);

const RowBone: FC<BoneProps> = ({ index, heights }) => (
  <div className="capability-row" style={{ ...wave(index % 12), ...heightOf(heights, index) }}>
    <div className="capability-row-line">
      <span className="capability-row-name">
        <InlineBone chars={nameChars(index)} />
      </span>
      <span className="capability-row-brief">
        <InlineBone chars={detailChars(index)} />
      </span>
      <span className="capability-row-switch">
        <Bone width={36} height={20} />
      </span>
      <ChevronRight className="capability-row-arrow" size={16} aria-hidden="true" />
    </div>
  </div>
);

// Each group's head and then its rows, flat in the order the tree draws them, so each takes the
// height its real one had at the same place.
const shape = (sizes: readonly number[] | undefined, count: number) =>
  (sizes ?? [count])
    .flatMap((size) => [
      ...(sizes ? ['group' as const] : []),
      ...range(size).map(() => 'row' as const),
    ])
    .map((kind, at) => ({ kind, at }));

/**
 * A capability list while it loads: its filter and menu button, and each group's head and rows as
 * it had them last time, each as tall. With none, the line its empty list says, as a bone.
 */
export const CapabilityListBones: FC<{ label: string; list: List }> = ({ label, list }) => {
  const count = useRememberedCount(list, USUAL[list]);
  const sizes = useGroupSizes(list, count);
  const heights = useRememberedHeights(`settings:${label}`);
  const iconOnly = useIsMobile();

  if (!count)
    return (
      <p
        className="settings-section-description settings-lines"
        {...skeleton(`Reading ${label.toLowerCase()}`)}
      >
        <Bone width="40%" />
      </p>
    );

  return (
    <section className="settings-panel" {...skeleton(`Reading ${label.toLowerCase()}`)}>
      <div className="settings-panel-toolbar">
        <span className="settings-panel-filter">
          <Search size={15} aria-hidden="true" />
          <input disabled aria-hidden="true" placeholder={`Filter ${label.toLowerCase()}`} />
        </span>
        <span
          className={
            iconOnly
              ? 'icon-button capability-menu-trigger'
              : 'button button-quiet capability-menu-trigger'
          }
        >
          {iconOnly ? <ListFilter size={18} aria-hidden="true" /> : <InlineBone chars={9} />}
        </span>
      </div>
      <div className="capability-body">
        <div className="capability-tree">
          {shape(sizes, count).map(({ kind, at }) =>
            kind === 'group' ? (
              <GroupBone key={at} index={at} heights={heights} />
            ) : (
              <RowBone key={at} index={at} heights={heights} />
            ),
          )}
        </div>
      </div>
    </section>
  );
};
