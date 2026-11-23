import { watchSelection } from '@visor/editor/file-editor/selection-watch';
import { runCommand } from '@visor/ui/commands/registry';
import { param, searchSchema } from '@visor/ui/search-params';
import { createContext, use, useEffect, useState, useSyncExternalStore } from 'react';
import * as z from 'zod/mini';

import { PhoneInputs, type PhoneMessage, type PhoneMethods } from '@/web/code/phone-protocol';

type PhoneBridge = { postMessage: (message: PhoneMessage) => void };

export type PhoneWindow = {
  webkit?: { messageHandlers?: { visorEditor?: PhoneBridge } };
  visorPhone?: Partial<PhoneMethods>;
  document?: Document;
};

/** The iPhone app opens the editor with `?phone=true`, so its first paint already leaves out what the app's bar replaces. */
export const PhoneHostSearchSchema = searchSchema({ phone: param(z.literal(true)) });

/**
 * The iPhone app's editor shows the Code view in a web view under its own bar, and its Changes a
 * conversation's diff (`diff/phone-diff.ts`). There, the page hides the rows that bar stands in for
 * (phone-host.css), lets the app run what the page offers, like Comment on these lines from the
 * iPhone's edit menu, hands comments to the app's own sheets (`code/phone-comments.ts`), the open
 * files to its title menu (`code/phone-tabs.ts`) and the changed ones to its Files sheet. Nothing changes anywhere else. The app adds its handler before the page loads, so anything told reaches it.
 */
export const createPhoneHost = (win: PhoneWindow) => {
  const bridge = () => win.webkit?.messageHandlers?.visorEditor;
  const last = new Map<PhoneMessage['type'], string>();
  const tell = (message: PhoneMessage) => bridge()?.postMessage(message);

  /** Tells the app what's showing now, unless it's what it last heard of the kind. */
  const report = (message: PhoneMessage) => {
    const json = JSON.stringify(message);

    if (last.get(message.type) === json) return;

    last.set(message.type, json);
    // The app gets the JSON's copy, without the fields left undefined.
    tell(JSON.parse(json));
  };

  /** Answers the app's calls this page serves, and says it's ready for them, when the page is in it. */
  const serve = (methods: Partial<Omit<PhoneMethods, 'run'>>) => {
    const found = bridge();

    if (!found) return false;

    win.visorPhone = {
      ...methods,
      run: (command) => runCommand(PhoneInputs.run.parse(command)),
    };

    if (win.document)
      watchSelection(win.document, (selected) => report({ type: 'selection', selected }));

    found.postMessage({ type: 'ready' });

    return true;
  };

  return { tell, report, serve };
};

export type PhoneHost = ReturnType<typeof createPhoneHost>;

/** Actions a part of the page hands over while it's up, and lets go of after. */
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

/** Whether the page is in the app, serving the app's calls from `hosted` once it is. */
export const useServedInPhone = (hosted: { serve: () => unknown }) => {
  const phone = useIsPhoneHost();

  useEffect(() => {
    if (phone) hosted.serve();
  }, [phone, hosted]);

  return phone;
};

const unchanging = () => () => {};

const hasBridge = () => Boolean((window as PhoneWindow).webkit?.messageHandlers?.visorEditor);

/**
 * Whether the page is in the app: asked for in the address it opened with, or found once the page is
 * up. It stays, since moving around the Code view drops the address's flag.
 */
export const usePhoneHost = (asked: boolean) => {
  const [opened] = useState(asked);
  // The server can't know, so the page finds it once it's hydrated.
  const found = useSyncExternalStore(unchanging, hasBridge, () => false);

  return opened || found;
};
