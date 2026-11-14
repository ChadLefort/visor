import { useState } from 'react';

// Resolves false where the clipboard is missing or refused, so callers never see a rejection.
export const copyText = (text: string): Promise<boolean> =>
  navigator.clipboard?.writeText(text).then(
    () => true,
    () => false,
  ) ?? Promise.resolve(false);

// Copies a value and reports it for a moment, so the copy is seen to have worked.
export const useCopy = () => {
  const [copied, setCopied] = useState(false);

  const copy = (value: string) => {
    void copyText(value).then((done) => {
      if (!done) return;

      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return { copied, copy };
};
