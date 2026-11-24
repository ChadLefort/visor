import type { GitAction, GitStatus } from '@visor/shared/git';
import { createContext } from 'react';

import type { Dragged, GraphOption } from './graph-drops';

/** Where on screen a popover opens, as a pointer or an element's lower left corner gives it. */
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
