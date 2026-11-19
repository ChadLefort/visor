import { heldElement } from '@visor/ui/disclosure-motion';

// The workspace's docked sidebar and main column, which the sidebar's fold and focus mode move from
// wherever they're asked for.
export const { hold: holdDockedSidebar, held: dockedSidebar } = heldElement();

export const { hold: holdWorkspaceMain, held: workspaceMain } = heldElement();
