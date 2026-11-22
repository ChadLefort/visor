import { isMac } from '@visor/ui/keys/keymap';

/** How the app names the computer it runs on. */
export const thisComputer = () => (isMac() ? 'this Mac' : 'this computer');

/** The switch's label, which Settings search matches too. */
export const lendPaneLabel = () => `Let linked instances use ${thisComputer()}'s browser pane`;
