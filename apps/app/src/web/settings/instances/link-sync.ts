export const SYNC_SWITCHES = [
  {
    key: 'todos',
    id: 'instances.syncTodos',
    label: 'Sync todos',
  },
  {
    key: 'calendar',
    id: 'instances.syncCalendar',
    label: 'Sync the calendar',
  },
] as const;

export const SYNC_NOTE =
  "Turning one on merges every instance's list, so anything made on two shows twice.";
