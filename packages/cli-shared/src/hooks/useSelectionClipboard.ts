import { spawn } from 'node:child_process';

import { CliRenderEvents } from '@opentui/core';
import type { CliRenderer, Selection } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect } from 'react';

const copyToMacClipboard = (text: string): boolean => {
  // oxlint-disable-next-line visor/comments -- which clipboard pbcopy fills
  // Over SSH, pbcopy fills the other Mac's clipboard, so the terminal's own is asked instead.
  if (process.platform !== 'darwin' || process.env.SSH_CONNECTION) return false;

  try {
    const child = spawn('pbcopy', { stdio: ['pipe', 'ignore', 'ignore'] });

    child.stdin.end(text);

    return true;
  } catch {
    return false;
  }
};

export const copyText = (renderer: CliRenderer, text: string) => {
  if (copyToMacClipboard(text)) return;

  renderer.copyToClipboardOSC52(text);
};

const copySelection = (renderer: CliRenderer, selection: Selection) => {
  const text = selection.getSelectedText();

  if (text) copyText(renderer, text);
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
