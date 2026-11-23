/** The group's synced lists, each a switch the whole group shares. */
export const SYNC_SWITCHES = [
  {
    key: 'todos',
    id: 'instances.syncTodos',
    label: 'Sync todos',
    description: 'Every linked instance keeps the same todos.',
  },
  {
    key: 'calendar',
    id: 'instances.syncCalendar',
    label: 'Sync the calendar',
    description:
      'Every linked instance keeps the same Visor events. Google Calendar needs nothing.',
  },
] as const;

export const SYNC_NOTE =
  "Turning one on combines every instance's list. Nothing is deleted, so anything made on two instances shows twice until you remove one. Only the leader sends their reminders.";
