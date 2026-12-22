import { DraftLinksSchema, PlaceSchema, withWorktreeTicket } from '@visor/shared/chats/chat-place';
import type { DraftLinks } from '@visor/shared/chats/chat-place';
import { AgentSettingsSchema } from '@visor/shared/models/model-options';
import { ProjectSchema } from '@visor/shared/projects/projects';
import { PlanningEventSchema, PlanningTodoSchema } from '@visor/shared/todos/planning';
import * as z from 'zod/mini';

const WhereSchema = z.object({ project: z.optional(ProjectSchema), place: PlaceSchema });

export type Where = z.infer<typeof WhereSchema>;

const PlannedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('todo'), item: PlanningTodoSchema }),
  z.object({ kind: z.literal('event'), item: PlanningEventSchema }),
]);

export const SetupSchema = z.object({
  where: z.optional(WhereSchema),
  vm: z.optional(z.nullable(z.string())),
  agent: z.optional(AgentSettingsSchema),
  links: z.optional(DraftLinksSchema),
  planned: z.optional(PlannedSchema),
  branch: z.optional(z.string()),
  unsure: z.optional(z.literal(true)),
});

export type Setup = z.infer<typeof SetupSchema>;

export type SetupState = {
  setup: Setup;
  changeSetup: (change: (setup: Setup) => Setup) => void;
};

type SetSetup = (change: (state: SetupState) => Partial<SetupState>) => void;

const NO_LINKS: DraftLinks = { tickets: [], pulls: [] };

export const linksOf = ({ links = NO_LINKS }: Setup) => links;

export const movedTo = (setup: Setup, where: Where): Setup => {
  const worktree = where.place.kind === 'existing' ? where.place.worktree : undefined;

  return {
    ...setup,
    where,
    vm: undefined,
    unsure: undefined,
    branch: worktree?.branch,
    links: withWorktreeTicket(linksOf(setup), worktree?.ticket),
  };
};

export const createSetup = (set: SetSetup): SetupState => ({
  setup: {},
  changeSetup: (change) => set(({ setup }) => ({ setup: change(setup) })),
});
