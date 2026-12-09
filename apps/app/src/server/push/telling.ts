import { getLogger } from '@logtape/logtape';
import type { ShownNotice } from '@visor/shared/notifications/push';
import { isRexNoticePath } from '@visor/shared/rex/rex';

import { AWAY } from './desk';
import type { DeskLook } from './desk';
import { apnsRelayOf } from './state';
import type { PushState } from './state';

const logger = getLogger(['visor', 'push', 'telling']);

const apnsAudience = (state: PushState) => {
  const { apnsDevices, activities, activityStarts } = state.config;

  return (
    Boolean(apnsRelayOf(state)) &&
    apnsDevices.length + activities.length + activityStarts.length > 0
  );
};

const audience = (state: PushState) =>
  state.config.devices.length > 0 ||
  apnsAudience(state) ||
  state.listeners.size > 0 ||
  Boolean(state.options.link.forward());

const HERE = 'this Mac';

export const deskHere = async ({ options }: PushState): Promise<DeskLook> =>
  (await options.desk?.()) ?? AWAY;

const linkedDesks = ({ options }: PushState) => options.link.desks();

export const desktopHere = ({ listeners }: PushState) =>
  [...listeners].some((listener) => listener.desktop);

const leads = ({ options }: PushState) => !options.link.forward();

export const hears = async (state: PushState) =>
  audience(state) || (leads(state) && (await linkedDesks(state)).some((desk) => desk.visor));

export const showHere = ({ listeners }: PushState, notice: ShownNotice) => {
  let taken = false;

  for (const listener of listeners) if (listener.show(notice) && listener.desktop) taken = true;

  return taken;
};

type Told = { where: string; teller: 'Visor' | 'Rex' };

type Sender = { url: string; name: string; told: boolean };

// oxlint-disable-next-line visor/comments -- Rex, a separate app, posts its own notifications
// Rex tells the owner only about panes on its own Mac, and never through Visor.
const whoTells = async (
  state: PushState,
  notice: ShownNotice,
  sender?: Sender,
): Promise<Told | undefined> => {
  const here = await deskHere(state);

  if (isRexNoticePath(notice.path)) {
    return !sender && here.active && here.rex ? { where: HERE, teller: 'Rex' } : undefined;
  }

  const shown = showHere(state, notice);

  const there = leads(state) ? await state.options.link.desktops(notice, sender?.url) : [];

  if (here.active && shown) return { where: HERE, teller: 'Visor' };

  if (sender?.told) return { where: sender.name, teller: 'Visor' };

  return there[0] ? { where: there[0], teller: 'Visor' } : undefined;
};

export const heldAtDesk = async (state: PushState, notice: ShownNotice, sender?: Sender) => {
  const told = await whoTells(state, notice, sender);

  if (told) {
    logger.info(
      'A notification for {path} was held back: the owner is at {where}, where {teller} will tell them.',
      { path: notice.path, ...told },
    );
  }

  return told;
};

export const atDesk = async (state: PushState) =>
  (await deskHere(state)).active
    ? HERE
    : (await linkedDesks(state)).find((desk) => desk.active)?.instance;
