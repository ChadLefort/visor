import { useBoardChoice } from './board-choice';
import { boardIssuesOptions, boardSubtasksOptions } from './queries';

export const useBoardIssuesOptions = () => boardIssuesOptions(useBoardChoice());

export const useBoardSubtasksOptions = () => boardSubtasksOptions(useBoardChoice());
