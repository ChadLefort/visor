import type { GitAction, GitGraphRow, GitPill } from '@visor/shared/git';
import type { ContextMenuItem, ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { copyText } from '@visor/ui/useCopy';
import {
  ArrowRightLeft,
  Cherry,
  Copy,
  Crosshair,
  GitBranchPlus,
  GitCommitHorizontal,
  GitCompareArrows,
  GitMerge,
  GitPullRequestArrow,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';

import type { GraphContextValue, Point } from './graph-context';

type Menu = { at: Point; graph: GraphContextValue };

const previewing =
  ({ at, graph }: Menu, title: string, action: GitAction) =>
  () =>
    graph.offer({ at, title, action });

const naming = ({ at, graph }: Menu, ref: string, label: string): ContextMenuItem => ({
  id: 'branch',
  label: 'Create branch here…',
  icon: GitBranchPlus,
  onAction: () =>
    graph.offer({
      at,
      title: `New branch at ${label}`,
      naming: (name) => ({ kind: 'branch-create', name, at: ref }),
    }),
});

const copying = (id: string, label: string, text: string): ContextMenuItem => ({
  id,
  label,
  icon: Copy,
  onAction: () => void copyText(text),
});

const checkingOut = (menu: Menu, ref: string, label: string): ContextMenuItem => ({
  id: 'checkout',
  label,
  icon: ArrowRightLeft,
  onAction: previewing(menu, `Check out ${ref}`, { kind: 'checkout', ref }),
});

// Merging it into the checked-out branch, or rebasing that branch onto it.
const intoCurrent = (menu: Menu, ref: string, label: string): ContextMenuItem[] => {
  const current = menu.graph.status.branch;

  if (!current || current === ref) return [];

  return [
    {
      id: 'merge',
      label: `Merge into ${current}`,
      icon: GitMerge,
      onAction: previewing(menu, `Merge ${label} into ${current}`, {
        kind: 'merge',
        branch: ref,
        into: current,
      }),
    },
    {
      id: 'rebase',
      label: `Rebase ${current} onto ${label}`,
      icon: GitPullRequestArrow,
      onAction: previewing(menu, `Rebase ${current} onto ${label}`, { kind: 'rebase', onto: ref }),
    },
  ];
};

const focusing = ({ graph }: Menu, name: string): ContextMenuItem | undefined =>
  graph.focus && {
    id: 'focus',
    label: graph.focus.names.includes(name) ? 'Unfocus' : 'Focus',
    icon: Crosshair,
    onAction: () => graph.focus?.toggle(name),
  };

const RESETS = [
  ['soft', 'Soft, keeping changes staged'],
  ['mixed', 'Mixed, keeping changes unstaged'],
  ['hard', 'Hard, dropping changes'],
] as const;

/**
 * A commit row's menu: open it, compare the working tree with it, ask Visor about it, check it out,
 * branch from it, and move the current branch by it.
 */
export const commitMenu = (
  row: GitGraphRow,
  menu: Menu,
  open: () => void,
  ask: () => void,
  compare?: () => void,
): ContextMenuSections => {
  const current = menu.graph.status.branch;
  const here = current ?? 'HEAD';

  return [
    [
      { id: 'open', label: 'Open commit', icon: GitCommitHorizontal, onAction: open },
      compare && {
        id: 'compare',
        label: 'Compare with working tree',
        icon: GitCompareArrows,
        onAction: compare,
      },
      { id: 'ask', label: 'Ask Visor about this commit', icon: Sparkles, onAction: ask },
      checkingOut(menu, row.id, 'Check out this commit'),
      naming(menu, row.short, row.short),
    ],
    [
      ...intoCurrent(menu, row.id, row.short),
      current && !row.own
        ? {
            id: 'cherry-pick',
            label: `Cherry-pick onto ${current}`,
            icon: Cherry,
            onAction: previewing(menu, `Cherry-pick ${row.short} onto ${current}`, {
              kind: 'cherry-pick',
              commits: [row.id],
              onto: current,
            }),
          }
        : undefined,
      {
        id: 'revert',
        label: 'Revert this commit',
        icon: Undo2,
        onAction: previewing(menu, `Revert ${row.short}`, { kind: 'revert', commit: row.id }),
      },
      {
        id: 'reset',
        label: `Reset ${here} to here`,
        icon: RotateCcw,
        items: RESETS.map(([mode, label]) => ({
          id: `reset-${mode}`,
          label,
          ...(mode === 'hard' ? { tone: 'danger' as const } : {}),
          onAction: previewing(menu, `Reset ${here} to ${row.short}`, {
            kind: 'reset',
            to: row.id,
            mode,
          }),
        })),
      },
    ],
    [copying('copy', 'Copy SHA', row.id)],
  ];
};

/** A label's menu: what its branch, remote branch or tag can do. HEAD has none of its own. */
export const pillMenu = (pill: GitPill, menu: Menu): ContextMenuSections => {
  const { status } = menu.graph;

  if (pill.kind === 'head') return [];

  const remote = status.remotes.includes('origin') ? 'origin' : status.remotes[0];
  const branch = pill.kind === 'branch';

  return [
    [
      !pill.current ? checkingOut(menu, pill.name, 'Check out') : undefined,
      pill.kind === 'remote' ? undefined : naming(menu, pill.name, pill.name),
      focusing(menu, pill.name),
    ],
    [
      ...(pill.kind === 'tag' ? [] : intoCurrent(menu, pill.name, pill.name)),
      branch && remote
        ? {
            id: 'push',
            label: `Push to ${remote}`,
            icon: Upload,
            onAction: previewing(menu, `Push ${pill.name} to ${remote}`, {
              kind: 'push',
              branch: pill.name,
              remote,
              force: false,
            }),
          }
        : undefined,
      branch && !pill.current
        ? {
            id: 'delete',
            label: 'Delete branch',
            icon: Trash2,
            tone: 'danger',
            onAction: previewing(menu, `Delete ${pill.name}`, {
              kind: 'branch-delete',
              name: pill.name,
            }),
          }
        : undefined,
    ],
    [copying('copy', 'Copy name', pill.name)],
  ];
};
