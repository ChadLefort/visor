import type { GhCommand } from '~/server/github/commands';

import { DEMO_REPO } from '../github';
import { largePullDiff, largePullFilePages } from '../large-pulls/large-pulls';
import { runDetail } from '../runs/runs';
import { demoGraphql } from './pull-queries';
import { createPullState, editDescription, editLabels, mergePull, rerunChecks } from './pull-state';
import type { OpenedPulls } from './pull-state';
import { LABELS } from './pulls';

const PATCH = [
  'diff --git a/src/cart/saved.ts b/src/cart/saved.ts',
  'index 1111111..2222222 100644',
  '--- a/src/cart/saved.ts',
  '+++ b/src/cart/saved.ts',
  '@@ -1,5 +1,9 @@',
  " import { readCart } from './cart';",
  ' ',
  '-export const savedCarts = (user: string) => readCart(user).saved;',
  '+export const savedCarts = async (user: string) => {',
  '+  const cart = await readCart(user);',
  '+',
  '+  return cart.saved.filter((item) => !item.expired);',
  '+};',
  ' ',
  ' export const SAVED_LIMIT = 20;',
  'diff --git a/src/account/AccountPage.tsx b/src/account/AccountPage.tsx',
  'index 3333333..4444444 100644',
  '--- a/src/account/AccountPage.tsx',
  '+++ b/src/account/AccountPage.tsx',
  '@@ -10,5 +10,6 @@ export const AccountPage = () => (',
  '   <Page title="Account">',
  '     <Profile />',
  '     <Orders />',
  '+    <SavedCarts />',
  '   </Page>',
  ' );',
  '',
].join('\n');

type PatchOf = (pull: number) => Promise<string> | undefined;

type DemoGhOptions = { patchOf?: PatchOf; needsStory?: boolean; openedPulls?: OpenedPulls };

export const createDemoGh = (
  rows = 0,
  { patchOf, needsStory = false, openedPulls = new Map() }: DemoGhOptions = {},
): GhCommand => {
  const state = createPullState({ rows, needsStory, openedPulls });

  return async (args, options) => {
    if (args[0] === 'api' && args[1] === 'graphql') {
      return demoGraphql(state, args);
    }

    if (args[0] === 'api' && /^repos\/[^/]+\/[^/]+\/labels\?/.test(args[1] ?? '')) {
      return JSON.stringify(LABELS);
    }

    if (
      args[0] === 'api' &&
      args[1] === '--method' &&
      editLabels(state, args[2] ?? '', args[3], options?.input)
    ) {
      return '{}';
    }

    const merged = args[2] === 'PUT' ? mergePull(state, args[3]) : undefined;

    if (merged) return merged;

    if (needsStory && args[0] === 'api' && args[2] === 'POST') rerunChecks(state, args[3]);

    if (args[0] === 'api' && args[2] === 'PATCH') {
      editDescription(state, args[3], options?.input);

      return '{}';
    }

    const pages = args[0] === 'api' && args[1] === '--paginate' && largePullFilePages(args[3]);

    if (pages) return pages;

    if (args[0] === 'api' || (args[0] === 'pr' && args[1] === 'comment')) return '{}';

    if (args[0] === 'pr' && args[1] === 'diff') {
      const number = Number(args[2]);

      return patchOf?.(number) ?? largePullDiff(number) ?? PATCH;
    }

    if (args[0] === 'run' && args[1] === 'list') {
      return JSON.stringify(args.includes(DEMO_REPO) ? state.runs : []);
    }

    if (args[0] === 'run' && args[1] === 'view') {
      return JSON.stringify(runDetail(state.runs, Number(args[2])));
    }

    throw new Error('Unexpected demo gh command.');
  };
};
