import { useRenderer } from '@opentui/react';

import { useToast } from '../components/Toast';
import { copyText } from './useSelectionClipboard';

export const useCopy = () => {
  const renderer = useRenderer();
  const { toast } = useToast();

  return (text: string) => {
    copyText(renderer, text);
    toast(`Copied ${text}`);
  };
};
