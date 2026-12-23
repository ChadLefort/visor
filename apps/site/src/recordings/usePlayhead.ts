import { useState } from 'react';

import { useStill } from '../motion/useStill';

export const usePlayhead = (rest: number) => {
  const still = useStill();
  const [failed, setFailed] = useState(false);
  const [second, setSecond] = useState(0);
  const resting = still || failed;

  return { second: resting ? rest : second, setSecond, resting, setFailed };
};
