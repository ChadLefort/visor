import { isTicketKey } from '@visor/shared/tasks/local-tasks';

export const rowKey = (key: string) => (isTicketKey(key) ? key : undefined);
