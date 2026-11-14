import { useReducer } from 'react';

type Patch<State> = Partial<State> | ((state: State) => Partial<State>);

/** View-local state updated by merging patches; `update` is stable, so effects can depend on it. */
export const usePatchState = <State extends object>(initial: State) =>
  useReducer(
    (state: State, patch: Patch<State>) => ({
      ...state,
      ...(typeof patch === 'function' ? patch(state) : patch),
    }),
    initial,
  );
