import { isTicketKey } from '@visor/shared/tasks/local-tasks';

/**
 * The key a row shows before its title: a ticket's own, like TEST-428, and never a local task's,
 * a chat's or any other generated id, so the title takes the room instead.
 */
export const rowKey = (key: string) => (isTicketKey(key) ? key : undefined);
