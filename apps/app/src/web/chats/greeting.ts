import { useEffect, useState } from 'react';

import { switchedHere } from '~/web/pwa/launch-protocol';

let played = false;

export const useGreetingPlays = () => {
  const [plays] = useState(() => !played && !switchedHere());

  useEffect(() => {
    if (plays) played = true;
  }, [plays]);

  return plays;
};
