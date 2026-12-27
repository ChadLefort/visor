import { randomBytes } from 'node:crypto';

import { APP_NAME } from '@visor/shared/build/desktop-runtime';
import Electrobun, { BrowserWindow, Screen } from 'electrobun/main';

import type { LaunchColors } from '~/desktop/launch-colors-schema';
import { eventData } from '~/desktop/native-event';
import { createWindowControls } from '~/desktop/window-controls/controls-host';
import { windowControlsPreload } from '~/desktop/window-controls/controls-page';

import type { FinishWindow } from '../window/native';
import { placedOn } from '../window/placement';
import { keepKeyboardInPage, revealer } from '../window/reveal';
import { windowTitle } from '../window/title';
import { readSetupMessage, setupDelivery, setupPreload } from './actions';
import type { SetupAction } from './actions';
import type { SetupWindow } from './flow';
import { setupPage } from './page';
import { offeredActions, setupScreen } from './screens';
import type { SetupScreen, SetupView } from './screens';

// oxlint-disable-next-line visor/comments -- WebView2 reports a page handed to it as text under either address
const OWN_PAGE_ONLY = JSON.stringify(['^*', 'about:blank', 'data:text/html*']);

const titleFor = (view: SetupView) =>
  windowTitle(view.kind === 'setting-up' ? view.distro : undefined);

export const openSetupWindow = (
  colors: LaunchColors,
  finishWindow: FinishWindow,
): SetupWindow & { reveal: () => void; close: () => void } => {
  const token = randomBytes(32).toString('hex');
  const closed = new AbortController();
  const listeners = new Set<(action: SetupAction) => void>();
  let ready = false;
  let screen: SetupScreen | undefined;
  let offers = new Set<string>();

  const window = new BrowserWindow({
    title: APP_NAME,
    titleBarStyle: 'hiddenInset',
    renderer: 'native',
    url: null,
    preload: windowControlsPreload({ token }) + setupPreload(token),
    sandbox: false,
    frame: placedOn(Screen.getPrimaryDisplay(), { width: 1040, height: 680 }),
    allowedProtocols: { views: false, appData: false },
    navigationRules: OWN_PAGE_ONLY,
  });

  const reveal = revealer(window);

  finishWindow(window);
  keepKeyboardInPage(window);

  const view = window.webview;

  const execute = (script: string) => {
    if (!closed.signal.aborted) view.executeJavascript(script);
  };

  const controls = createWindowControls({ window, token, execute });

  const deliver = (next: Parameters<typeof setupDelivery>[0]) => {
    if (ready) execute(setupDelivery(next));
  };

  const receive = (event: unknown) => {
    const detail = eventData(event)?.detail;

    if (controls(detail)) return;

    const message = readSetupMessage(detail, {
      token,
      offers: (action) => offers.has(action),
    });

    if (!message) return;

    if (message.action !== 'ready') {
      for (const listener of listeners) listener(message);

      return;
    }

    ready = true;

    if (screen) deliver(screen);
  };

  const messages = `host-message-${view.id}`;

  Electrobun.events.on(messages, receive);
  window.on('close', () => {
    Electrobun.events.off(messages, receive);
    closed.abort();
  });
  view.loadHTML(setupPage(colors));

  return {
    show: (next) => {
      if (closed.signal.aborted) return;

      const { html, ...rest } = setupScreen(next, colors);
      const changed = html !== screen?.html;

      screen = { html, ...rest };
      offers = offeredActions(html);
      window.setTitle(titleFor(next));
      deliver(changed ? screen : rest);
    },
    onAction: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    closed: closed.signal,
    reveal: () => {
      if (!closed.signal.aborted) reveal();
    },
    close: () => {
      if (!closed.signal.aborted) window.close();
    },
  };
};
