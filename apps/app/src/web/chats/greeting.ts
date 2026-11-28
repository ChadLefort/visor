import { useEffect, useState } from 'react';

import { switchedHere } from '~/web/pwa/launch-protocol';

let played = false;

/**
 * Whether the greeting types itself out: once a page load, and only on a page the app opened with.
 * A page a switch opened, or one another instance's app frames, shows it typed.
 */
export const useGreetingPlays = () => {
  const [plays] = useState(() => !played && !switchedHere());

  useEffect(() => {
    if (plays) played = true;
  }, [plays]);

  return plays;
};
