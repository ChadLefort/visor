import { type BoardWarning, boardWarnings } from '@visor/shared/jira-boards';
import type { JiraBoard, JiraMapping } from '@visor/shared/jira-panel';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { TriangleAlert } from 'lucide-react';
import { type FC, useEffect, useId, useRef } from 'react';

import { END_STAGES, mappingCards, placeStatus, warningText, WORK_STAGES } from './mapping-lanes';
import { MappingLane, UnmappedTray } from './MappingLane';
import './assets/workflow-mapping.css';

/** Warnings about the mapping, each as a notice. */
const MappingWarnings: FC<{ warnings: BoardWarning[] }> = ({ warnings }) => {
  if (!warnings.length) return null;

  return (
    <div className="jira-mapping-warnings" role="status">
      {warnings.map((warning) => (
        <p
          key={warning.kind === 'unmapped' ? warning.column : warning.stage}
          className="notice notice-warning"
        >
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{warningText(warning)}</span>
        </p>
      ))}
    </div>
  );
};

type WorkflowMappingProps = {
  board: JiraBoard;
  onChange: (board: JiraBoard) => void;
  /** Statuses whose stage was only a guess, flagged "not sure". */
  unsure?: readonly string[];
  disabled?: boolean;
};

/** Visor's stages as lanes, each holding the board's Jira statuses that stand for it. */
export const WorkflowMapping: FC<WorkflowMappingProps> = ({
  board,
  onChange,
  unsure = [],
  disabled = false,
}) => {
  const ends = useId();
  const phone = useIsMobile();
  const cards = mappingCards(board);
  const warnings = boardWarnings(board);

  const flagged = new Set<JiraMapping>(
    warnings.flatMap((warning) => (warning.kind === 'uncovered' ? [warning.stage] : [])),
  );

  const container = useRef<HTMLDivElement>(null);
  // A card moved from its menu leaves its lane, and its menu's button with it, so focus would fall
  // to the page; once the card shows in its new lane, it takes focus there.
  const refocus = useRef<string | undefined>(undefined);

  useEffect(() => {
    const id = refocus.current;

    if (!id) return;

    refocus.current = undefined;

    const frame = requestAnimationFrame(() =>
      container.current?.querySelector<HTMLElement>(`[data-status="${CSS.escape(id)}"]`)?.focus(),
    );

    return () => cancelAnimationFrame(frame);
  }, [board]);

  // A status dropped back where it was, or one off the board, changes nothing.
  const move = (id: string, place: JiraMapping, fromMenu = false) => {
    const card = cards.find((each) => each.id === id);

    if (!card || card.place === place) return;

    if (fromMenu) refocus.current = id;

    onChange(placeStatus(board, id, place));
  };

  const list = { unsure, phone, disabled, onMove: move };
  const unmapped = cards.filter((card) => !card.place);

  const lane = (place: JiraMapping) => (
    <MappingLane
      key={place}
      place={place}
      cards={cards.filter((card) => card.place === place)}
      warn={flagged.has(place)}
      {...list}
    />
  );

  return (
    <div ref={container} className="jira-mapping" {...{ [VIM.columns]: true }}>
      <MappingWarnings warnings={warnings} />
      {unmapped.length > 0 && <UnmappedTray cards={unmapped} {...list} />}
      <div className="jira-map-lanes jira-map-lanes-work">{WORK_STAGES.map(lane)}</div>
      <div className="jira-map-lanes-ends">
        <div className="jira-map-lanes-group" role="group" aria-labelledby={ends}>
          <p className="jira-map-lanes-group-label" id={ends}>
            <strong>Ends the ticket</strong>
            <span>Leaves My tickets. Chat archives.</span>
          </p>
          <div className="jira-map-lanes">{END_STAGES.map(lane)}</div>
        </div>
        <div className="jira-map-lanes-side">{lane('ignore')}</div>
      </div>
    </div>
  );
};
