import type { PlanningSource } from '@visor/shared/todos/planning';
import type { ToolName } from '@visor/shared/tools/tool-catalog';

import type { Application } from '~/server/runtime/application';

import type { Site } from '../stand-ins/browser';
import type { Entities } from '../stand-ins/home';
import type { WebPages } from '../stand-ins/web';

export type Call = {
  name: string;
  args: Readonly<Record<string, unknown>>;
  via: 'model' | 'script';
  error?: string;
};

type Outcome = {
  calls: readonly Call[];
  answer: string;
  root: string;
  profile: string;
};

export type Check = (outcome: Outcome) => string | undefined | Promise<string | undefined>;

type SeedContext = {
  app: Application;
  root: string;
  profile: string;
  startChat: (content: string) => Promise<void>;
};

export type ScriptChoice = 'better' | 'worse' | 'either';

export type EvalCase = {
  name: string;
  where: 'general' | 'project';
  turns: readonly string[];
  checks: readonly Check[];
  files?: Readonly<Record<string, string>>;
  otherProject?: Readonly<Record<string, string>>;
  profile?: Readonly<Record<string, string>>;
  ticket?: { summary: string; description: string; mode?: 'auto' };
  linked?: boolean;
  seed?: (context: SeedContext) => Promise<PlanningSource | void>;
  real?: readonly ToolName[];
  web?: WebPages;
  search?: string;
  site?: Site;
  home?: Entities;
  timeoutMs?: number;
  script?: ScriptChoice;
  heldOut?: boolean;
};
