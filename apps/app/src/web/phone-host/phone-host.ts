import { watchSelection } from '@visor/editor/file-editor/selection-watch';
import { hostedEditorOwner } from '@visor/shared/navigation/keybindings';
import type { KeyAction } from '@visor/shared/navigation/keybindings';
import { runCommand } from '@visor/ui/commands/registry';
import { MacHostContext } from '@visor/ui/responsive/mac-host';
import { param, searchSchema } from '@visor/ui/search-params';
import { createContext, use, useEffect, useState, useSyncExternalStore } from 'react';
import * as z from 'zod/mini';
import { createStore, useStore } from 'zustand';

import { PhoneInputs, PhoneMessageSchema } from '~/web/code/phone-protocol';
import type { HostMethod, PhoneMessage, PhoneMethods } from '~/web/code/phone-protocol';

import { watchDialogs } from './dialog-watch';
import { scrollHosted, scrollsSideways } from './hosted-scroll';

type PhoneBridge = { postMessage: (message: PhoneMessage) => void };

export type PhoneWindow = {
  webkit?: { messageHandlers?: { visorEditor?: PhoneBridge } };
  visorPhone?: Partial<PhoneMethods>;
  document?: Document;
};

// oxlint-disable-next-line visor/comments -- the iPhone and Mac apps open the editor with these query params
/**
 * The iPhone app opens the editor with `?phone=true`, so its first paint already leaves out what the app's bar
 * replaces, and `theme` for the theme it draws in. The Mac app adds `mac`, since it draws its own sidebar and
 * file tree beside the editor.
 */
export const PhoneHostSearchSchema = searchSchema({
  phone: param(z.literal(true)),
  mac: param(z.literal(true)),
  theme: param(z.string()),
});

const hostTheme = createStore<{ theme?: string }>()(() => ({}));

export const useHostTheme = (asked?: string) => {
  const [first] = useState(asked);

  return useStore(hostTheme, ({ theme }) => theme) ?? first;
};

/** The app adds its handler before the page loads, so anything told reaches it. */
export const createPhoneHost = (win: PhoneWindow) => {
  const bridge = () => win.webkit?.messageHandlers?.visorEditor;
  const last = new Map<PhoneMessage['type'], string>();
  const tell = (message: PhoneMessage) => bridge()?.postMessage(message);
  let stopWatching: (() => void) | undefined;

  const stop = () => {
    stopWatching?.();
    stopWatching = undefined;
  };

  const report = (message: PhoneMessage) => {
    const json = JSON.stringify(message);

    if (last.get(message.type) === json) return;

    last.set(message.type, json);
    // The app gets the JSON's copy, without the fields left undefined.
    tell(PhoneMessageSchema.parse(JSON.parse(json)));
  };

  const serve = (methods: Partial<Omit<PhoneMethods, HostMethod>>) => {
    const found = bridge();

    if (!found) return false;

    win.visorPhone = {
      ...methods,
      run: (command) => runCommand(PhoneInputs.run.parse(command)),
      scroll: scrollHosted,
      scrollsSideways,
      theme: (id) => hostTheme.setState({ theme: PhoneInputs.theme.parse(id) }),
    };

    stop();

    if (win.document) {
      const stopSelection = watchSelection(win.document, (selected) =>
        report({ type: 'selection', selected }),
      );

      const stopDialogs = watchDialogs(win.document, (open) => report({ type: 'dialog', open }));

      stopWatching = () => {
        stopSelection();
        stopDialogs();
      };
    }

    found.postMessage({ type: 'ready' });

    return true;
  };

  return { tell, report, serve, stop };
};

export type PhoneHost = ReturnType<typeof createPhoneHost>;

export const held = <Actions>() => {
  let actions: Actions | undefined;

  return {
    get: () => actions,
    handle: (given: Actions) => {
      actions = given;

      return () => {
        if (actions === given) actions = undefined;
      };
    },
  };
};

export const PhoneHostContext = createContext(false);

const useIsPhoneHost = () => use(PhoneHostContext);

export const useServedInPhone = (hosted: { serve: () => unknown; stop?: () => void }) => {
  const phone = useIsPhoneHost();

  useEffect(() => {
    if (!phone) return undefined;

    hosted.serve();

    return () => {
      hosted.stop?.();
    };
  }, [phone, hosted]);

  return phone;
};

const unchanging = () => () => {};

const hasBridge = () => Boolean((window as PhoneWindow).webkit?.messageHandlers?.visorEditor);

/**
 * In the Mac app, a key the shared bindings give the app goes to it by name, so the page never opens
 * its own palette or finder: the app decides what the key does. Elsewhere the page keeps every key.
 */
export const useAppKeys = () => {
  const mac = useMacHost();

  return (action: KeyAction) => {
    if (!mac || hostedEditorOwner(action) !== 'app') return false;

    createPhoneHost(window).tell({ type: 'key', action });

    return true;
  };
};

export const useMacHost = () => use(MacHostContext);

/** Moving around the Code view drops the address's flag, so once found the app stays found. */
export const usePhoneHost = (asked: boolean) => {
  const [opened] = useState(asked);
  // The server can't know, so the page finds it once it's hydrated.
  const found = useSyncExternalStore(unchanging, hasBridge, () => false);

  return opened || found;
};
