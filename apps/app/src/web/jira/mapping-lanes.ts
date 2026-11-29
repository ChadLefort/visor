import type { BoardWarning } from '@visor/shared/jira-boards';
import type { JiraBoard, JiraMapping, JiraStage } from '@visor/shared/jira-panel';

import { STAGE_COPY } from './stage-copy';

export const WORK_STAGES = ['new', 'building', 'review', 'testing', 'approved'] as const;

export const END_STAGES = ['merged', 'done', 'stopped'] as const;

export type MappingCard = { id: string; name: string; column?: string; place?: JiraMapping };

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

export const placeStatus = (board: JiraBoard, id: string, place: JiraMapping): JiraBoard => ({
  ...board,
  stages: { ...board.stages, [id]: place },
});

const AND = new Intl.ListFormat('en', { type: 'conjunction' });

const stageName = (stage: JiraStage) => STAGE_COPY[stage].name;

export const warningText = (warning: BoardWarning) => {
  if (warning.kind === 'unmapped') {
    const one = warning.statuses.length === 1;

    return `${AND.format(warning.statuses)} ${one ? 'is' : 'are'} new. Visor won't act on ${one ? 'it' : 'them'} until you map ${one ? 'it' : 'them'}.`;
  }

  const left = warning.removed ? ' since its column left the board' : '';

  if (warning.stage === 'building') {
    return `Building has no status${left}, so intake can't start tickets.`;
  }

  return `${stageName(warning.stage)} has no status${left}. Visor can't tell when a ticket gets there.`;
};
