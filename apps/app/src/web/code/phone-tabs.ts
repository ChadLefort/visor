import type { NativeTabs, TabActions } from '@visor/editor/host';

import { held } from '~/web/phone-host/phone-host';
import type { PhoneHost } from '~/web/phone-host/phone-host';

import { PhoneInputs } from './phone-protocol';

export const phoneTabs = (
  { report }: Pick<PhoneHost, 'report'>,
  openFile?: (path: string, line?: number) => void,
) => {
  const actions = held<TabActions>();

  const open = (path: string, line?: number) => {
    const tabs = actions.get();

    if (tabs) tabs.open(path, line);
    else openFile?.(path, line);

    return Boolean(tabs ?? openFile);
  };

  const tabs: NativeTabs = {
    show: (directory, open, active) =>
      report({ type: 'tabs', folder: directory, tabs: open, active }),
    handle: actions.handle,
  };

  const methods = {
    openTab: (input: unknown) => {
      const { path, line } = PhoneInputs.openTab.parse(input);

      return open(path, line);
    },
    closeTab: (input: unknown) => actions.get()?.close(PhoneInputs.closeTab.parse(input).path),
    closeOtherTabs: (input: unknown) =>
      actions.get()?.closeOthers(PhoneInputs.closeOtherTabs.parse(input).path),
    readEdits: (input: unknown) => actions.get()?.read(PhoneInputs.readEdits.parse(input).path),
    takeEdits: async (input: unknown) => {
      const { path, edits } = PhoneInputs.takeEdits.parse(input);

      return (await actions.get()?.take(path, edits)) ?? false;
    },
    leaveTab: (input: unknown) => {
      const { path, text } = PhoneInputs.leaveTab.parse(input);

      return actions.get()?.leave(path, text);
    },
  };

  return { tabs, methods };
};
