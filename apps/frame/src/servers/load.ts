// The server cards' code, split from the dashboard's: only a frame that shows one loads it.
export const loadServers = () => import('./ServerCards');

// A server's charts, which a card opens, on their own as well.
export const loadServerDetail = () => import('./ServerDetail');
