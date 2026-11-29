import { useState } from 'react';

export const useKeptKey = <T>(value: T | undefined) => {
  const [kept, setKept] = useState<{ from: T; to: T }>();
  const key = kept && value === kept.to ? kept.from : value;

  return { key, keep: (to: T) => setKept({ from: key ?? to, to }) };
};
