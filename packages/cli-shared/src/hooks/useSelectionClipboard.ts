import { spawn } from 'node:child_process';

import { type CliRenderer, CliRenderEvents, type Selection } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect } from 'react';

const copyToMacClipboard = (text: string): boolean => {
  if (process.platform !== 'darwin') return false;

  try {
    const child = spawn('pbcopy', { stdio: ['pipe', 'ignore', 'ignore'] });

    child.stdin.end(text);

    return true;
  } catch {
    // The caller reports an unavailable clipboard without echoing copied text.

    return false;
  }
};

const copySelection = (renderer: CliRenderer, selection: Selection) => {
  const text = selection.getSelectedText();

  if (!text) return;

  if (copyToMacClipboard(text)) return;

  renderer.copyToClipboardOSC52(text);
};

export const useSelectionClipboard = () => {
  const renderer = useRenderer();

  useEffect(() => {
    const handleSelection = (selection: Selection) => {
      copySelection(renderer, selection);
    };

    renderer.on(CliRenderEvents.SELECTION, handleSelection);

    return () => {
      renderer.off(CliRenderEvents.SELECTION, handleSelection);
    };
  }, [renderer]);
};
