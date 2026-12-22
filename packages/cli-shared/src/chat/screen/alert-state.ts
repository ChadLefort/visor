import type { ShownNotice } from '@visor/shared/notifications/push';

export type AlertState = {
  alerts: boolean;
  notices: readonly ShownNotice[];
  toggleAlerts: () => void;
  showNotice: (notice: ShownNotice) => void;
  dropNotices: (tags: readonly string[]) => void;
};

type SetAlerts = (change: (state: AlertState) => Partial<AlertState>) => void;

export const createAlerts = (set: SetAlerts): AlertState => ({
  alerts: false,
  notices: [],
  toggleAlerts: () => set(({ alerts }) => ({ alerts: !alerts })),
  showNotice: (notice) =>
    set(({ notices }) => ({
      notices: [...notices.filter(({ tag }) => tag !== notice.tag), notice],
    })),
  dropNotices: (tags) =>
    set(({ notices }) => ({ notices: notices.filter(({ tag }) => !tags.includes(tag)) })),
});
