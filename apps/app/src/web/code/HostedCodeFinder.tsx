import { CodeFinder } from '@visor/editor/finder/CodeFinder';
import { lazy } from 'react';

// The finder UI and replace state only run once a search shortcut opens it.
const HostedFinder = lazy(() =>
  import('./HostedFinder').then((module) => ({ default: module.HostedFinder })),
);

/** The finder, opening in the folder the owner is in and leading to the Code view. */
export const HostedCodeFinder = () => <CodeFinder Finder={HostedFinder} />;
