import { runCommand } from '@visor/ui/commands/registry';
import { useLayoutEffect } from 'react';

type PhoneBridge = { postMessage: (message: unknown) => void };

type PhoneWindow = {
  webkit?: { messageHandlers?: { visorEditor?: PhoneBridge } };
  visorPhone?: { run: (command: string) => boolean };
};

/**
 * The iPhone app's editor shows the Code view in a web view under its own bar. There, the page hides
 * the rows that bar stands in for (phone-host.css) and lets the app run what the page offers, like
 * Comment on these lines from the iPhone's edit menu. Nothing changes anywhere else.
 */
export const startPhoneHost = (win: PhoneWindow, root: HTMLElement) => {
  const bridge = win.webkit?.messageHandlers?.visorEditor;

  if (!bridge) return false;

  root.setAttribute('data-phone-host', '');
  win.visorPhone = { run: runCommand };
  bridge.postMessage({ type: 'ready' });

  return true;
};

/** React owns <html> and drops attributes it didn't render, so this runs once it has taken over. */
export const usePhoneHost = () => {
  useLayoutEffect(() => {
    startPhoneHost(window as PhoneWindow, document.documentElement);
  }, []);
};
