import { createContext } from 'react';

/**
 * Whether the dashboard is in sight. It stays mounted under the photos while idle, so being
 * mounted isn't enough.
 */
export const DashboardShown = createContext(true);
