import type { BoardWarning } from '@visor/shared/jira-boards';
import type { JiraBoard, JiraMapping, JiraStage } from '@visor/shared/jira-panel';

import { STAGE_COPY } from './stage-copy';

/** The stages a ticket works through, in one row of lanes. */
export const WORK_STAGES = ['new', 'building', 'review', 'testing', 'approved'] as const;

/** The stages that end a ticket, in a row beside Ignored. */
export const END_STAGES = ['merged', 'done', 'stopped'] as const;

/** A Jira status as a card, with its column when that column's statuses sit in different places. */
export type MappingCard = { id: string; name: string; column?: string; place?: JiraMapping };

/** Every status on the board as a card, in Jira's board order. */
export const mappingCards = ({ columns, stages }: JiraBoard): MappingCard[] =>
  columns.flatMap((column) => {
    const split = new Set(column.statuses.map(({ id }) => stages[id])).size > 1;

    return column.statuses.map(({ id, name }) => ({
      id,
      name,
      ...(split && name !== column.name ? { column: column.name } : {}),
      ...(stages[id] ? { place: stages[id] } : {}),
    }));
  });

/** The board with one status moved to `place`. */
export const placeStatus = (board: JiraBoard, id: string, place: JiraMapping): JiraBoard => ({
  ...board,
  stages: { ...board.stages, [id]: place },
});

const AND = new Intl.ListFormat('en', { type: 'conjunction' });

const stageName = (stage: JiraStage) => STAGE_COPY[stage].name;

/** What a warning about the mapping says, in a line. */
export const warningText = (warning: BoardWarning) => {
  if (warning.kind === 'unmapped') {
    const one = warning.statuses.length === 1;

    return `${AND.format(warning.statuses)} ${one ? 'is' : 'are'} new. Visor won't act on ${one ? 'it' : 'them'} until you map ${one ? 'it' : 'them'}.`;
  }

  const left = warning.removed ? ' since its column left the board' : '';

  if (warning.stage === 'building')
    return `Building has no status${left}, so intake can't start tickets.`;

  return `${stageName(warning.stage)} has no status${left}. Visor can't tell when a ticket gets there.`;
};
