import type { EvalCase } from '../chats/case';
import { BROWSER_BETTER } from './browser';
import { CODE_BETTER, CODE_EITHER, CODE_WORSE } from './code';
import { LONG_EITHER } from './long';
import { OWNER_BETTER, OWNER_EITHER, OWNER_WORSE } from './owner';
import { WEB_BETTER, WEB_WORSE } from './web';

export const CODEMODE_CASES: readonly EvalCase[] = [
  ...WEB_BETTER,
  ...BROWSER_BETTER,
  ...OWNER_BETTER,
  ...CODE_BETTER,
  ...WEB_WORSE,
  ...OWNER_WORSE,
  ...CODE_WORSE,
  ...OWNER_EITHER,
  ...CODE_EITHER,
  ...LONG_EITHER,
];
