import type { NativeTabs, TabActions } from '@visor/editor/host';

import { held, type PhoneHost } from '@/web/commands/phone-host';

import { PhoneInputs } from './phone-protocol';

/**
 * The open files, handed to the iPhone app for the menu in its title in place of the tab row, and
 * what its picks there ask of the page, each checked as it comes in.
 */
export const phoneTabs = ({ report }: Pick<PhoneHost, 'report'>) => {
  const actions = held<TabActions>();

  const tabs: NativeTabs = {
    show: (folder, open, active) => report({ type: 'tabs', folder, tabs: open, active }),
    handle: actions.handle,
  };

  const methods = {
    openTab: (input: unknown) => actions.get()?.open(PhoneInputs.openTab.parse(input).path),
    closeTab: (input: unknown) => actions.get()?.close(PhoneInputs.closeTab.parse(input).path),
    closeOtherTabs: (input: unknown) =>
      actions.get()?.closeOthers(PhoneInputs.closeOtherTabs.parse(input).path),
  };

  return { tabs, methods };
};
