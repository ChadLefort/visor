import { MAX_PICKS } from '@visor/shared/browser/browser-pick';
import type { BrowserPick } from '@visor/shared/browser/browser-pick';
import { createStore, useStore } from 'zustand';

type Point = { x: number; y: number };

export type Mark = { tool: 'arrow' | 'box' | 'pen'; points: Point[] };

export type PendingPick = { id: string; pick: BrowserPick; marks: Mark[] };

// The browser pane and the composer sit side by side, so picks wait here for the next message.
const picks = createStore<Partial<Record<string, PendingPick[]>>>()(() => ({}));
const NONE: PendingPick[] = [];

const publish = (ticketKey: string, next: PendingPick[]) =>
  picks.setState({ [ticketKey]: next.length ? next : undefined });

export const pendingPicks = (ticketKey: string) => picks.getState()[ticketKey] ?? NONE;

export const usePendingPicks = (ticketKey: string) =>
  useStore(picks, (state) => state[ticketKey] ?? NONE);

export const picksFull = (ticketKey: string) => pendingPicks(ticketKey).length >= MAX_PICKS;

export const PICKS_FULL = `The draft already holds ${MAX_PICKS} picks. Send or remove one first.`;

export const addPick = (ticketKey: string, pick: BrowserPick) => {
  if (picksFull(ticketKey)) return false;

  publish(ticketKey, [...pendingPicks(ticketKey), { id: crypto.randomUUID(), pick, marks: [] }]);

  return true;
};

export const markPick = (ticketKey: string, id: string, marks: Mark[]) =>
  publish(
    ticketKey,
    pendingPicks(ticketKey).map((item) => (item.id === id ? { ...item, marks } : item)),
  );

export const removePick = (ticketKey: string, id: string) =>
  publish(
    ticketKey,
    pendingPicks(ticketKey).filter((item) => item.id !== id),
  );

export const clearPicks = (ticketKey: string) => publish(ticketKey, []);
