// The server cards' code, split from the dashboard's: only a frame that shows one loads it.
export const loadServers = () => import('./ServerCards');

export const loadServerDetail = () => import('./ServerDetail');
