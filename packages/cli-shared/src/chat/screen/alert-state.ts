import type { ShownNotice } from '@visor/shared/notifications/push';

export type AlertState = {
  alerts: boolean;
  notices: readonly ShownNotice[];
  setAlerts: (alerts: boolean) => void;
  showNotice: (notice: ShownNotice) => void;
  dropNotices: (tags: readonly string[]) => void;
};

type SetAlerts = (change: (state: AlertState) => Partial<AlertState>) => void;

export const createAlerts = (set: SetAlerts): AlertState => ({
  alerts: false,
  notices: [],
  setAlerts: (alerts) => set(() => ({ alerts })),
  showNotice: (notice) =>
    set(({ notices }) => ({
      notices: [...notices.filter(({ tag }) => tag !== notice.tag), notice],
    })),
  dropNotices: (tags) =>
    set(({ notices }) => ({ notices: notices.filter(({ tag }) => !tags.includes(tag)) })),
});
