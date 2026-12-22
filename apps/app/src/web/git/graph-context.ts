import type { GitAction, GitStatus } from '@visor/shared/git/git';
import type { Dragged, GraphOption } from '@visor/shared/git/graph-drops';
import { createContext } from 'react';

export const COMMIT_TYPE = 'application/x-visor-git-commit';
export const BRANCH_TYPE = 'application/x-visor-git-branch';

export type Point = { x: number; y: number };

export const pointOf = (element: Element | null): Point => {
  const rect = element?.getBoundingClientRect();

  return { x: rect?.left ?? 0, y: rect?.bottom ?? 0 };
};

export type GraphOffer = { at: Point; title: string } & (
  { options: GraphOption[] } | { action: GitAction } | { naming: (name: string) => GitAction }
);

export type GraphFocus = { names: readonly string[]; toggle: (name: string) => void };

export type GraphContextValue = {
  status: GitStatus;
  dragging: Dragged | undefined;
  setDragging: (dragged: Dragged | undefined) => void;
  offer: (offer: GraphOffer) => void;
  focus?: GraphFocus;
};

export const GraphContext = createContext<GraphContextValue | undefined>(undefined);
