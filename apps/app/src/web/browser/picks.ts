import { type BrowserPick, MAX_PICKS } from '@visor/shared/browser-pick';
import { createStore, useStore } from 'zustand';

type Point = { x: number; y: number };

/** A mark drawn on a pick's screenshot, in its CSS pixels. */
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

/** Adds a pick; past the limit the oldest makes room. */
export const addPick = (ticketKey: string, pick: BrowserPick) =>
  publish(ticketKey, [
    ...pendingPicks(ticketKey).slice(-(MAX_PICKS - 1)),
    { id: crypto.randomUUID(), pick, marks: [] },
  ]);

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
