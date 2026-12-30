import { useRenderer } from '@opentui/react';

import { toast } from '../components/Toast';
import { copyText } from './useSelectionClipboard';

export const useCopy = () => {
  const renderer = useRenderer();

  return (text: string) => {
    copyText(renderer, text);
    toast(`Copied ${text}`);
  };
};
