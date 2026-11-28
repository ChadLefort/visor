import { useIsMobile } from '@visor/ui/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronDown, ChevronRight, Lock } from 'lucide-react';
import { type FC, lazy, Suspense, useRef, useState } from 'react';
import {
  Button,
  type Key,
  type Selection,
  Switch,
  Tree,
  TreeItem,
  TreeItemContent,
} from 'react-aria-components';

import { useRememberHeights } from '~/web/shared/remembered-heights';

import {
  type CapabilityGroup,
  type CapabilityItem,
  compact,
  countLine,
  type ListView,
  matches,
  type Scope,
  type Show,
  shows,
  tokensOn,
} from './capability-list';
import { CapabilityMenu } from './CapabilityMenu';
import { PanelFilter, SettingsPanel } from './SettingsPanel';

// Only once a row is opened, so the list draws without them.
const CapabilityDetail = lazy(() =>
  import('./CapabilityDetail').then((module) => ({ default: module.CapabilityDetail })),
);

const CapabilityInlineDetail = lazy(() =>
  import('./CapabilityDetail').then((module) => ({ default: module.CapabilityInlineDetail })),
);

const GROUP = 'group:';

type Toggle = (name: string, on: boolean) => void;

type RowSettings = {
  disabled: boolean;
  /** On a phone, the opened row shows its detail under it. */
  inline: boolean;
  onToggle: Toggle;
};

type RowProps = RowSettings & { item: CapabilityItem };

// Two actions: the row opens its detail, and its switch, which takes its own presses, turns it on
// or off. A lock stands in for a switch that can't move.
const CapabilityRow: FC<RowProps> = ({ item, disabled, inline, onToggle }) => (
  <TreeItem
    id={item.name}
    textValue={item.name}
    aria-label={item.name}
    className="capability-row"
    data-name={item.name}
    data-off={item.on ? undefined : true}
  >
    <TreeItemContent>
      {({ isSelected }) => (
        <>
          <div className="capability-row-line">
            <span className="capability-row-name">{item.name}</span>
            <span className="capability-row-brief">{item.brief}</span>
            {item.lock ? (
              <span className="capability-lock" role="img" aria-label={item.lock.label}>
                <Lock size={16} aria-hidden="true" />
              </span>
            ) : (
              <Switch
                className="switch capability-row-switch"
                aria-label={item.name}
                isSelected={item.on}
                isDisabled={disabled}
                onChange={(on) => onToggle(item.name, on)}
                // Space is the switch's own, not the row's, which would take it to open the row.
                onKeyDown={(event) => {
                  if (event.key !== ' ') event.continuePropagation();
                }}
                data-setting-field
              >
                <span className="switch-track" aria-hidden="true" />
              </Switch>
            )}
            <ChevronRight className="capability-row-arrow" size={16} aria-hidden="true" />
          </div>
          {inline && isSelected && (
            <Suspense>
              <CapabilityInlineDetail item={item} />
            </Suspense>
          )}
        </>
      )}
    </TreeItemContent>
  </TreeItem>
);

type GroupProps = {
  group: CapabilityGroup;
  /** Its rows that pass the search and the menu's choices. */
  shown: CapabilityItem[];
  noun: readonly [string, string];
  rows: RowSettings;
  /** Folds or opens it, for a press anywhere on its head. */
  onFold: () => void;
};

// A group's head: its title, how many it has and are on, and what those on add up to.
const CapabilityGroupItem: FC<GroupProps> = ({ group, shown, noun, rows, onFold }) => {
  const count = countLine(group.items, noun);
  const known = group.items.some((item) => item.tokens !== undefined);
  const tokens = compact(tokensOn(group.items));

  return (
    <TreeItem
      id={`${GROUP}${group.id}`}
      textValue={group.title ?? group.id}
      aria-label={`${group.title}, ${count}${known ? `, ${tokens} tokens` : ''}`}
      className="capability-group"
      onAction={onFold}
    >
      <TreeItemContent>
        <div className="capability-group-line">
          <Button slot="chevron" className="capability-group-chevron">
            <ChevronDown size={16} aria-hidden="true" />
          </Button>
          <span className="capability-group-name">
            <span className="capability-group-title">{group.title}</span>
            <span className="capability-group-count">{count}</span>
          </span>
          {known && (
            <span className="capability-group-tokens">
              <span className="mono">{tokens}</span> tokens
            </span>
          )}
        </div>
      </TreeItemContent>
      {shown.map((item) => (
        <CapabilityRow key={item.name} item={item} {...rows} />
      ))}
    </TreeItem>
  );
};

type CapabilityListProps = {
  label: string;
  /** What the list holds, singular and plural, like tool and tools. */
  noun: readonly [string, string];
  groups: CapabilityGroup[];
  onToggle: Toggle;
  disabled: boolean;
  /** The search, menu choices and open row, which the page keeps across its tabs. */
  view: ListView;
  onView: (change: Partial<ListView>) => void;
};

const pickedOf = (keys: Selection) =>
  keys === 'all' ? undefined : [...keys].find((key): key is string => typeof key === 'string');

// The search, the menu's choices and rows switched under them, which stay until either changes so
// they don't vanish from under the pointer and focus.
const useNarrowing = (
  items: readonly CapabilityItem[],
  { filter, show, scope }: ListView,
  onView: (change: Partial<ListView>) => void,
) => {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const query = filter.trim().toLowerCase();

  const reset = (change: Partial<ListView>) => {
    onView(change);
    setKept(new Set());
  };

  return {
    filter,
    query,
    show,
    scope,
    setFilter: (next: string) => reset({ filter: next }),
    setShow: (next: Show) => reset({ show: next }),
    setScope: (next: Scope | undefined) => reset({ scope: next }),
    keep: (name: string) => setKept((names) => new Set(names).add(name)),
    passes: (item: CapabilityItem) =>
      (kept.has(item.name) || shows(item, show, scope)) && matches(item, query),
    whole: items.every((item) => shows(item, show, scope)) && !query,
  };
};

// Which groups are open: all but those folded, and every one while a search is on.
const useFolds = (groups: readonly CapabilityGroup[], searching: boolean) => {
  const [folded, setFolded] = useState<ReadonlySet<Key>>(new Set());
  const keys = groups.filter((group) => group.title).map((group) => `${GROUP}${group.id}`);

  return {
    keys,
    folded: folded.size > 0,
    expanded: keys.filter((key) => searching || !folded.has(key)),
    onExpandedChange: (open: Set<Key>) => setFolded(new Set(keys.filter((key) => !open.has(key)))),
    fold: (key: string) =>
      setFolded((now) => {
        const next = new Set(now);

        if (!next.delete(key)) next.add(key);

        return next;
      }),
  };
};

type TreeProps = {
  label: string;
  noun: readonly [string, string];
  groups: CapabilityGroup[];
  narrowing: ReturnType<typeof useNarrowing>;
  folds: ReturnType<typeof useFolds>;
  picked: string | undefined;
  onPick: (name: string | undefined) => void;
  treeRef: (tree: HTMLDivElement | null) => void;
  rows: RowSettings;
};

// Rows are a tree's, so the arrow keys and Vim's j and k move through them across groups, and a
// group head's arrows fold it. Heads open and fold; only rows are picked.
const CapabilityTree: FC<TreeProps> = ({
  label,
  noun,
  groups,
  narrowing,
  folds,
  picked,
  onPick,
  treeRef,
  rows,
}) => (
  <Tree
    ref={treeRef}
    aria-label={label}
    className="capability-tree"
    selectionMode="single"
    selectedKeys={picked ? [picked] : []}
    onSelectionChange={(keys) => onPick(pickedOf(keys))}
    disabledKeys={folds.keys}
    disabledBehavior="selection"
    expandedKeys={folds.expanded}
    onExpandedChange={folds.onExpandedChange}
    renderEmptyState={() => (
      <p className="capability-empty">
        {narrowing.query ? `Nothing matches “${narrowing.filter}”.` : 'Nothing here.'}
      </p>
    )}
    {...{ [VIM.pane]: true }}
  >
    {groups.map((group) => {
      const shown = group.items.filter(narrowing.passes);

      if (!group.title)
        return shown.map((item) => <CapabilityRow key={item.name} item={item} {...rows} />);

      return shown.length ? (
        <CapabilityGroupItem
          key={group.id}
          group={group}
          shown={shown}
          noun={noun}
          rows={rows}
          onFold={() => folds.fold(`${GROUP}${group.id}`)}
        />
      ) : undefined;
    })}
  </Tree>
);

/**
 * A list of tools, skills or MCP servers in groups that fold, each with what its rows add up to.
 * Picking a row opens what it says in full: beside the list on a wide screen, under the row on a
 * phone. Escape, the panel's close button or picking it again closes it.
 */
export const CapabilityList: FC<CapabilityListProps> = ({
  label,
  noun,
  groups,
  onToggle,
  disabled,
  view,
  onView,
}) => {
  const inline = useIsMobile();
  const items = groups.flatMap((group) => group.items);
  const narrowing = useNarrowing(items, view, onView);
  const folds = useFolds(groups, narrowing.query !== '');
  const { picked } = view;
  const setPicked = (name: string | undefined) => onView({ picked: name });
  const [tree, setTree] = useState<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const item = items.find(({ name }) => name === picked);

  // Every row and head as tall as it is, for the next visit's bones; only the whole list, open.
  useRememberHeights(`settings:${label}`, narrowing.whole && !folds.folded && !item ? tree : null, {
    items: '[role="row"]',
  });

  if (!items.length) return null;

  const toggle: Toggle = (name, on) => {
    narrowing.keep(name);
    onToggle(name, on);
  };

  const close = () => {
    setPicked(undefined);
    body.current
      ?.querySelector<HTMLElement>(`[role="row"][data-name="${CSS.escape(picked ?? '')}"]`)
      ?.focus();
  };

  return (
    <SettingsPanel
      title={label}
      toolbar={
        <>
          <PanelFilter label={label} value={narrowing.filter} onChange={narrowing.setFilter} />
          <CapabilityMenu
            noun={noun[1]}
            items={items}
            show={narrowing.show}
            scoped={items.some((each) => each.scope)}
            scope={narrowing.scope}
            onShow={narrowing.setShow}
            onScope={narrowing.setScope}
          />
        </>
      }
    >
      <div ref={body} className="capability-body" data-picked={item && !inline ? true : undefined}>
        <CapabilityTree
          label={label}
          noun={noun}
          groups={groups}
          narrowing={narrowing}
          folds={folds}
          picked={picked}
          onPick={setPicked}
          treeRef={setTree}
          rows={{ disabled, inline, onToggle: toggle }}
        />
        {item && !inline && (
          <Suspense>
            <CapabilityDetail item={item} disabled={disabled} onToggle={toggle} onClose={close} />
          </Suspense>
        )}
      </div>
    </SettingsPanel>
  );
};
