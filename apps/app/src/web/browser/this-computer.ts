import { isMac } from '@visor/ui/keys/keymap';

export const thisComputer = () => (isMac() ? 'this Mac' : 'this computer');

export const lendPaneLabel = () => `Let linked instances use ${thisComputer()}'s browser pane`;
