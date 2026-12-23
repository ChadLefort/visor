import type { EvalCase } from '../chats/case';
import { CODE_CASES, COMMENT_CASES, LINK_CASES } from './code';
import { CHAT_CASES, PAGE_CASES } from './conversation';
import { COUNCIL_CASES, RUN_CASES, SUBAGENT_CASES, WORKTREE_CASES } from './delegation';
import { MEMORY_CASES } from './memory';
import { CALENDAR_CASES, TODO_CASES } from './planning';
import { SCHEDULE_CASES } from './schedules';
import { HOME_CASES, MAIL_CASES, WEB_CASES } from './services';
import { STAGE_CASES } from './stages';

export const TOOL_CASES: readonly EvalCase[] = [
  ...TODO_CASES,
  ...CALENDAR_CASES,
  ...SCHEDULE_CASES,
  ...MEMORY_CASES,
  ...HOME_CASES,
  ...MAIL_CASES,
  ...WEB_CASES,
  ...PAGE_CASES,
  ...CHAT_CASES,
  ...SUBAGENT_CASES,
  ...COUNCIL_CASES,
  ...RUN_CASES,
  ...WORKTREE_CASES,
  ...COMMENT_CASES,
  ...LINK_CASES,
  ...CODE_CASES,
  ...STAGE_CASES,
];
