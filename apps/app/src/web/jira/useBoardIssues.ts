import { useBoardChoice } from './board-choice';
import { boardIssuesOptions, boardSubtasksOptions } from './queries';

/** The issues of the board this device follows. */
export const useBoardIssuesOptions = () => boardIssuesOptions(useBoardChoice());

/** The sub-tasks of the board this device follows. */
export const useBoardSubtasksOptions = () => boardSubtasksOptions(useBoardChoice());
