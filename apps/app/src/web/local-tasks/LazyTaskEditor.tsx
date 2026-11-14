import { preloadable } from '@visor/ui/preloadable';
import { type ComponentProps, Suspense } from 'react';

import type { TaskEditor } from './TaskEditor';

const Editor = preloadable(() => import('./TaskEditor').then((module) => module.TaskEditor));

/** The task dialog, whose code and form library load the first time it opens over the page. */
export const LazyTaskEditor = (props: ComponentProps<typeof TaskEditor>) => (
  <Suspense fallback={null}>
    <Editor {...props} />
  </Suspense>
);
