import { preloadable } from '@visor/ui/preloadable';

// The Code view's route loads it with the page. Loaded only once the file arrives, it would keep
// the file's skeleton up a while longer, since React holds a fallback for a moment once shown.
export const FileEditor = preloadable(() =>
  import('./FileEditor').then((module) => module.default),
);
