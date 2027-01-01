import { createContext } from 'react';

export const PageBarSlot = createContext<HTMLElement | null>(null);

export const PageTitleSlot = createContext<HTMLElement | null>(null);

export const PageActionsSlot = createContext<HTMLElement | null>(null);
