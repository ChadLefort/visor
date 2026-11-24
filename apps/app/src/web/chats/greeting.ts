import { useEffect, useState } from 'react';

let played = false;

export const useGreetingPlays = () => {
  const [plays] = useState(() => !played);

  useEffect(() => {
    played = true;
  }, []);

  return plays;
};
