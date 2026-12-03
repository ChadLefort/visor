import type { JiraBoard } from './jira-panel';

export const DELIVERY_BOARD: JiraBoard = {
  name: 'PROJ delivery board',
  projectKeys: ['PROJ'],
  columns: [
    { name: 'To Do', statuses: [{ id: '1', name: 'To Do' }] },
    { name: 'In Progress', statuses: [{ id: '2', name: 'In Progress' }] },
    { name: 'In Review', statuses: [{ id: '3', name: 'In Review' }] },
    {
      name: 'QA',
      statuses: [
        { id: '4', name: 'In QA' },
        { id: '5', name: 'QA Passed' },
      ],
    },
    { name: 'Ready to Release', statuses: [{ id: '6', name: 'Ready to Release' }] },
  ],
  stages: { 1: 'new', 2: 'building', 3: 'review', 4: 'testing', 5: 'approved', 6: 'merged' },
};
