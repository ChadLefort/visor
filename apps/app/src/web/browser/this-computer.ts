import { isMac } from '@visor/ui/keys/keymap';

/** How the app names the computer it runs on. */
export const thisComputer = () => (isMac() ? 'this Mac' : 'this computer');

/** The Settings switch that lends this computer's browser pane to linked instances. */
export const LEND_PANE_SETTING = 'linkedBrowserPane';
