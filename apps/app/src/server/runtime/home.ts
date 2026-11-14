import { homedir } from 'node:os';

// Bun caches os.homedir() at startup; reading HOME first keeps Node's semantics for test homes.
export const homeDirectory = () => process.env.HOME || homedir();
