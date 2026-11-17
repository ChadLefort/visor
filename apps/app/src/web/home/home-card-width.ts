import type { HomeCardWidth as Width } from '@visor/shared/home-cards';
import { createContext } from 'react';

/** How many of Home's columns the card inside spans, which Home sets for each card it lays out. */
export const HomeCardWidth = createContext<Width | undefined>(undefined);
