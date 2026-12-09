import { pendingPicks, removePick } from './picks';

export const clearPicks = (ticketKey: string) => {
  for (const { id } of pendingPicks(ticketKey)) removePick(ticketKey, id);
};
