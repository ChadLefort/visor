import { useState } from 'react';

/**
 * A key for an editor over `value`, the saved text or revision. The editor's own save keeps it as
 * it is, focus mode included, by passing what it saved to `keep`; a change from anywhere else
 * starts it over.
 */
export const useKeptKey = <T>(value: T | undefined) => {
  const [kept, setKept] = useState<{ from: T; to: T }>();
  const key = kept && value === kept.to ? kept.from : value;

  return { key, keep: (to: T) => setKept({ from: key ?? to, to }) };
};
