import { useEffect, useState } from 'react';

export const useNow = (ticking: boolean) => {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!ticking) return;

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [ticking]);

  return now;
};
