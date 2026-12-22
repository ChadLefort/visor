import type { GitGraphRow, GitPill } from '@visor/shared/git/git';
import { branchAt, commitOffers, pillOffers } from '@visor/shared/git/graph-offers';
import type { GraphOffer } from '@visor/shared/git/graph-offers';
import type { ContextMenuItem, ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { copyText } from '@visor/ui/controls/useCopy';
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
import type { LucideIcon } from 'lucide-react';

import type { GraphContextValue, Point } from './graph-context';

type Menu = { at: Point; graph: GraphContextValue };

const ICONS: Record<string, LucideIcon> = {
  checkout: ArrowRightLeft,
  merge: GitMerge,
  rebase: GitPullRequestArrow,
  'cherry-pick': Cherry,
  revert: Undo2,
  push: Upload,
  delete: Trash2,
};

const offering =
  ({ at, graph }: Menu) =>
  ({ id, label, title, action, danger }: GraphOffer): ContextMenuItem => ({
    id,
    label,
    icon: ICONS[id],
    ...(danger ? { tone: 'danger' } : {}),
    onAction: () => graph.offer({ at, title, action }),
  });

const naming = ({ at, graph }: Menu, ref: string): ContextMenuItem => ({
  id: 'branch',
  label: 'Create branch here…',
  icon: GitBranchPlus,
  onAction: () => graph.offer({ at, ...branchAt(ref) }),
});

const copying = (id: string, label: string, text: string): ContextMenuItem => ({
  id,
  label,
  icon: Copy,
  onAction: () => void copyText(text),
});

const focusing = ({ graph }: Menu, name: string): ContextMenuItem | undefined =>
  graph.focus && {
    id: 'focus',
    label: graph.focus.names.includes(name) ? 'Unfocus' : 'Focus',
    icon: Crosshair,
    onAction: () => graph.focus?.toggle(name),
  };

export const commitMenu = (
  row: GitGraphRow,
  menu: Menu,
  open: () => void,
  ask: () => void,
  compare?: () => void,
): ContextMenuSections => {
  const { checkout, changes, reset } = commitOffers(row, menu.graph.status);
  const offer = offering(menu);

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
      offer(checkout),
      naming(menu, row.short),
    ],
    [
      ...changes.map(offer),
      { id: 'reset', label: reset.label, icon: RotateCcw, items: reset.modes.map(offer) },
    ],
    [copying('copy', 'Copy SHA', row.id)],
  ];
};

export const pillMenu = (pill: GitPill, menu: Menu): ContextMenuSections => {
  if (pill.kind === 'head') return [];

  const { checkout, names, changes } = pillOffers(pill, menu.graph.status);
  const offer = offering(menu);

  return [
    [
      checkout && offer(checkout),
      names ? naming(menu, pill.name) : undefined,
      focusing(menu, pill.name),
    ],
    changes.map(offer),
    [copying('copy', 'Copy name', pill.name)],
  ];
};
