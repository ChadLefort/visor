import { CodeFinder } from '@visor/editor/finder/CodeFinder';
import { lazy } from 'react';

const HostedFinder = lazy(() =>
  import('./HostedFinder').then((module) => ({ default: module.HostedFinder })),
);

export const HostedCodeFinder = () => <CodeFinder Finder={HostedFinder} />;
