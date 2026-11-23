import { useEffect, useState } from 'react';

let played = false;

/**
 * Whether the new chat's greeting plays, typing out with Sentinel reading along: only the first time
 * it shows after the page loads. It stands still after that.
 */
export const useGreetingPlays = () => {
  const [plays] = useState(() => !played);

  useEffect(() => {
    played = true;
  }, []);

  return plays;
};
