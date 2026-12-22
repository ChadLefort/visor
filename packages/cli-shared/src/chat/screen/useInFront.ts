import { useBlur, useFocus } from '@opentui/react';
import { useState } from 'react';

export type InFront = { inFront: boolean; reported: boolean };

export const useInFront = () => {
  // oxlint-disable-next-line visor/comments -- not every terminal reports focus
  // A terminal that never says it lost focus counts as the window in front.
  const [state, setState] = useState<InFront>({ inFront: true, reported: false });

  useFocus(() => setState({ inFront: true, reported: true }));
  useBlur(() => setState({ inFront: false, reported: true }));

  return state;
};
