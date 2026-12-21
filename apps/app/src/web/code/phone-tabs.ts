import type { NativeTabs, TabActions } from '@visor/editor/host';

import { held } from '~/web/phone-host/phone-host';
import type { PhoneHost } from '~/web/phone-host/phone-host';

import { PhoneInputs } from './phone-protocol';

export const phoneTabs = (
  { report }: Pick<PhoneHost, 'report'>,
  openFile?: (path: string) => void,
) => {
  const actions = held<TabActions>();

  const open = (path: string) => {
    const tabs = actions.get();

    if (tabs) tabs.open(path);
    else openFile?.(path);

    return Boolean(tabs ?? openFile);
  };

  const tabs: NativeTabs = {
    show: (directory, open, active) =>
      report({ type: 'tabs', folder: directory, tabs: open, active }),
    handle: actions.handle,
  };

  const methods = {
    openTab: (input: unknown) => open(PhoneInputs.openTab.parse(input).path),
    closeTab: (input: unknown) => actions.get()?.close(PhoneInputs.closeTab.parse(input).path),
    closeOtherTabs: (input: unknown) =>
      actions.get()?.closeOthers(PhoneInputs.closeOtherTabs.parse(input).path),
  };

  return { tabs, methods };
};
