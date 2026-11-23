import type { GitAction, GitStatus } from '@visor/shared/git';
import { createContext } from 'react';

import type { Dragged, GraphOption } from './graph-drops';

/** Where on screen a popover opens, as a pointer or an element's lower left corner gives it. */
export type Point = { x: number; y: number };

export const pointOf = (element: Element | null): Point => {
  const rect = element?.getBoundingClientRect();

  return { x: rect?.left ?? 0, y: rect?.bottom ?? 0 };
};

/** What a drop or a menu asks of the graph's popover: a choice, one action's preview, or a name. */
export type GraphOffer = { at: Point; title: string } & (
  { options: GraphOption[] } | { action: GitAction } | { naming: (name: string) => GitAction }
);

/** The branches the graph focuses on, and how to add or take away one. */
export type GraphFocus = { names: readonly string[]; toggle: (name: string) => void };

/** What the graph's rows and labels share to take drops and open menus. */
export type GraphContextValue = {
  status: GitStatus;
  dragging: Dragged | undefined;
  setDragging: (dragged: Dragged | undefined) => void;
  offer: (offer: GraphOffer) => void;
  focus?: GraphFocus;
};

export const GraphContext = createContext<GraphContextValue | undefined>(undefined);
