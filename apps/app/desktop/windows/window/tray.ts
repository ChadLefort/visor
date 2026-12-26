import type { MenuItemConfig } from 'electrobun/main';
import * as z from 'zod/mini';

export type TrayState =
  { kind: 'wsl'; distro: string; working?: number } | { kind: 'visor'; url: string };

const TrayActionSchema = z.enum(['open', 'switch', 'stop', 'quit']);

export type TrayAction = z.infer<typeof TrayActionSchema>;

export const trayAction = (action: unknown) => TrayActionSchema.safeParse(action).data;

const line = (label: string): MenuItemConfig => ({ type: 'normal', label, enabled: false });

const item = (action: TrayAction, label: string): MenuItemConfig => ({
  type: 'normal',
  action,
  label,
});

const agentsWorking = (count: number) => {
  if (count === 0) return 'No agents working';

  return count === 1 ? '1 agent working' : `${count} agents working`;
};

const placeLines = (state: TrayState) => {
  if (state.kind === 'visor') return [line(`Connected to ${new URL(state.url).host}`)];

  const place = line(`Visor is running in ${state.distro}`);

  return state.working === undefined ? [place] : [place, line(agentsWorking(state.working))];
};

export const trayMenu = (state: TrayState): MenuItemConfig[] => [
  ...placeLines(state),
  { type: 'divider' },
  item('open', 'Open Visor'),
  item('switch', 'Switch distro'),
  state.kind === 'wsl' ? item('stop', 'Stop Visor and its agents') : item('quit', 'Quit Visor'),
];
