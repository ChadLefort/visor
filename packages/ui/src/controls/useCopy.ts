import { useState } from 'react';

export const copyText = (text: string): Promise<boolean> =>
  navigator.clipboard?.writeText(text).then(
    () => true,
    () => false,
  ) ?? Promise.resolve(false);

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
