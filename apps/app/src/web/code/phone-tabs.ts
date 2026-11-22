import type { NativeTabs, TabActions } from '@visor/editor/host';
import * as z from 'zod/mini';

// What the editor's tabs do, while they're up, and the last report. There's one page in the app's
// web view.
let actions: TabActions | undefined;
let reported: { report: string; tell: (message: unknown) => void } | undefined;

/** Tells the app the open files again, which the tabs may have reported before it could hear. */
export const retellTabs = () => reported?.tell(JSON.parse(reported.report));

/** The open files, handed to the iPhone app for the menu in its title, in place of the tab row. */
export const phoneTabs = (tell: (message: unknown) => void): NativeTabs => {
  let last = '';

  return {
    show: (folder, tabs, active) => {
      const report = JSON.stringify({ type: 'tabs', folder, tabs, active });

      if (report === last) return;

      last = report;
      reported = { report, tell };
      tell(JSON.parse(report));
    },
    handle: (given) => {
      actions = given;

      return () => {
        if (actions === given) actions = undefined;
      };
    },
  };
};

const TabInputSchema = z.object({ path: z.string().check(z.minLength(1)) });

const pathOf = (input: unknown) => TabInputSchema.parse(input).path;

/** What the iPhone app's title menu asks of the page, each checked as it comes in. */
export const phoneTabMethods = {
  openTab: (input: unknown) => actions?.open(pathOf(input)),
  closeTab: (input: unknown) => actions?.close(pathOf(input)),
  closeOtherTabs: (input: unknown) => actions?.closeOthers(pathOf(input)),
};
